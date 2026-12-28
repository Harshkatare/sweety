import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "./client";
import { ApiError, NetworkError } from "./errors";

describe("apiRequest", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sends relative /api request with credentials include and JSON body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiRequest<{ ok: boolean }>("/api/auth/login", {
      method: "POST",
      body: { email: "test@example.com", password: "secret-password" },
    });

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/auth/login");
    expect(init.credentials).toBe("include");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    expect(init.body).toBe(
      JSON.stringify({ email: "test@example.com", password: "secret-password" })
    );
  });

  it("handles 204 No Content without parsing JSON", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiRequest<void>("/api/auth/logout", {
      method: "POST",
    });

    expect(result).toBeUndefined();
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({ Accept: "application/json" });
  });

  it("parses structured backend error preserving code, field, message, and requestId", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "EMAIL_ALREADY_EXISTS",
            message: "An account with this email already exists.",
            field: "email",
            requestId: "req-123",
          },
        }),
        {
          status: 409,
          headers: { "content-type": "application/json" },
        }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    let caught: unknown;
    try {
      await apiRequest("/api/auth/register", {
        method: "POST",
        body: { name: "Test", email: "a@b.com", password: "password-one" },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    const apiErr = caught as ApiError;
    expect(apiErr.status).toBe(409);
    expect(apiErr.code).toBe("EMAIL_ALREADY_EXISTS");
    expect(apiErr.field).toBe("email");
    expect(apiErr.message).toBe("An account with this email already exists.");
    expect(apiErr.requestId).toBe("req-123");
  });

  it("normalizes non-JSON proxy error responses into ApiError rather than NetworkError", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("<html>502 Bad Gateway</html>", {
        status: 502,
        headers: {
          "content-type": "text/html",
          "x-request-id": "proxy-99",
        },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    let caught: unknown;
    try {
      await apiRequest("/api/auth/me");
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).not.toBeInstanceOf(NetworkError);
    const apiErr = caught as ApiError;
    expect(apiErr.status).toBe(502);
    expect(apiErr.code).toBe("HTTP_ERROR");
    expect(apiErr.requestId).toBe("proxy-99");
  });

  it("throws NetworkError when fetch rejects", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("/api/auth/me")).rejects.toBeInstanceOf(
      NetworkError
    );
  });
});
