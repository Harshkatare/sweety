import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { AuthLayout } from "../components/layout/AuthLayout";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { PasswordField, TextField } from "../components/ui/FormFields";
import {
  PASSWORD_MIN_CHARS,
  registerFormSchema,
  type RegisterFormValues,
} from "../features/auth/auth.schemas";
import {
  applyAuthSubmissionError,
  type FormErrorBanner,
} from "../features/auth/authErrorHandling";
import { useRegisterMutation } from "../features/auth/useSession";

export function RegisterPage() {
  const navigate = useNavigate();
  const registerMutation = useRegisterMutation();
  const [formError, setFormError] = useState<FormErrorBanner | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
    },
  });

  const isPending = isSubmitting || registerMutation.isPending;

  const onSubmit = handleSubmit(async (values) => {
    if (registerMutation.isPending) {
      return;
    }

    setFormError(null);
    try {
      await registerMutation.mutateAsync(values);
      navigate("/", { replace: true });
    } catch (error) {
      const banner = applyAuthSubmissionError(error, setError, [
        "name",
        "email",
        "password",
      ]);
      if (banner) {
        setFormError(banner);
      }
    }
  });

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start your private daily blood glucose journal."
      footer={
        <>
          Already have an account?{" "}
          <Link
            to="/login"
            className="font-semibold text-brand hover:text-brand-hover underline-offset-2 hover:underline"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {formError ? (
          <Alert
            message={formError.message}
            code={formError.code}
            requestId={formError.requestId}
          />
        ) : null}

        <TextField
          label="Full name"
          type="text"
          autoComplete="name"
          placeholder="Aarav Sharma"
          error={errors.name?.message}
          {...register("name")}
        />

        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          {...register("email")}
        />

        <PasswordField
          label="Password"
          autoComplete="new-password"
          placeholder={`At least ${PASSWORD_MIN_CHARS} characters`}
          hint={`Minimum ${PASSWORD_MIN_CHARS} characters, maximum 72 UTF-8 bytes.`}
          error={errors.password?.message}
          {...register("password")}
        />

        <Button
          type="submit"
          isLoading={isPending}
          loadingText="Creating account..."
          className="w-full mt-2"
        >
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}
