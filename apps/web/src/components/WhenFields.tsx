import { Field } from './Field.js';

export interface WhenValues {
  date: string;
  time: string;
  duration: string;
}

export interface WhenFieldsProps {
  readonly values: WhenValues;
  readonly onChange: (next: WhenValues) => void;
  readonly errors?: {
    date?: string | undefined;
    time?: string | undefined;
    duration?: string | undefined;
  };
  /** Reschedule leaves the length alone unless it is changed, so it can be left out. */
  readonly showDuration?: boolean;
}

/** Date, start time and length of an interview, typed in the office time zone (BR-T-06). */
export function WhenFields({
  values,
  onChange,
  errors = {},
  showDuration = true,
}: WhenFieldsProps) {
  const set = (key: keyof WhenValues) => (event: { target: { value: string } }) =>
    onChange({ ...values, [key]: event.target.value });
  return (
    <>
      <Field
        label="Date"
        type="date"
        value={values.date}
        onChange={set('date')}
        error={errors.date}
      />
      <Field
        label="Start time"
        type="time"
        value={values.time}
        onChange={set('time')}
        error={errors.time}
      />
      {showDuration ? (
        <Field
          label="Duration (minutes)"
          type="number"
          inputMode="numeric"
          min={5}
          max={480}
          step={5}
          value={values.duration}
          onChange={set('duration')}
          error={errors.duration}
        />
      ) : null}
    </>
  );
}
