import { Collapsible } from "@base-ui/react/collapsible";
import { useField, type FormStore } from "@formisch/react";
import { Temporal } from "@js-temporal/polyfill";
import { useState } from "react";

import { activePeriod, type GoalPeriod } from "../../api/goals.ts";
import { DateInput } from "../../ui/input/date-input.tsx";
import { Field } from "../../ui/input/field.tsx";
import { type GoalFormSchema } from "./goal-form-schema.ts";
import { GoalUntilPicker } from "./goal-until-picker.tsx";
import { useGoalDates } from "./use-goal-dates.ts";

import styles from "./goal-schedule.module.css";

export function GoalSchedule(props: {
  form: FormStore<GoalFormSchema>;
  periods: GoalPeriod[];
  until: string | null;
  isOpen: boolean;
  isDisabled: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const dates = useGoalDates();
  const startField = useField(props.form, { path: ["startsOn"] });
  const untilField = useField(props.form, { path: ["selectedUntil"] });
  const startsOn = startField.input ?? "";
  const [isScheduleChanged, setIsScheduleChanged] = useState(false);
  const isValidStart = /^\d{4}-\d{2}-\d{2}$/.test(startsOn);

  return (
    <Collapsible.Root
      open={props.isOpen}
      onOpenChange={props.onOpenChange}
      className="shrink-0 border-b border-gray-200 px-4 sm:px-6"
    >
      <Collapsible.Trigger
        className={`${styles.scheduleTrigger} flex w-full cursor-pointer items-center justify-between gap-3 py-3 text-left text-md text-gray-600 hover:text-gray-1000`}
      >
        <span>
          {isScheduleChanged && isValidStart
            ? dates.range(startsOn, props.until)
            : "Schedule..."}
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-4 shrink-0"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </Collapsible.Trigger>
      <Collapsible.Panel keepMounted className={styles.schedulePanel}>
        <div className="grid grid-cols-1 gap-4 pt-1 pb-5 min-[400px]:grid-cols-2">
          <Field label="From" error={startField.errors?.[0]}>
            <DateInput
              {...startField.props}
              required
              min="0001-01-01"
              max="9999-12-31"
              value={startsOn}
              onChange={(event) => {
                setIsScheduleChanged(true);
                startField.props.onChange(event);
                if (untilField.input && untilField.input <= event.target.value)
                  untilField.onChange(undefined);
              }}
            />
          </Field>
          <GoalUntilPicker
            startsOn={startsOn}
            periods={props.periods}
            value={props.until}
            onChange={(value) => {
              setIsScheduleChanged(true);
              untilField.onChange(value);
            }}
            isDisabled={props.isDisabled}
          />
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

export function GoalScheduleChanges(props: {
  period: GoalPeriod | null;
  startsOn: string;
  periods: GoalPeriod[];
}) {
  const dates = useGoalDates();
  const period = props.period;
  if (
    period === null ||
    !/^\d{4}-\d{2}-\d{2}$/.test(props.startsOn) ||
    props.startsOn === period.startsOn
  )
    return null;
  const previous = activePeriod(props.periods, period.startsOn);
  const gapEnd =
    props.periods.find(
      (other) =>
        other.startsOn > period.startsOn && other.startsOn < props.startsOn,
    )?.startsOn ?? props.startsOn;

  return (
    <p aria-live="polite" className="text-md text-gray-600">
      The {dates.date(period.startsOn)} start will be removed.
      {props.startsOn > period.startsOn
        ? ` ${previous ? `Goals from ${dates.date(previous.startsOn)} continue` : "No goals apply"} through ${dates.date(Temporal.PlainDate.from(gapEnd).subtract({ days: 1 }).toString())}.`
        : ""}
    </p>
  );
}
