import { z } from "zod";
import { isCommonPassword } from "./common-passwords.js";

export const PASSWORD_MIN_CHARS = 8;
export const PASSWORD_MAX_BYTES = 72;
export const NAME_MAX_CHARS = 100;
export const EMAIL_MAX_CHARS = 254;

/**
 * Trims surrounding whitespace and lowercases emails without stripping dots or plus tags.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const normalizedEmailSchema = z
  .string({ error: "Email is required." })
  .transform(normalizeEmail)
  .pipe(
    z
      .string()
      .min(1, "Email is required.")
      .max(EMAIL_MAX_CHARS, `Email cannot exceed ${EMAIL_MAX_CHARS} characters.`)
      .pipe(z.email({ error: "Please enter a valid email address." }))
  );

// Passwords are never trimmed so intentional leading/trailing or passphrase spaces are preserved.
const registrationPasswordSchema = z
  .string({ error: "Password is required." })
  .superRefine((password, ctx) => {
    const charCount = [...password].length;
    if (charCount === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Password is required.",
      });
      return;
    }

    if (charCount < PASSWORD_MIN_CHARS) {
      ctx.addIssue({
        code: "custom",
        message: `Password must be at least ${PASSWORD_MIN_CHARS} characters.`,
      });
      return;
    }

    if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
      ctx.addIssue({
        code: "custom",
        message: `Password cannot exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
      });
      return;
    }

    if (isCommonPassword(password)) {
      ctx.addIssue({
        code: "custom",
        message: "Password is too common. Please choose a less predictable password.",
      });
    }
  });

const loginPasswordSchema = z
  .string({ error: "Password is required." })
  .superRefine((password, ctx) => {
    if (password.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Password is required.",
      });
      return;
    }

    if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
      ctx.addIssue({
        code: "custom",
        message: `Password cannot exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
      });
    }
  });

export const registerSchema = z.object({
  name: z
    .string({ error: "Name is required." })
    .trim()
    .min(1, "Name is required.")
    .max(NAME_MAX_CHARS, `Name cannot exceed ${NAME_MAX_CHARS} characters.`),
  email: normalizedEmailSchema,
  password: registrationPasswordSchema,
});

export const loginSchema = z.object({
  email: normalizedEmailSchema,
  password: loginPasswordSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
