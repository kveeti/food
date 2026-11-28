import { Temporal } from "@js-temporal/polyfill";
import * as v from "valibot";

import { type GoalNutrient, type GoalPeriod } from "../../api/goals.ts";

export function parseGoalAmount(value: string | undefined) {
  return value?.trim() ? Number(value.replace(",", ".")) : null;
}

const amountSchema = v.pipe(
  v.string(),
  v.trim(),
  v.check(
    (value) => value === "" || /^[-+]?[0-9]+([.,][0-9]+)?$/.test(value),
    "Enter a number.",
  ),
  v.transform((value) => parseGoalAmount(value)),
  v.check(
    (value) => value === null || Number.isFinite(value),
    "Enter a finite number.",
  ),
);

const positiveAmountSchema = v.pipe(
  amountSchema,
  v.check((value) => value === null || value > 0, "Use positive goals."),
);

const waterSchema = v.pipe(
  amountSchema,
  v.check(
    (value) =>
      value === null ||
      (Number.isInteger(value) && value >= 10 && value <= 100000),
    "Use whole ml between 10 and 100,000.",
  ),
);

export function goalFormValues(period: GoalPeriod | undefined) {
  return {
    dailyBurn: period?.dailyBurn?.toString() ?? "",
    adjustment: period?.adjustment?.toString() ?? "",
    water: period?.water?.toString() ?? "",
    nutrients: Object.fromEntries(
      Object.entries(period?.nutrients ?? {}).map(([code, value]) => [
        code,
        String(value),
      ]),
    ),
  };
}

export function createGoalFormSchema(nutrients: GoalNutrient[]) {
  const nutrientSchema = v.optional(positiveAmountSchema);
  const nutrientEntries: Record<string, typeof nutrientSchema> =
    Object.fromEntries(
      nutrients.map((nutrient) => [nutrient.code, nutrientSchema]),
    );

  return v.pipe(
    v.object({
      startsOn: v.pipe(
        v.string(),
        v.check((value) => {
          try {
            return Temporal.PlainDate.from(value).toString() === value;
          } catch {
            return false;
          }
        }, "Choose a valid start date."),
      ),
      selectedUntil: v.optional(v.nullable(v.string())),
      values: v.object({
        dailyBurn: positiveAmountSchema,
        adjustment: amountSchema,
        water: waterSchema,
        nutrients: v.object(nutrientEntries),
      }),
    }),
    v.check(({ values }) => {
      const burn = values.dailyBurn;
      const adjustment = values.adjustment;
      return (
        (burn === null && adjustment === null) ||
        (burn !== null &&
          adjustment !== null &&
          Number.isFinite(burn + adjustment) &&
          burn + adjustment > 0)
      );
    }, "Enter a daily burn and adjustment that give a calorie goal above 0, or clear both."),
    v.transform(({ startsOn, selectedUntil, values }) => ({
      selectedUntil,
      period: {
        startsOn,
        dailyBurn: values.dailyBurn,
        adjustment: values.adjustment,
        water: values.water,
        nutrients: Object.fromEntries(
          Object.entries(values.nutrients).flatMap(([code, value]) =>
            value == null ? [] : [[code, value] as const],
          ),
        ),
      },
    })),
  );
}

export type GoalFormSchema = ReturnType<typeof createGoalFormSchema>;
