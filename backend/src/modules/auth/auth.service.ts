import { eq } from "drizzle-orm";
import { users, type AppDatabase, type UserRow } from "../../db/index.js";
import { AppError } from "../../lib/errors.js";
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from "./auth.password.js";
import type { LoginInput, RegisterInput } from "./auth.schema.js";
import { signAuthToken } from "./auth.tokens.js";

export interface PublicUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface AuthResult {
  readonly user: PublicUser;
  readonly token: string;
}

export interface AuthServiceOptions {
  readonly db: AppDatabase;
  readonly jwtSecret: string;
}

function toPublicUser(row: Omit<UserRow, "passwordHash">): PublicUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function duplicateEmailError(): AppError {
  return new AppError({
    statusCode: 409,
    code: "EMAIL_ALREADY_EXISTS",
    message: "An account with this email already exists.",
    field: "email",
  });
}

function invalidCredentialsError(): AppError {
  return new AppError({
    statusCode: 401,
    code: "INVALID_CREDENTIALS",
    message: "Invalid email or password.",
  });
}

function isUniqueEmailViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate =
    "cause" in error && error.cause && typeof error.cause === "object"
      ? error.cause
      : error;

  const code = "code" in candidate ? candidate.code : undefined;
  const constraint =
    "constraint" in candidate ? candidate.constraint : undefined;

  return (
    code === "23505" &&
    (constraint === undefined || constraint === "users_email_unique")
  );
}

/**
 * Creates the authentication service handling user registration, credential verification, and lookup.
 */
export function createAuthService(options: AuthServiceOptions) {
  const { db, jwtSecret } = options;

  async function register(input: RegisterInput): Promise<AuthResult> {
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);

    if (existing) {
      throw duplicateEmailError();
    }

    const passwordHash = await hashPassword(input.password);

    let created: Omit<UserRow, "passwordHash"> | undefined;
    try {
      const [inserted] = await db
        .insert(users)
        .values({
          name: input.name,
          email: input.email,
          passwordHash,
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });
      created = inserted;
    } catch (error) {
      if (isUniqueEmailViolation(error)) {
        throw duplicateEmailError();
      }
      throw error;
    }

    if (!created) {
      throw new Error("Expected newly registered user row to be returned.");
    }

    const user = toPublicUser(created);
    const token = signAuthToken(user.id, jwtSecret);
    return { user, token };
  }

  async function login(input: LoginInput): Promise<AuthResult> {
    const [existingUser] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        passwordHash: users.passwordHash,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);

    if (!existingUser) {
      await verifyDummyPassword(input.password);
      throw invalidCredentialsError();
    }

    const passwordMatches = await verifyPassword(
      input.password,
      existingUser.passwordHash
    );
    if (!passwordMatches) {
      throw invalidCredentialsError();
    }

    const user = toPublicUser(existingUser);
    const token = signAuthToken(user.id, jwtSecret);
    return { user, token };
  }

  return {
    register,
    login,
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
