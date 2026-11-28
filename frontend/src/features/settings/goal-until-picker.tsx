import { Select } from "@base-ui/react/select";
import { type ReactNode } from "react";

import { type GoalPeriod } from "../../api/goals.ts";
import { useGoalDates } from "./use-goal-dates.ts";

import overlayMotion from "../../ui/overlay-motion.module.css";

export function GoalUntilPicker(props: {
  startsOn: string;
  periods: GoalPeriod[];
  value: string | null;
  onChange: (value: string | null) => void;
  isDisabled?: boolean;
}) {
  const dates = useGoalDates();
  const endDates = props.periods.filter(
    (period) => period.startsOn > props.startsOn,
  );
  const items = [
    { value: null, label: "No end date" },
    ...endDates.map((period) => ({
      value: period.startsOn,
      label: dates.date(period.startsOn),
    })),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Select.Root
        items={items}
        value={props.value}
        onValueChange={props.onChange}
        disabled={props.isDisabled}
      >
        <Select.Label className="text-sm text-gray-700">Until</Select.Label>
        <Select.Trigger className="flex h-10 w-full items-center justify-between gap-2 rounded-xl bg-[var(--input-bg)] px-3 text-left text-gray-1000 outline-2 outline-transparent outline-offset-[-1px] hover:bg-[var(--input-bg-alt)] focus-visible:outline-[var(--input-ring-active)]">
          <Select.Value className="truncate" />
          <Select.Icon className="flex size-4 shrink-0 items-center justify-center">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-4"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner
            sideOffset={4}
            align="end"
            collisionPadding={12}
            className="z-[100002] outline-none select-none"
          >
            <Select.Popup
              className={`${overlayMotion.popup} relative w-[min(18rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-popover-border bg-popover shadow-float outline-none`}
            >
              <Select.ScrollUpArrow className="top-0 z-1 flex h-5 w-full cursor-default items-center justify-center bg-popover text-xs text-gray-700 before:absolute before:left-0 before:h-full before:w-full data-[side=none]:before:top-[-100%]" />
              <Select.List
                aria-label="End dates"
                className="relative max-h-[var(--available-height)] scroll-py-6 overflow-y-auto overscroll-contain p-1"
              >
                <UntilOption value={null}>No end date</UntilOption>
                {endDates.map((period) => (
                  <UntilOption key={period.startsOn} value={period.startsOn}>
                    {dates.date(period.startsOn)}
                  </UntilOption>
                ))}
              </Select.List>
              <Select.ScrollDownArrow className="bottom-0 z-1 flex h-5 w-full cursor-default items-center justify-center bg-popover text-xs text-gray-700 before:absolute before:left-0 before:h-full before:w-full data-[side=none]:before:bottom-[-100%]" />
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}

function UntilOption(props: { value: string | null; children: ReactNode }) {
  return (
    <Select.Item
      value={props.value}
      className="flex h-9 w-full cursor-default items-center justify-between gap-4 rounded-xl px-3 py-1.5 text-left text-sm whitespace-nowrap text-gray-900 outline-none select-none data-[highlighted]:bg-popover-item-selected data-[highlighted]:text-gray-1000 sm:h-8"
    >
      <Select.ItemText>{props.children}</Select.ItemText>
      <Select.ItemIndicator className="size-4 shrink-0">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m5 12 4 4L19 6" />
        </svg>
      </Select.ItemIndicator>
    </Select.Item>
  );
}
