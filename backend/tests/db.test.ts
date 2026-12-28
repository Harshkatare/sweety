import { EventEmitter } from "node:events";
import type { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import { createDatabase } from "../src/db/index.js";

class FakePool extends EventEmitter {
  query = vi.fn(async () => ({ rows: [{ "?column?": 1 }] }));
  end = vi.fn<() => Promise<void>>(async () => undefined);
}

describe("database foundation", () => {
  it("requires a non-empty connection string", () => {
    expect(() => createDatabase("")).toThrow(
      "A PostgreSQL connection string is required to initialize the database."
    );
  });

  it("executes a non-destructive connectivity check via pg.Pool", async () => {
    const fakePool = new FakePool();
    const client = createDatabase("postgresql://user:pass@127.0.0.1:5433/sweety_test", {
      poolFactory: () => fakePool as unknown as Pool,
    });

    await client.verifyConnection();

    expect(fakePool.query).toHaveBeenCalledTimes(1);
    expect(fakePool.query).toHaveBeenCalledWith("SELECT 1");
  });

  it("fails verifyConnection deterministically during in-progress pool shutdown (L-2)", async () => {
    const fakePool = new FakePool();
    let resolveEnd!: () => void;
    fakePool.end = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveEnd = resolve;
        })
    );

    const client = createDatabase("postgresql://user:pass@127.0.0.1:5433/sweety_test", {
      poolFactory: () => fakePool as unknown as Pool,
    });

    const closePromise = client.close();
    const concurrentClosePromise = client.close();

    await expect(client.verifyConnection()).rejects.toThrow(
      "Database pool is shutting down."
    );
    expect(fakePool.query).not.toHaveBeenCalled();
    expect(fakePool.end).toHaveBeenCalledTimes(1);

    resolveEnd();
    await Promise.all([closePromise, concurrentClosePromise]);

    await expect(client.verifyConnection()).rejects.toThrow(
      "Database pool has already been closed."
    );
  });

  it("closes the pool idempotently and rejects subsequent health checks", async () => {
    const fakePool = new FakePool();
    const client = createDatabase("postgresql://user:pass@127.0.0.1:5433/sweety_test", {
      poolFactory: () => fakePool as unknown as Pool,
    });

    await Promise.all([client.close(), client.close()]);
    await client.close();

    expect(fakePool.end).toHaveBeenCalledTimes(1);
    await expect(client.verifyConnection()).rejects.toThrow(
      "Database pool has already been closed."
    );
  });

  it("shares consistent rejection across concurrent and subsequent close calls", async () => {
    const fakePool = new FakePool();
    const closeError = new Error("pool shutdown failure");
    let rejectEnd!: (reason: Error) => void;
    fakePool.end = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectEnd = reject;
        })
    );

    const client = createDatabase("postgresql://user:pass@127.0.0.1:5433/sweety_test", {
      poolFactory: () => fakePool as unknown as Pool,
    });

    const firstClose = client.close();
    const concurrentClose = client.close();
    rejectEnd(closeError);

    await expect(firstClose).rejects.toThrow("pool shutdown failure");
    await expect(concurrentClose).rejects.toThrow("pool shutdown failure");
    await expect(client.close()).rejects.toThrow("pool shutdown failure");

    expect(fakePool.end).toHaveBeenCalledTimes(1);
    await expect(client.verifyConnection()).rejects.toThrow(
      "Database pool has already been closed."
    );
  });

  it("forwards pool error events to onPoolError", () => {
    const fakePool = new FakePool();
    const onPoolError = vi.fn();

    createDatabase("postgresql://user:pass@127.0.0.1:5433/sweety_test", {
      poolFactory: () => fakePool as unknown as Pool,
      onPoolError,
    });

    const err = new Error("idle client error");
    fakePool.emit("error", err);

    expect(onPoolError).toHaveBeenCalledWith(err);
  });
});
