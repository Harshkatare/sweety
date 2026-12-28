import type { QueryClient } from "@tanstack/react-query";
import { isApiError } from "../api/errors";
import { authKeys } from "./client";

const SESSION_CHANNEL_NAME = "sweety-auth-session";
const SESSION_STORAGE_KEY = "sweety:session-sync";

interface SessionCoordinator {
  epoch: number;
  readonly tabId: string;
}

const coordinators = new WeakMap<QueryClient, SessionCoordinator>();

function createTabId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getCoordinator(queryClient: QueryClient): SessionCoordinator {
  let coordinator = coordinators.get(queryClient);
  if (!coordinator) {
    coordinator = {
      epoch: 0,
      tabId: createTabId(),
    };
    coordinators.set(queryClient, coordinator);
  }
  return coordinator;
}

export function getSessionEpoch(queryClient: QueryClient): number {
  return getCoordinator(queryClient).epoch;
}

export function bumpSessionEpoch(queryClient: QueryClient): number {
  const coordinator = getCoordinator(queryClient);
  coordinator.epoch += 1;
  return coordinator.epoch;
}

export function isSessionEpochCurrent(
  queryClient: QueryClient,
  epoch: number | undefined
): boolean {
  return epoch !== undefined && getSessionEpoch(queryClient) === epoch;
}

export async function handleSessionScopedUnauthorized(
  queryClient: QueryClient,
  originEpoch: number | undefined,
  error: unknown
): Promise<void> {
  if (
    isSessionEpochCurrent(queryClient, originEpoch) &&
    isApiError(error) &&
    error.status === 401
  ) {
    await queryClient.invalidateQueries({ queryKey: authKeys.session() });
  }
}

export async function runSessionScopedQuery<T>(
  queryClient: QueryClient,
  fn: () => Promise<T>
): Promise<T> {
  const originEpoch = getSessionEpoch(queryClient);
  try {
    const result = await fn();
    if (!isSessionEpochCurrent(queryClient, originEpoch)) {
      throw new DOMException("Superseded session request.", "AbortError");
    }
    return result;
  } catch (error) {
    await handleSessionScopedUnauthorized(queryClient, originEpoch, error);
    throw error;
  }
}

interface CrossTabSessionMessage {
  readonly type: "session-changed";
  readonly sourceTabId: string;
}

function isCrossTabSessionMessage(
  value: unknown
): value is CrossTabSessionMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === "session-changed" && typeof record.sourceTabId === "string"
  );
}

/**
 * Notifies other same-origin tabs of a confirmed local login, registration, or logout.
 * Transmits no user details, tokens, or health data.
 */
export function broadcastSessionChange(queryClient: QueryClient): void {
  const { tabId } = getCoordinator(queryClient);
  const payload: CrossTabSessionMessage = {
    type: "session-changed",
    sourceTabId: tabId,
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
      channel.postMessage(payload);
      channel.close();
      return;
    } catch {
      // Fall through to storage fallback when BroadcastChannel fails.
    }
  }

  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ ...payload, ts: Date.now() })
      );
    }
  } catch {
    // Ignore storage quota/privacy-mode errors.
  }
}

/**
 * Subscribes to same-origin cross-tab session change signals and cleans up listeners on unmount.
 */
export function subscribeToCrossTabSessionChanges(
  queryClient: QueryClient,
  onExternalChange: () => void
): () => void {
  const { tabId } = getCoordinator(queryClient);

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(SESSION_CHANNEL_NAME);
      const handleMessage = (event: MessageEvent<unknown>) => {
        if (
          isCrossTabSessionMessage(event.data) &&
          event.data.sourceTabId !== tabId
        ) {
          onExternalChange();
        }
      };
      channel.addEventListener("message", handleMessage);
      return () => {
        channel.removeEventListener("message", handleMessage);
        channel.close();
      };
    } catch {
      // Fall through to storage listener.
    }
  }

  if (typeof window === "undefined") {
    return () => {};
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== SESSION_STORAGE_KEY || !event.newValue) {
      return;
    }
    try {
      const parsed: unknown = JSON.parse(event.newValue);
      if (isCrossTabSessionMessage(parsed) && parsed.sourceTabId !== tabId) {
        onExternalChange();
      }
    } catch {
      // Ignore malformed storage entries.
    }
  };

  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener("storage", handleStorage);
  };
}
