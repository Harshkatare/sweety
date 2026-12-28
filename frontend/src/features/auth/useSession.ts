import { useEffect } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { authKeys, clearPrivateQueries } from "../../lib/query/client";
import {
  broadcastSessionChange,
  bumpSessionEpoch,
  getSessionEpoch,
  isSessionEpochCurrent,
  subscribeToCrossTabSessionChanges,
} from "../../lib/query/sessionLifecycle";
import {
  fetchCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
} from "./auth.api";
import type {
  LoginPayload,
  PublicUser,
  RegisterPayload,
} from "./auth.types";

export type SessionState =
  | { readonly status: "pending" }
  | { readonly status: "authenticated"; readonly user: PublicUser }
  | { readonly status: "unauthenticated" }
  | {
      readonly status: "error";
      readonly error: unknown;
      readonly retry: () => void;
    };

/**
 * Listens for cross-tab session transitions, immediately clears stale private views/cache,
 * and revalidates the actual cookie session via /api/auth/me.
 */
export function useCrossTabSessionSync(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    return subscribeToCrossTabSessionChanges(queryClient, () => {
      bumpSessionEpoch(queryClient);
      void clearPrivateQueries(queryClient);
      void queryClient.resetQueries({ queryKey: authKeys.session() });
    });
  }, [queryClient]);
}

export function useSession(): SessionState {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: authKeys.session(),
    queryFn: async ({ signal }) => {
      let requestEpoch = getSessionEpoch(queryClient);
      let user = await fetchCurrentUser(signal);

      // Re-fetch if a login, logout, or cross-tab session change superseded this check mid-flight.
      while (getSessionEpoch(queryClient) !== requestEpoch) {
        if (signal.aborted) {
          throw new DOMException("Session check superseded.", "AbortError");
        }
        requestEpoch = getSessionEpoch(queryClient);
        user = await fetchCurrentUser(signal);
      }

      if (user === null && getSessionEpoch(queryClient) === requestEpoch) {
        await clearPrivateQueries(queryClient);
      }
      return user;
    },
  });

  if (query.isPending) {
    return { status: "pending" };
  }

  if (query.data !== undefined && query.data !== null) {
    return { status: "authenticated", user: query.data };
  }

  if (query.isError) {
    return {
      status: "error",
      error: query.error,
      retry: () => {
        void query.refetch();
      },
    };
  }

  return { status: "unauthenticated" };
}

interface AuthMutationContext {
  readonly originEpoch: number;
}

/**
 * Applies a confirmed auth mutation result when still current, or reconciles via /api/auth/me
 * when superseded mid-flight (since the HTTP response's Set-Cookie may have changed the session).
 */
async function completeAuthMutation(
  queryClient: QueryClient,
  originEpoch: number | undefined,
  nextUser: PublicUser | null
): Promise<void> {
  if (!isSessionEpochCurrent(queryClient, originEpoch)) {
    bumpSessionEpoch(queryClient);
    void queryClient.resetQueries({ queryKey: authKeys.session() });
    await clearPrivateQueries(queryClient);
    broadcastSessionChange(queryClient);
    return;
  }

  bumpSessionEpoch(queryClient);
  await queryClient.cancelQueries({ queryKey: authKeys.session() });
  await clearPrivateQueries(queryClient);
  queryClient.setQueryData(authKeys.session(), nextUser);
  broadcastSessionChange(queryClient);
}

export function useLoginMutation() {
  const queryClient = useQueryClient();

  return useMutation<PublicUser, unknown, LoginPayload, AuthMutationContext>({
    mutationFn: (payload) => loginUser(payload),
    onMutate: () => ({ originEpoch: getSessionEpoch(queryClient) }),
    onSuccess: (user, _variables, context) =>
      completeAuthMutation(queryClient, context?.originEpoch, user),
  });
}

export function useRegisterMutation() {
  const queryClient = useQueryClient();

  return useMutation<PublicUser, unknown, RegisterPayload, AuthMutationContext>({
    mutationFn: (payload) => registerUser(payload),
    onMutate: () => ({ originEpoch: getSessionEpoch(queryClient) }),
    onSuccess: (user, _variables, context) =>
      completeAuthMutation(queryClient, context?.originEpoch, user),
  });
}

export function useLogoutMutation() {
  const queryClient = useQueryClient();

  return useMutation<void, unknown, void, AuthMutationContext>({
    mutationFn: () => logoutUser(),
    onMutate: () => ({ originEpoch: getSessionEpoch(queryClient) }),
    onSuccess: (_data, _variables, context) =>
      completeAuthMutation(queryClient, context?.originEpoch, null),
  });
}
