import { z } from "zod";

export const PASSWORD_MIN_CHARS = 8;
export const PASSWORD_MAX_BYTES = 72;
export const NAME_MAX_CHARS = 100;
export const EMAIL_MAX_CHARS = 254;

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const normalizedEmailSchema = z
  .string()
  .transform(normalizeEmail)
  .pipe(
    z
      .string()
      .min(1, "Email is required.")
      .max(
        EMAIL_MAX_CHARS,
        `Email cannot exceed ${EMAIL_MAX_CHARS} characters.`
      )
      .pipe(z.email({ error: "Please enter a valid email address." }))
  );

// Passwords are never trimmed so intentional spaces remain intact.
const registerPasswordSchema = z.string().superRefine((password, ctx) => {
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

  if (utf8ByteLength(password) > PASSWORD_MAX_BYTES) {
    ctx.addIssue({
      code: "custom",
      message: `Password cannot exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
    });
  }
});

const loginPasswordSchema = z.string().superRefine((password, ctx) => {
  if (password.length === 0) {
    ctx.addIssue({
      code: "custom",
      message: "Password is required.",
    });
    return;
  }

  if (utf8ByteLength(password) > PASSWORD_MAX_BYTES) {
    ctx.addIssue({
      code: "custom",
      message: `Password cannot exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
    });
  }
});

export const registerFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required.")
    .max(NAME_MAX_CHARS, `Name cannot exceed ${NAME_MAX_CHARS} characters.`),
  email: normalizedEmailSchema,
  password: registerPasswordSchema,
});

export const loginFormSchema = z.object({
  email: normalizedEmailSchema,
  password: loginPasswordSchema,
});

export type RegisterFormValues = z.infer<typeof registerFormSchema>;
export type LoginFormValues = z.infer<typeof loginFormSchema>;
