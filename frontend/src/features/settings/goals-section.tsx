import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import {
  activePeriod,
  type GoalPeriod,
  type GoalNutrient,
} from "../../api/goals.ts";
import { Button } from "../../ui/button/button.tsx";
import { useI18n } from "../i18n/use-i18n.tsx";
import { GoalsForm } from "./goals-form.tsx";
import { GoalsPanel } from "./goals-panel.tsx";
import {
  useGoalMutation,
  useGoalPeriodsQuery,
  usePastGoalsQuery,
} from "./goals-queries.ts";
import { useGoalDates } from "./use-goal-dates.ts";

export function GoalsSection() {
  const { f } = useI18n();
  const today = f.dateKey(new Date());
  const query = useGoalPeriodsQuery(today);
  const mutation = useGoalMutation();
  const periods = query.data?.periods ?? [];
  const nutrients = query.data?.nutrients ?? [];
  const [notice, setNotice] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const current = activePeriod(periods, today);
  const hasPeriods = periods.length > 0;
  const isSingleCurrentPeriod =
    periods.length === 1 &&
    query.data?.previous === null &&
    current !== undefined;

  function savePeriod() {
    setNotice("Goals saved.");
    headingRef.current?.focus();
  }

  function deletePeriod() {
    setNotice("Period deleted.");
    headingRef.current?.focus();
  }

  function renderPeriod(period: GoalPeriod, until: string | null) {
    return (
      <PeriodRow
        key={period.startsOn}
        period={period}
        until={until}
        isCurrent={period.startsOn === current?.startsOn}
        isDateVisible={!isSingleCurrentPeriod}
        nutrients={nutrients}
        action={
          <GoalEditor
            period={period}
            until={until}
            today={today}
            mutation={mutation}
            nutrients={nutrients}
            onSave={savePeriod}
            onDelete={deletePeriod}
          />
        }
      />
    );
  }

  return (
    <section aria-label="Goals" className="mb-12">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="text-lg font-semibold text-gray-950 outline-none"
        >
          Goals
        </h2>
        {query.data && (
          <GoalEditor
            period={null}
            today={today}
            mutation={mutation}
            nutrients={nutrients}
            onSave={savePeriod}
            onDelete={deletePeriod}
          />
        )}
      </div>
      <p role="status" className="mt-2 text-sm text-gray-700 empty:hidden">
        {notice}
      </p>
      {query.isPending && <GoalsSkeleton />}
      {query.isError && (
        <div className="mt-3 flex items-center justify-between gap-3">
          <p role="alert" className="text-sm text-danger-fg">
            Could not load goals.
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
      {hasPeriods && (
        <GoalPeriodsList
          key={periods[0]?.startsOn ?? today}
          today={today}
          periods={periods}
          renderPeriod={renderPeriod}
        />
      )}
    </section>
  );
}

function GoalsSkeleton() {
  return (
    <div role="status" aria-label="Loading goals" className="mt-3">
      <span className="sr-only">Loading goals…</span>
      <div
        aria-hidden="true"
        className="divide-y divide-gray-200 motion-safe:animate-pulse"
      >
        {[0, 1].map((row) => (
          <div
            key={row}
            className="flex items-start justify-between gap-3 py-4"
          >
            <div className="min-w-0 flex-1 space-y-3">
              <div className="h-4 w-36 rounded bg-gray-200" />
              <div className="h-3 w-48 max-w-full rounded bg-gray-200" />
              <div className="h-3 w-64 max-w-full rounded bg-gray-200" />
            </div>
            <div className="h-8 w-12 shrink-0 rounded-xl bg-gray-200" />
          </div>
        ))}
      </div>
    </div>
  );
}

function GoalPeriodsList(props: {
  today: string;
  periods: GoalPeriod[];
  renderPeriod: (period: GoalPeriod, until: string | null) => ReactNode;
}) {
  const firstStart = props.periods[0]?.startsOn ?? props.today;
  const query = usePastGoalsQuery(props.today, firstStart);
  const scrollRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const isPositionedRef = useRef(false);
  const previousHeightRef = useRef<number | null>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const rows = [
    ...(query.data?.pages.flatMap((page) => page.rows).toReversed() ?? []),
    ...props.periods.map((period, index) => ({
      period,
      until: props.periods[index + 1]?.startsOn ?? null,
    })),
  ];

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || query.isPending) return;
    if (!isPositionedRef.current) {
      const currentRow = scroller.querySelector<HTMLLIElement>(
        `[data-goal-start="${firstStart}"]`,
      );
      scroller.scrollTop = currentRow?.offsetTop ?? 0;
      isPositionedRef.current = true;
    } else if (previousHeightRef.current !== null) {
      scroller.scrollTop += scroller.scrollHeight - previousHeightRef.current;
      previousHeightRef.current = null;
    }
  }, [firstStart, query.data, query.isPending]);

  useEffect(() => {
    const scroller = scrollRef.current;
    const top = topRef.current;
    if (
      !scroller ||
      !top ||
      !hasNextPage ||
      isFetchingNextPage ||
      query.isError
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && isPositionedRef.current) {
          previousHeightRef.current = scroller.scrollHeight;
          void fetchNextPage();
        }
      },
      { root: scroller },
    );
    observer.observe(top);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, query.isError]);

  return (
    <>
      {query.isError && (
        <div className="mt-3 flex items-center justify-between gap-3">
          <p role="alert" className="text-sm text-danger-fg">
            Could not load older goals.
          </p>
          <Button
            type="button"
            variant="ghost"
            disabled={query.isFetching}
            onClick={() => {
              previousHeightRef.current =
                scrollRef.current?.scrollHeight ?? null;
              if (query.isFetchNextPageError) void query.fetchNextPage();
              else void query.refetch();
            }}
          >
            {query.isFetching ? "Retrying…" : "Try again"}
          </Button>
        </div>
      )}
      <div
        ref={scrollRef}
        role="region"
        aria-label="Goal periods"
        tabIndex={0}
        className="relative -mx-3 mt-3 max-h-[32rem] overflow-y-auto overscroll-contain px-3 outline-2 outline-transparent outline-offset-[-2px] [overflow-anchor:none] focus-visible:outline-gray-500 sm:max-h-[28rem]"
      >
        <div ref={topRef} aria-hidden="true" className="h-px" />
        <ul aria-label="Goal periods" className="divide-y divide-gray-200">
          {rows.map((row) => props.renderPeriod(row.period, row.until))}
        </ul>
      </div>
      <p role="status" className="sr-only">
        {query.isFetching ? "Loading older goals…" : ""}
      </p>
    </>
  );
}

function PeriodRow(props: {
  period: GoalPeriod;
  until: string | null;
  isCurrent: boolean;
  isDateVisible: boolean;
  nutrients: GoalNutrient[];
  action: ReactNode;
}) {
  const { f } = useI18n();
  const dates = useGoalDates();
  const period = props.period;
  const values = [
    ...(period.dailyBurn !== null && period.adjustment !== null
      ? [`${f.calories(period.dailyBurn + period.adjustment)} kcal`]
      : []),
    ...(period.water !== null ? [`${f.amount(period.water)} ml`] : []),
  ];
  return (
    <li data-goal-start={period.startsOn} className="py-1">
      <div className="-mx-3 flex items-start justify-between gap-3 rounded-xl p-3 has-[[data-popup-open]]:bg-gray-150">
        <div className="min-w-0">
          {props.isCurrent && (
            <span className="mb-1 block text-xs font-medium text-success-fg">
              Current
            </span>
          )}
          {props.isDateVisible && (
            <h3 className="font-medium text-gray-950">
              {dates.range(period.startsOn, props.until)}
            </h3>
          )}
          <p className="mt-1 text-sm tabular-nums text-gray-800">
            {values.join(" · ") || "No calorie or water goal"}
          </p>
          <p className="mt-1 text-sm tabular-nums text-gray-600">
            {props.nutrients
              .filter(
                (nutrient) => period.nutrients[nutrient.code] !== undefined,
              )
              .map(
                (nutrient) =>
                  `${nutrient.name} ${f.nutrient(period.nutrients[nutrient.code]!)} ${nutrient.unit}`,
              )
              .join(" · ")}
          </p>
        </div>
        {props.action}
      </div>
    </li>
  );
}

function GoalEditor(props: {
  period: GoalPeriod | null;
  until?: string | null;
  today: string;
  mutation: ReturnType<typeof useGoalMutation>;
  nutrients: GoalNutrient[];
  onSave: () => void;
  onDelete: () => void;
}) {
  const dates = useGoalDates();
  const mutation = props.mutation;
  const title = props.period ? "Edit goals" : "Add goals";
  const trigger: ReactElement = (
    <Button
      type="button"
      variant={props.period ? "ghost" : "outline"}
      aria-label={
        props.period
          ? `Edit goals starting ${dates.date(props.period.startsOn)}`
          : undefined
      }
    >
      {props.period ? "Edit" : "Add goals"}
    </Button>
  );

  return (
    <GoalsPanel
      title={title}
      trigger={trigger}
      isPending={mutation.isPending}
      onOpen={mutation.reset}
    >
      {(onClose) => (
        <GoalsForm
          period={props.period}
          until={props.until}
          today={props.today}
          mutation={mutation}
          nutrients={props.nutrients}
          onCancel={onClose}
          onSave={() => {
            onClose();
            props.onSave();
          }}
          onDelete={() => {
            onClose();
            props.onDelete();
          }}
        />
      )}
    </GoalsPanel>
  );
}
