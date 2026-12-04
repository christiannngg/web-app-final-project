import { collectErrors, newPasswordError, PASSWORD_MIN_LENGTH } from "../../lib/validation";
import { useAuthStore } from "../../stores/authStore";
import { toast } from "../../stores/toastStore";
import { useAuthForm } from "../auth/useAuthForm";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";
import styles from "./Forms.module.css";

export function PasswordForm() {
  const changePassword = useAuthStore((s) => s.changePassword);
  const { field, reset, onSubmit, submitting, formError, alert } = useAuthForm({
    fields: ["current_password", "new_password", "confirm"],
    validate: ({ current_password, new_password, confirm }) =>
      collectErrors({
        current_password: current_password ? null : "Enter your current password.",
        new_password: newPasswordError(new_password),
        // There is no password reset, so a typo here would lock the account: ask twice.
        confirm: !confirm
          ? "Enter your new password again."
          : confirm === new_password
            ? null
            : "The passwords don't match.",
      }),
    submit: async ({ current_password, new_password }) => {
      await changePassword({ current_password, new_password });
      reset();
      toast.success("Password changed. Your other devices have been logged out.");
    },
  });

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate aria-label="Change password">
      {formError && (
        <div ref={alert} role="alert" tabIndex={-1} className={styles.alert}>
          {formError}
        </div>
      )}
      <TextField
        label="Current password"
        type="password"
        autoComplete="current-password"
        {...field("current_password")}
      />
      <TextField
        label="New password"
        type="password"
        autoComplete="new-password"
        hint={`At least ${PASSWORD_MIN_LENGTH} characters. Avoid common passwords and your email.`}
        {...field("new_password")}
      />
      <TextField
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        {...field("confirm")}
      />
      <Button type="submit" loading={submitting}>
        Change password
      </Button>
    </form>
  );
}
