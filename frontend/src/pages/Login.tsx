import { Link, useLocation } from "react-router-dom";

import { useAuthForm } from "../components/auth/useAuthForm";
import { Button } from "../components/ui/Button";
import { TextField } from "../components/ui/TextField";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { collectErrors, emailError } from "../lib/validation";
import { useAuthStore } from "../stores/authStore";
import { toast } from "../stores/toastStore";
import styles from "./Auth.module.css";

export function Login() {
  useDocumentTitle("Log in");
  const login = useAuthStore((s) => s.login);
  const { state } = useLocation(); // where to go afterwards; passed on if they sign up instead
  const { field, onSubmit, submitting, formError, alert } = useAuthForm({
    fields: ["email", "password"],
    validate: ({ email, password }) =>
      collectErrors({
        email: emailError(email),
        password: password ? null : "Enter your password.",
      }),
    submit: async ({ email, password }) => {
      await login({ email: email.trim(), password });
      toast.success("You're logged in."); // the route guard handles the redirect
    },
  });

  return (
    <div className={styles.panel}>
      <h1>Log in</h1>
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
          autoComplete="current-password"
          required
          {...field("password")}
        />
        <Button type="submit" loading={submitting}>
          Log in
        </Button>
      </form>
      <p>
        New here?{" "}
        <Link to="/register" state={state}>
          Create an account
        </Link>
      </p>
    </div>
  );
}
