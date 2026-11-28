import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "./api.ts";

export type GoalPeriod = {
  startsOn: string;
  dailyBurn: number | null;
  adjustment: number | null;
  water: number | null;
  nutrients: Record<string, number>;
};

export type GoalNutrient = {
  code: string;
  name: string;
  unit: string;
  isDefault: boolean;
};
export type GoalPeriods = {
  periods: GoalPeriod[];
  previous: GoalPeriod | null;
  nutrients: GoalNutrient[];
};
export type GoalHistory = {
  rows: { period: GoalPeriod; until: string | null }[];
  next?: string | null;
};
export type GoalChange =
  | {
      kind: "save";
      previous: GoalPeriod | null;
      period: GoalPeriod;
      until: string | null;
      replacements: string[];
    }
  | { kind: "delete"; period: GoalPeriod };

type PeriodResponse = {
  starts_on: string;
  daily_burn_kcal: number | null;
  food_adjustment_kcal: number | null;
  water_ml: number | null;
  nutrients: Record<string, number>;
};

function periodFromResponse(period: PeriodResponse): GoalPeriod {
  return {
    startsOn: period.starts_on,
    dailyBurn: period.daily_burn_kcal,
    adjustment: period.food_adjustment_kcal,
    water: period.water_ml,
    nutrients: period.nutrients,
  };
}

export function activePeriod(periods: GoalPeriod[], date: string) {
  return periods.findLast((period) => period.startsOn <= date);
}

export async function getGoalPeriods(
  from: string,
  signal?: AbortSignal,
): Promise<GoalPeriods> {
  const result = await api<{
    periods: PeriodResponse[];
    previous: PeriodResponse | null;
    nutrients: NutrientGoal[];
  }>(`/api/goal-periods?from=${encodeURIComponent(from)}`, { signal });
  return {
    periods: result.periods.map(periodFromResponse),
    previous: result.previous ? periodFromResponse(result.previous) : null,
    nutrients: result.nutrients.map((nutrient) => ({
      code: nutrient.code,
      name: nutrient.name,
      unit: nutrient.unit,
      isDefault: nutrient.show_by_default,
    })),
  };
}

export async function getGoalHistory(
  before: string,
  signal?: AbortSignal,
): Promise<GoalHistory> {
  const result = await api<{
    rows: { period: PeriodResponse; until: string | null }[];
    next: string | null;
  }>(`/api/goal-periods/history?before=${encodeURIComponent(before)}&limit=5`, {
    signal,
  });
  return {
    rows: result.rows.map((row) => ({
      period: periodFromResponse(row.period),
      until: row.until,
    })),
    next: result.next,
  };
}

export async function changeGoalPeriod(change: GoalChange): Promise<void> {
  if (change.kind === "delete") {
    await api(`/api/goal-periods/${change.period.startsOn}`, {
      method: "DELETE",
    });
    return;
  }
  await api("/api/goal-periods", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      starts_on: change.period.startsOn,
      previous_starts_on: change.previous?.startsOn ?? null,
      until: change.until,
      replace_starts: change.replacements,
      daily_burn_kcal: change.period.dailyBurn,
      food_adjustment_kcal: change.period.adjustment,
      water_ml: change.period.water,
      nutrients: Object.entries(change.period.nutrients).map(
        ([code, value]) => ({ code, value }),
      ),
    }),
  });
}

export type NutrientGoal = {
  code: string;
  name: string;
  unit: string;
  goal: number | null;
  show_by_default: boolean;
};

export type Goals = {
  starts_on: string | null;
  daily_burn_kcal: number | null;
  food_adjustment_kcal: number | null;
  calorie_goal_kcal: number | null;
  water_ml: number | null;
  nutrients: NutrientGoal[];
};

export type GoalsWithProgress = Goals & {
  progress: {
    calories: {
      eaten: number;
      incomplete: boolean;
      unknown: boolean;
    };
    water_ml: number;
    nutrients: {
      code: string;
      eaten: number;
      incomplete: boolean;
      unknown: boolean;
    }[];
  };
};

const goalsKey = (date: string) => ["goals", date] as const;
export const goalsProgressKey = (date: string) =>
  [...goalsKey(date), "progress"] as const;

export function useGoalsProgressQuery(date: string) {
  return useQuery({
    queryKey: goalsProgressKey(date),
    queryFn: ({ signal }) =>
      api<GoalsWithProgress>(
        `/api/goals?date=${encodeURIComponent(date)}&include=progress`,
        { signal },
      ),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(date),
    placeholderData: keepPreviousData,
  });
}
