import bcrypt from "bcrypt";

export const BCRYPT_COST = 12;

// Valid cost-12 hash used on unknown-email logins so timing stays comparable to real lookups.
const DUMMY_BCRYPT_HASH =
  "$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW";

/**
 * Hashes a validated plaintext password using bcrypt with cost factor 12.
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

/**
 * Verifies a plaintext password against a stored bcrypt hash.
 */
export async function verifyPassword(
  password: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

/**
 * Runs a dummy bcrypt comparison when no user record exists to reduce timing side channels.
 */
export async function verifyDummyPassword(password: string): Promise<void> {
  await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
}
