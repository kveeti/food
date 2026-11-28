import {
  Field as FormField,
  setInput,
  useField,
  type FormStore,
} from "@formisch/react";
import { type ReactNode } from "react";

import { type GoalNutrient } from "../../api/goals.ts";
import { Field } from "../../ui/input/field.tsx";
import { useI18n } from "../i18n/use-i18n.tsx";
import { GoalAmountInput } from "./goal-amount-input.tsx";
import { type GoalFormSchema, parseGoalAmount } from "./goal-form-schema.ts";
import { GoalNutrientPicker } from "./goal-nutrient-picker.tsx";

export function GoalAmounts(props: {
  form: FormStore<GoalFormSchema>;
  nutrients: GoalNutrient[];
  children: ReactNode;
}) {
  const { f } = useI18n();
  const valuesField = useField(props.form, { path: ["values"] });
  const values = valuesField.input;
  const visibleNutrients = props.nutrients.filter(
    (nutrient) =>
      nutrient.isDefault || values.nutrients[nutrient.code] !== undefined,
  );
  const availableNutrients = props.nutrients.filter(
    (nutrient) => !visibleNutrients.includes(nutrient),
  );
  const burn = parseGoalAmount(values.dailyBurn);
  const adjustment = parseGoalAmount(values.adjustment);
  const calorieGoal =
    burn !== null && adjustment !== null ? burn + adjustment : null;

  return (
    <>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
        {props.children}
        <div>
          <div className="grid grid-cols-2 gap-4">
            {(
              [
                { code: "dailyBurn", name: "Daily burn" },
                { code: "adjustment", name: "Adjustment" },
              ] as const
            ).map((field) => (
              <FormField
                key={field.code}
                of={props.form}
                path={["values", field.code]}
              >
                {(formField) => (
                  <Field label={field.name} error={formField.errors?.[0]}>
                    <GoalAmountInput
                      {...formField.props}
                      aria-label={`${field.name} (kcal)`}
                      unit="kcal"
                      inputMode="decimal"
                      autoComplete="off"
                      value={formField.input ?? ""}
                      error={!!formField.errors}
                    />
                  </Field>
                )}
              </FormField>
            ))}
          </div>
          <div className="mt-4 flex items-baseline justify-between gap-3 border-b border-gray-200 pb-4 text-gray-950">
            <span className="text-md">Calorie goal</span>
            <output className="text-lg font-semibold tabular-nums">
              {calorieGoal !== null && Number.isFinite(calorieGoal)
                ? `${f.calories(calorieGoal)} kcal`
                : "—"}
            </output>
          </div>
        </div>
        <div className="space-y-4">
          {[
            {
              code: "water",
              name: "Water",
              unit: "ml",
              path: ["values", "water"] as const,
            },
            ...visibleNutrients.map((nutrient) => ({
              ...nutrient,
              path: ["values", "nutrients", nutrient.code] as const,
            })),
          ].map((field) => (
            <FormField key={field.code} of={props.form} path={field.path}>
              {(formField) => (
                <label className="flex items-center justify-between gap-4">
                  <span className="text-md text-gray-900">{field.name}</span>
                  <span className="flex w-40 shrink-0 flex-col gap-1.5">
                    <GoalAmountInput
                      {...formField.props}
                      aria-label={`${field.name} (${field.unit})`}
                      name={field.code}
                      unit={field.unit}
                      inputMode={field.code === "water" ? "numeric" : "decimal"}
                      autoComplete="off"
                      value={formField.input ?? ""}
                      error={!!formField.errors}
                    />
                    {formField.errors && (
                      <span
                        role="alert"
                        className="text-sm text-[var(--input-invalid-text)]"
                      >
                        {formField.errors[0]}
                      </span>
                    )}
                  </span>
                </label>
              )}
            </FormField>
          ))}
        </div>
      </div>
      <div className="shrink-0 px-4 py-1 sm:px-6">
        <GoalNutrientPicker
          nutrients={availableNutrients}
          onSelect={(code) =>
            setInput(props.form, {
              path: ["values", "nutrients", code],
              input: "",
            })
          }
        />
      </div>
    </>
  );
}
