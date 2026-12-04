import { profileApi, type User } from "../../api";
import { DISPLAY_NAME_MAX, GOAL_MAX, GOAL_MIN, goalError } from "../../lib/accountRules";
import { collectErrors } from "../../lib/validation";
import { deviceTimezone, timezoneOptions } from "../../lib/timezone";
import { toast } from "../../stores/toastStore";
import { useAuthForm } from "../auth/useAuthForm";
import { Button } from "../ui/Button";
import { SelectField } from "../ui/SelectField";
import { TextField } from "../ui/TextField";
import styles from "./Forms.module.css";

const FIELDS = ["display_name", "timezone", "daily_goal"] as const;

interface Props {
  user: User;
  onSaved: (user: User) => void;
}

export function ProfileForm({ user, onSaved }: Props) {
  const saved = {
    display_name: user.display_name,
    timezone: user.timezone,
    daily_goal: String(user.daily_goal),
  };
  const device = deviceTimezone();
  const { field, values, onSubmit, submitting, formError, alert } = useAuthForm({
    fields: FIELDS,
    initial: saved,
    validate: (v) =>
      collectErrors({
        display_name:
          v.display_name.trim().length > DISPLAY_NAME_MAX
            ? `Use ${DISPLAY_NAME_MAX} characters or fewer.`
            : null,
        daily_goal: goalError(v.daily_goal),
      }),
    submit: async (v) => {
      onSaved(
        await profileApi.update({
          display_name: v.display_name.trim(),
          timezone: v.timezone,
          daily_goal: Number(v.daily_goal),
        }),
      );
      toast.success("Settings saved.");
    },
  });

  const unchanged = FIELDS.every((name) => values[name].trim() === saved[name]);
  const timezone = field("timezone");

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate aria-label="Profile settings">
      {formError && (
        <div ref={alert} role="alert" tabIndex={-1} className={styles.alert}>
          {formError}
        </div>
      )}
      <TextField
        label="Display name"
        hint="Optional. Shown instead of your email."
        autoComplete="nickname"
        maxLength={DISPLAY_NAME_MAX}
        {...field("display_name")}
      />
      <div>
        <SelectField
          label="Timezone"
          hint="Decides when your study day starts and ends."
          options={timezoneOptions(user.timezone, device, values.timezone)}
          {...timezone}
        />
        {device && device !== values.timezone && (
          <Button
            variant="secondary"
            className={styles.inline}
            onClick={() => timezone.onChange({ target: { value: device } })}
          >
            {`Use this device's timezone (${device})`}
          </Button>
        )}
      </div>
      <TextField
        label="Daily goal"
        hint={`Cards to study each day, ${GOAL_MIN} to ${GOAL_MAX}.`}
        type="number"
        inputMode="numeric"
        min={GOAL_MIN}
        max={GOAL_MAX}
        {...field("daily_goal")}
      />
      <Button type="submit" loading={submitting} disabled={unchanged}>
        Save changes
      </Button>
    </form>
  );
}
