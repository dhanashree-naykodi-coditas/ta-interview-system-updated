import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  readonly label: string;
  readonly error?: string | undefined;
  /** Help text read with the label (for example the password rules). */
  readonly hint?: ReactNode;
  readonly hintId?: string;
  readonly inputRef?: Ref<HTMLInputElement>;
}

/**
 * A labelled text field. An error is tied to the input with `aria-describedby` and `aria-invalid`,
 * so a screen reader announces it with the label (docs/ui-design.md section 9).
 */
export function Field({ label, error, hint, hintId, inputRef, ...input }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, hint ? (hintId ?? `${id}-hint`) : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint ? (
        <p className="hint" id={hintId ?? `${id}-hint`}>
          {hint}
        </p>
      ) : null}
      <input
        {...input}
        id={id}
        ref={inputRef}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy || undefined}
      />
      {error ? (
        <p className="field-error" id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
