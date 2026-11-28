import { Form, reset, useField, useForm } from "@formisch/react";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

import { ApiError } from "../../api/api.ts";
import {
  activePeriod,
  type GoalChange,
  type GoalNutrient,
  type GoalPeriod,
} from "../../api/goals.ts";
import { Button } from "../../ui/button/button.tsx";
import { GoalAmounts } from "./goal-amounts.tsx";
import { GoalConfirmation } from "./goal-confirmation.tsx";
import { createGoalFormSchema, goalFormValues } from "./goal-form-schema.ts";
import { GoalSchedule, GoalScheduleChanges } from "./goal-schedule.tsx";
import { useGoalMutation, useGoalPeriodsQuery } from "./goals-queries.ts";

export function GoalsForm(props: {
  period: GoalPeriod | null;
  until?: string | null;
  today: string;
  mutation: ReturnType<typeof useGoalMutation>;
  nutrients: GoalNutrient[];
  onCancel: () => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const mutation = props.mutation;
  const currentQuery = useGoalPeriodsQuery(props.today);
  const initialPeriod =
    props.period ?? activePeriod(currentQuery.data?.periods ?? [], props.today);
  const form = useForm({
    schema: createGoalFormSchema(props.nutrients),
    initialInput: {
      startsOn: props.period?.startsOn ?? props.today,
      selectedUntil: props.period ? (props.until ?? null) : undefined,
      values: goalFormValues(initialPeriod),
    },
  });
  const startField = useField(form, { path: ["startsOn"] });
  const untilField = useField(form, { path: ["selectedUntil"] });
  const valuesField = useField(form, { path: ["values"] });
  const startsOn = startField.input ?? "";
  const selectedUntil = untilField.input;
  const isValuesEdited = valuesField.isEdited;
  const isValidStart = /^\d{4}-\d{2}-\d{2}$/.test(startsOn);
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const currentStart = currentQuery.data?.periods[0]?.startsOn ?? props.today;
  const firstDate =
    props.period && props.period.startsOn < currentStart
      ? props.period.startsOn
      : props.today;
  const query = useGoalPeriodsQuery(
    props.today,
    isValidStart && startsOn < currentStart && startsOn < firstDate
      ? startsOn
      : firstDate,
  );
  const periods = query.data
    ? [
        ...(query.data.previous ? [query.data.previous] : []),
        ...query.data.periods,
      ]
    : [];
  const initial = props.period ?? activePeriod(periods, startsOn);

  useEffect(() => {
    if (isValuesEdited) return;
    reset(form, { path: ["values"], initialInput: goalFormValues(initial) });
  }, [form, initial, isValuesEdited]);

  const [confirmation, setConfirmation] = useState<{
    change: GoalChange;
    isOpen: boolean;
  } | null>(null);
  const otherPeriods = periods.filter(
    (period) => period.startsOn !== props.period?.startsOn,
  );
  const nextStart =
    otherPeriods.find((period) => period.startsOn > startsOn)?.startsOn ?? null;
  const until = selectedUntil === undefined ? nextStart : selectedUntil;
  const replaced = otherPeriods.filter(
    (period) =>
      period.startsOn >= startsOn &&
      (until === null || period.startsOn < until),
  );
  const previous = props.period
    ? activePeriod(otherPeriods, props.period.startsOn)
    : undefined;
  const nutrients = query.data?.nutrients ?? props.nutrients;
  const isRejected =
    mutation.error instanceof ApiError && mutation.error.status === 400;

  function changePeriod(change: GoalChange) {
    mutation.mutate(change, {
      onSuccess: () => {
        setConfirmation((current) => current && { ...current, isOpen: false });
        if (change.kind === "save") props.onSave();
        else props.onDelete();
      },
      onError: (error) => {
        if (error instanceof ApiError && error.status === 400)
          setConfirmation(
            (current) => current && { ...current, isOpen: false },
          );
      },
    });
  }

  return (
    <Form
      of={form}
      aria-label={props.period ? "Edit goals" : "Add goals"}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={({ period }) => {
        if (!query.isSuccess || mutation.isPending) return;
        const change: GoalChange = {
          kind: "save",
          previous: props.period,
          period,
          until,
          replacements: replaced.map((replacement) => replacement.startsOn),
        };
        if (replaced.length > 0) setConfirmation({ change, isOpen: true });
        else changePeriod(change);
      }}
    >
      <fieldset
        disabled={mutation.isPending}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <GoalSchedule
          form={form}
          periods={otherPeriods}
          until={until}
          isOpen={isScheduleOpen}
          isDisabled={!query.isSuccess}
          onOpenChange={setIsScheduleOpen}
        />
        <GoalAmounts form={form} nutrients={nutrients}>
          <GoalScheduleChanges
            period={props.period}
            startsOn={startsOn}
            periods={otherPeriods}
          />
        </GoalAmounts>
        <div className="shrink-0 space-y-3 border-t border-gray-200 px-4 py-4 sm:px-6">
          {query.isError && (
            <div className="flex items-center justify-between gap-3">
              <p role="alert" className="text-md text-danger-fg">
                Could not load goals for this date.
              </p>
              <Button
                type="button"
                variant="ghost"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                {query.isFetching ? "Retrying…" : "Try again"}
              </Button>
            </div>
          )}
          {form.errors && (
            <p role="alert" className="text-md text-danger-fg">
              {form.errors[0]}
            </p>
          )}
          {mutation.isError && !confirmation?.isOpen && (
            <p role="alert" className="text-md text-danger-fg">
              {isRejected
                ? "Saved goals changed. Review and save again."
                : "Could not save goals. Try again."}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {props.period && (
              <Button
                type="button"
                variant="destructive"
                className="mr-auto"
                disabled={!query.isSuccess}
                onClick={() =>
                  setConfirmation({
                    change: { kind: "delete", period: props.period! },
                    isOpen: true,
                  })
                }
              >
                Delete
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={props.onCancel}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!query.isSuccess}
              onClick={() => {
                if (!isValidStart) flushSync(() => setIsScheduleOpen(true));
              }}
            >
              {mutation.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </fieldset>
      <GoalConfirmation
        change={confirmation?.change ?? null}
        previous={previous}
        isOpen={confirmation?.isOpen ?? false}
        isPending={mutation.isPending}
        isError={mutation.isError}
        onClose={() => {
          setConfirmation(
            (current) => current && { ...current, isOpen: false },
          );
          mutation.reset();
        }}
        onConfirm={() => {
          if (confirmation) changePeriod(confirmation.change);
        }}
      />
    </Form>
  );
}
