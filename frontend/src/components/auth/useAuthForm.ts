import { useEffect, useRef, useState, type FormEvent } from "react";

import { getErrorMessage, isApiError, type FieldErrors } from "../../api";

interface Options<Name extends string> {
  /** Field names in the order they appear, so focus goes to the first one with a problem */
  fields: readonly Name[];
  /** Starting values (default: all empty) */
  initial?: Record<Name, string>;
  validate: (values: Record<Name, string>) => FieldErrors;
  submit: (values: Record<Name, string>) => Promise<void>;
}

/** State shared by the account forms: values, inline errors, focus and submitting. */
export function useAuthForm<Name extends string>({
  fields,
  initial,
  validate,
  submit,
}: Options<Name>) {
  const blank = () => Object.fromEntries(fields.map((f) => [f, ""])) as Record<Name, string>;
  const [values, setValues] = useState(() => initial ?? blank());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [failures, setFailures] = useState(0);
  const inputs = useRef<Partial<Record<Name, HTMLInputElement | null>>>({});
  const alert = useRef<HTMLDivElement>(null);

  // After a failed attempt, move focus to what needs fixing so screen readers announce it.
  useEffect(() => {
    if (failures === 0) return;
    const firstInvalid = fields.find((f) => errors[f]);
    if (firstInvalid) inputs.current[firstInvalid]?.focus();
    else alert.current?.focus();
    // Only run once per failed attempt, not whenever typing clears an error.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failures]);

  function fail(fieldErrors: FieldErrors, message: string | null) {
    setErrors(fieldErrors);
    setFormError(message);
    setFailures((n) => n + 1);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const invalid = validate(values);
    if (Object.keys(invalid).length) return fail(invalid, null);

    setErrors({});
    setFormError(null);
    setSubmitting(true);
    try {
      await submit(values);
    } catch (err) {
      const fromServer = isApiError(err) ? (err.fields ?? {}) : {};
      // Only fields this form has can be shown inline; anything else becomes the form message.
      const shown = Object.fromEntries(
        fields.flatMap((f) => (fromServer[f] ? [[f, fromServer[f]]] : [])),
      );
      fail(shown, Object.keys(shown).length ? null : getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  function field(name: Name) {
    return {
      name,
      value: values[name],
      errors: errors[name],
      ref: (element: HTMLInputElement | null) => {
        inputs.current[name] = element;
      },
      onChange: (event: { target: { value: string } }) => {
        const { value } = event.target;
        setValues((v) => ({ ...v, [name]: value }));
        setErrors((current) => {
          const rest = { ...current };
          delete rest[name];
          return rest;
        });
      },
    };
  }

  /** Back to the starting values (or empty), e.g. after a password was changed */
  function reset(next?: Record<Name, string>) {
    setValues(next ?? initial ?? blank());
    setErrors({});
    setFormError(null);
  }

  return { field, values, reset, onSubmit, submitting, formError, alert };
}
