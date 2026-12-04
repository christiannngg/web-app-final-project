import { Link, useLocation } from "react-router-dom";

import { useAuthForm } from "../components/auth/useAuthForm";
import { Button } from "../components/ui/Button";
import { TextField } from "../components/ui/TextField";
import { deviceTimezone } from "../lib/timezone";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import {
  collectErrors,
  emailError,
  newPasswordError,
  PASSWORD_MIN_LENGTH,
} from "../lib/validation";
import { useAuthStore } from "../stores/authStore";
import { toast } from "../stores/toastStore";
import styles from "./Auth.module.css";

export function Register() {
  useDocumentTitle("Sign up");
  const register = useAuthStore((s) => s.register);
  const { state } = useLocation();
  const { field, onSubmit, submitting, formError, alert } = useAuthForm({
    fields: ["email", "password", "confirm"],
    // There is no password reset, so a typo here would lock the account: ask twice.
    validate: ({ email, password, confirm }) =>
      collectErrors({
        email: emailError(email),
        password: newPasswordError(password),
        confirm: !confirm
          ? "Enter your password again."
          : confirm === password
            ? null
            : "The passwords don't match.",
      }),
    submit: async ({ email, password }) => {
      await register({
        email: email.trim(),
        password,
        timezone: deviceTimezone(),
      });
      toast.success("Your account is ready.");
    },
  });

  return (
    <div className={styles.panel}>
      <h1>Create your account</h1>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        {formError && (
          <div ref={alert} role="alert" tabIndex={-1} className={styles.alert}>
            {formError}
          </div>
        )}
        <TextField
          label="Email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          {...field("email")}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          hint={`At least ${PASSWORD_MIN_LENGTH} characters. Avoid common passwords and your email.`}
          required
          {...field("password")}
        />
        <TextField
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          required
          {...field("confirm")}
        />
        <Button type="submit" loading={submitting}>
          Sign up
        </Button>
      </form>
      <p>
        Already have an account?{" "}
        <Link to="/login" state={state}>
          Log in
        </Link>
      </p>
    </div>
  );
}
