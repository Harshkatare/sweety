import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { authKeys, clearPrivateQueries } from "../../lib/query/client";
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

export function useSession(): SessionState {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: authKeys.session(),
    queryFn: async ({ signal }) => {
      const user = await fetchCurrentUser(signal);
      if (user === null) {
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

async function setAuthenticatedSession(
  queryClient: ReturnType<typeof useQueryClient>,
  user: PublicUser
): Promise<void> {
  const previous = queryClient.getQueryData<PublicUser | null>(
    authKeys.session()
  );
  if (previous && previous.id !== user.id) {
    await clearPrivateQueries(queryClient);
  }
  queryClient.setQueryData(authKeys.session(), user);
}

export function useLoginMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: LoginPayload) => loginUser(payload),
    onSuccess: (user) => setAuthenticatedSession(queryClient, user),
  });
}

export function useRegisterMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: RegisterPayload) => registerUser(payload),
    onSuccess: (user) => setAuthenticatedSession(queryClient, user),
  });
}

export function useLogoutMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => logoutUser(),
    onSuccess: async () => {
      await clearPrivateQueries(queryClient);
      queryClient.setQueryData(authKeys.session(), null);
    },
  });
}
