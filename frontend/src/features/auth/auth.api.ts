import { apiRequest } from "../../lib/api/client";
import { isApiError } from "../../lib/api/errors";
import type {
  AuthResponse,
  LoginPayload,
  PublicUser,
  RegisterPayload,
} from "./auth.types";

export async function registerUser(
  payload: RegisterPayload
): Promise<PublicUser> {
  const response = await apiRequest<AuthResponse>("/api/auth/register", {
    method: "POST",
    body: payload,
  });
  return response.user;
}

export async function loginUser(payload: LoginPayload): Promise<PublicUser> {
  const response = await apiRequest<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: payload,
  });
  return response.user;
}

export async function logoutUser(): Promise<void> {
  await apiRequest<void>("/api/auth/logout", {
    method: "POST",
  });
}

/**
 * Resolves the current session user, returning null only on a confirmed 401.
 * Network and non-401 server errors are rethrown so callers never treat them as logged out.
 */
export async function fetchCurrentUser(
  signal?: AbortSignal
): Promise<PublicUser | null> {
  try {
    const response = await apiRequest<AuthResponse>("/api/auth/me", {
      method: "GET",
      signal,
    });
    return response.user;
  } catch (error) {
    if (isApiError(error) && error.status === 401) {
      return null;
    }
    throw error;
  }
}
