import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AuthLayout } from "../components/layout/AuthLayout";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { PasswordField, TextField } from "../components/ui/FormFields";
import {
  loginFormSchema,
  type LoginFormValues,
} from "../features/auth/auth.schemas";
import {
  applyAuthSubmissionError,
  getSafePostAuthPath,
  type FormErrorBanner,
} from "../features/auth/authErrorHandling";
import { useLoginMutation } from "../features/auth/useSession";

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const loginMutation = useLoginMutation();
  const [formError, setFormError] = useState<FormErrorBanner | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const isPending = isSubmitting || loginMutation.isPending;

  const onSubmit = handleSubmit(async (values) => {
    if (loginMutation.isPending) {
      return;
    }

    setFormError(null);
    try {
      await loginMutation.mutateAsync(values);
      navigate(getSafePostAuthPath(location.state), { replace: true });
    } catch (error) {
      const banner = applyAuthSubmissionError(error, setError, [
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
      title="Welcome back"
      subtitle="Sign in to view your glucose readings and reports."
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link
            to="/register"
            className="font-semibold text-brand hover:text-brand-hover underline-offset-2 hover:underline"
          >
            Create an account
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
          autoComplete="current-password"
          placeholder="Enter your password"
          error={errors.password?.message}
          {...register("password")}
        />

        <Button
          type="submit"
          isLoading={isPending}
          loadingText="Signing in..."
          className="w-full mt-2"
        >
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}
