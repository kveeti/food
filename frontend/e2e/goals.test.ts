import { expect, test, type Page } from "@playwright/test";

import { finishSetup, login } from "./helpers.ts";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-15T12:00:00Z"));
  await login(page);
  await finishSetup(page);
  await expect(page.getByLabel("Calorie total", { exact: true })).toHaveText(
    "0 kcal",
  );
  await page.getByRole("link", { name: "You", exact: true }).click();
});

test("keeps invalid goals unsaved and lets the user correct them", async ({
  page,
}) => {
  const goals = page.getByRole("region", { name: "Goals", exact: true });
  await goals.getByRole("button", { name: "Add goals", exact: true }).click();
  const form = page.getByRole("form", { name: "Add goals" });
  await form.getByLabel("Daily burn (kcal)", { exact: true }).fill("2400");
  await form.getByLabel("Adjustment (kcal)", { exact: true }).fill("-2400");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("calorie goal above 0");
  await form.getByLabel("Daily burn (kcal)", { exact: true }).fill("");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("or clear both");
  await form.getByLabel("Daily burn (kcal)", { exact: true }).fill("2400");
  await form.getByLabel("Adjustment (kcal)", { exact: true }).fill("-400");
  await form.getByLabel("Water (ml)", { exact: true }).fill("9");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("between 10 and 100,000");
  await form.getByLabel("Water (ml)", { exact: true }).fill("2500.5");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "Use whole ml between 10 and 100,000.",
  );
  await form.getByLabel("Water (ml)", { exact: true }).fill("2500");
  await form.getByLabel("Protein (g)", { exact: true }).fill("nope");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("alert")).toHaveText("Enter a number.");
  await form.getByLabel("Protein (g)", { exact: true }).fill("0");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("positive goals");
  const unsaved = await page.request.get("/api/goals?date=2026-11-15");
  expect(await unsaved.json()).toMatchObject({ starts_on: null });
  await form.getByLabel("Protein (g)", { exact: true }).fill("150");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  const periods = goals.getByRole("list", { name: "Goal periods" });
  await expect(periods).toContainText("2,000 kcal");
  await expect(periods).toContainText("2,500 ml");
  await expect(periods).toContainText("Protein 150 g");
});

test("saves real nutrient targets, refreshes diary goals, and persists edits after reload", async ({
  page,
}) => {
  const goals = page.getByRole("region", { name: "Goals", exact: true });
  await goals.getByRole("button", { name: "Add goals", exact: true }).click();
  const form = page.getByRole("form", { name: "Add goals" });
  await form.getByLabel("Daily burn (kcal)", { exact: true }).fill("2400");
  await form.getByLabel("Adjustment (kcal)", { exact: true }).fill("-400");
  await form.getByLabel("Water (ml)", { exact: true }).fill("2500");
  await form.getByLabel("Protein (g)", { exact: true }).fill("140");
  await form
    .getByRole("combobox", { name: "Add nutrient", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Search nutrients" })
    .fill("vitamin d");
  await page.getByRole("option", { name: "Vitamin D µg", exact: true }).click();
  await expect(
    form.getByLabel("Vitamin D (µg)", { exact: true }),
  ).toBeFocused();
  await page.keyboard.insertText("10");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(goals.getByRole("list", { name: "Goal periods" })).toContainText(
    "Vitamin D 10 µg",
  );
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByLabel("Calorie total", { exact: true })).toHaveText(
    "0 / 2,000 kcal",
  );
  await expect(page.getByLabel("Water total", { exact: true })).toHaveText(
    "0 / 2,500 ml",
  );
  await expect(page.getByRole("region", { name: "Day totals" })).toContainText(
    "0 / 140 g",
  );
  await page.getByRole("link", { name: "You", exact: true }).click();
  await page.reload();
  await goals
    .getByRole("button", {
      name: "Edit goals starting November 15",
      exact: true,
    })
    .click();
  const edit = page.getByRole("form", { name: "Edit goals" });
  await expect(edit.getByLabel("Vitamin D (µg)", { exact: true })).toHaveValue(
    "10",
  );
  await edit.getByLabel("Adjustment (kcal)", { exact: true }).fill("-200");
  await edit.getByLabel("Protein (g)", { exact: true }).fill("");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(goals.getByRole("list", { name: "Goal periods" })).toContainText(
    "2,200 kcal",
  );
  await page.reload();
  await expect(
    goals.getByRole("list", { name: "Goal periods" }),
  ).not.toContainText("Protein");
  await expect(goals.getByRole("list", { name: "Goal periods" })).toContainText(
    "Vitamin D 10 µg",
  );
});

test("requires confirmation on the server and moves a period without rewriting later snapshots", async ({
  page,
}) => {
  const starts = ["2026-11-01", "2026-12-01", "2027-01-01"];
  for (const [index, startsOn] of starts.entries()) {
    await savePeriod(page, startsOn, {
      water_ml: 2500 + index * 250,
      nutrients: [{ code: "protein", value: 140 + index * 10 }],
    });
  }
  const refused = await page.request.put("/api/goal-periods", {
    data: {
      starts_on: "2026-11-15",
      previous_starts_on: "2026-11-01",
      until: "2027-01-01",
      replace_starts: [],
      daily_burn_kcal: 2400,
      food_adjustment_kcal: -200,
      water_ml: 2600,
      nutrients: [{ code: "protein", value: 155 }],
    },
  });
  expect(refused.status()).toBe(400);
  const original = await page.request.get("/api/goals?date=2026-12-15");
  expect(await original.json()).toMatchObject({
    starts_on: "2026-12-01",
    water_ml: 2750,
  });
  await page.reload();
  const goals = page.getByRole("region", { name: "Goals", exact: true });
  await goals
    .getByRole("button", {
      name: "Edit goals starting November 1",
      exact: true,
    })
    .click();
  const form = page.getByRole("form", { name: "Edit goals" });
  await form.getByRole("button", { name: "Schedule...", exact: true }).click();
  await form.getByLabel("From", { exact: true }).fill("2026-11-15");
  await form.getByLabel("Protein (g)", { exact: true }).fill("155");
  await form.getByRole("combobox", { name: "Until", exact: true }).click();
  await page
    .getByRole("option", { name: "January 1, 2027", exact: true })
    .click();
  await expect(
    form.getByRole("button", {
      name: "November 15 – December 31",
      exact: true,
    }),
  ).toBeVisible();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Replace saved goals?",
  });
  await expect(dialog.getByRole("listitem")).toHaveText(["December 1, 2026"]);
  await dialog
    .getByRole("button", { name: "Replace and save", exact: true })
    .click();
  await expect(
    goals.getByRole("button", {
      name: "Edit goals starting November 1",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    goals.getByRole("button", {
      name: "Edit goals starting December 1",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(goals.getByRole("list", { name: "Goal periods" })).toContainText(
    "Protein 155 g",
  );
  await page.reload();
  await goals
    .getByRole("button", {
      name: "Edit goals starting January 1, 2027",
      exact: true,
    })
    .click();
  await expect(form.getByLabel("Protein (g)", { exact: true })).toHaveValue(
    "160",
  );
  await expect(form.getByLabel("Water (ml)", { exact: true })).toHaveValue(
    "3000",
  );
});

test("loads real history in pages and saves an older period without changing current goals", async ({
  page,
}) => {
  const starts = [
    "2025-11-01",
    "2026-05-01",
    "2026-06-01",
    "2026-07-01",
    "2026-08-01",
    "2026-10-01",
    "2026-11-01",
    "2026-12-01",
  ];
  for (const startsOn of starts) {
    await savePeriod(page, startsOn, {
      water_ml: 2500,
      nutrients: [{ code: "protein", value: 140 }],
    });
  }
  await page.reload();
  const goals = page.getByRole("region", { name: "Goals", exact: true });
  await goals
    .getByRole("button", { name: "Edit goals starting October 1", exact: true })
    .waitFor({ state: "attached" });
  await goals
    .getByRole("region", { name: "Goal periods", exact: true })
    .press("Home");
  await goals
    .getByRole("button", {
      name: "Edit goals starting November 1, 2025",
      exact: true,
    })
    .click();
  const form = page.getByRole("form", { name: "Edit goals" });
  await form.getByRole("button", { name: "Schedule...", exact: true }).click();
  await expect(
    form.getByRole("combobox", { name: "Until", exact: true }),
  ).toHaveText(/May 1/);
  await form.getByLabel("Protein (g)", { exact: true }).fill("175");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(goals.getByRole("list", { name: "Goal periods" })).toContainText(
    "Protein 175 g",
  );
  await page.reload();
  await goals
    .getByRole("button", {
      name: "Edit goals starting November 1",
      exact: true,
    })
    .click();
  await expect(form.getByLabel("Protein (g)", { exact: true })).toHaveValue(
    "140",
  );
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await goals
    .getByRole("region", { name: "Goal periods", exact: true })
    .press("Home");
  await goals
    .getByRole("button", {
      name: "Edit goals starting November 1, 2025",
      exact: true,
    })
    .click();
  await expect(form.getByLabel("Protein (g)", { exact: true })).toHaveValue(
    "175",
  );
});

test("retries real load, save, and delete failures without losing the draft or saved goals", async ({
  page,
}) => {
  let isLoadFailing = true;
  await page.route(/\/api\/goal-periods\?from=/, (route) =>
    isLoadFailing
      ? route.fulfill({ status: 500, body: "Could not load goals" })
      : route.continue(),
  );
  await page.reload();
  const goals = page.getByRole("region", { name: "Goals", exact: true });
  await expect(goals.getByRole("alert")).toHaveText("Could not load goals.");
  await expect(
    goals.getByRole("button", { name: "Add goals", exact: true }),
  ).not.toBeVisible();
  isLoadFailing = false;
  await goals.getByRole("button", { name: "Try again", exact: true }).click();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let isSaveFailing = true;
  await page.route("**/api/goal-periods", async (route) => {
    await gate;
    if (isSaveFailing)
      await route.fulfill({ status: 500, body: "Could not save goals" });
    else await route.continue();
  });
  await goals.getByRole("button", { name: "Add goals", exact: true }).click();
  const form = page.getByRole("form", { name: "Add goals" });
  await form.getByLabel("Daily burn (kcal)", { exact: true }).fill("2400");
  await form.getByLabel("Adjustment (kcal)", { exact: true }).fill("-400");
  await form.getByLabel("Protein (g)", { exact: true }).fill("155");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByRole("button", { name: "Saving…", exact: true }),
  ).toBeDisabled();
  release();
  await expect(form.getByRole("alert")).toHaveText(
    "Could not save goals. Try again.",
  );
  await expect(form.getByLabel("Protein (g)", { exact: true })).toHaveValue(
    "155",
  );
  isSaveFailing = false;
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(goals.getByRole("list", { name: "Goal periods" })).toContainText(
    "Protein 155 g",
  );
  let isDeleteFailing = true;
  await page.route("**/api/goal-periods/2026-11-15", (route) =>
    isDeleteFailing
      ? route.fulfill({ status: 500, body: "Could not delete goals" })
      : route.continue(),
  );
  await goals
    .getByRole("button", {
      name: "Edit goals starting November 15",
      exact: true,
    })
    .click();
  await page
    .getByRole("form", { name: "Edit goals" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  const dialog = page.getByRole("alertdialog", { name: "Delete this period?" });
  await dialog
    .getByRole("button", { name: "Delete period", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "Could not delete this period. Try again.",
  );
  isDeleteFailing = false;
  await dialog
    .getByRole("button", { name: "Delete period", exact: true })
    .click();
  await expect(
    goals.getByRole("button", { name: "Add goals", exact: true }),
  ).toBeVisible();
  const saved = await page.request.get("/api/goals?date=2026-11-15");
  expect(await saved.json()).toMatchObject({ starts_on: null });
});

test("keeps a period saved elsewhere after a rejected save", async ({
  page,
}) => {
  const goals = page.getByRole("region", { name: "Goals", exact: true });
  const addGoals = goals.getByRole("button", {
    name: "Add goals",
    exact: true,
  });
  await expect(addGoals).toBeVisible();
  const loaded = page.waitForResponse(/\/api\/goal-periods\?from=/);
  await addGoals.click();
  await loaded;
  await savePeriod(page, "2026-12-01", { water_ml: 3000, nutrients: [] });
  const form = page.getByRole("form", { name: "Add goals" });
  await form.getByLabel("Water (ml)", { exact: true }).fill("2500");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "Saved goals changed. Review and save again.",
  );
  await form.getByRole("button", { name: "Save", exact: true }).click();
  const periods = goals.getByRole("list", { name: "Goal periods" });
  await expect(periods.getByRole("listitem")).toHaveText([
    /November 15 – November 30.*2,500 ml/,
    /December 1 onward.*3,000 ml/,
  ]);
});

test("edits saved goals with the values the user entered", async ({ page }) => {
  await savePeriod(page, "2026-11-01", {
    daily_burn_kcal: 2400,
    food_adjustment_kcal: -999,
    nutrients: [{ code: "sodium", value: 1001 }],
  });
  await page.reload();
  await page
    .getByRole("region", { name: "Goals", exact: true })
    .getByRole("button", {
      name: "Edit goals starting November 1",
      exact: true,
    })
    .click();
  const form = page.getByRole("form", { name: "Edit goals" });
  await expect(
    form.getByLabel("Adjustment (kcal)", { exact: true }),
  ).toHaveValue("-999");
  await expect(form.getByLabel("Sodium (mg)", { exact: true })).toHaveValue(
    "1001",
  );
});

test("shows a start date error when the schedule is collapsed", async ({
  page,
}) => {
  await page
    .getByRole("region", { name: "Goals", exact: true })
    .getByRole("button", { name: "Add goals", exact: true })
    .click();
  const form = page.getByRole("form", { name: "Add goals" });
  const schedule = form.getByRole("button", {
    name: "Schedule...",
    exact: true,
  });
  await schedule.click();
  await form.getByLabel("From", { exact: true }).fill("");
  await schedule.click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByText("Choose a valid start date.")).toBeVisible();
  await expect(form.getByLabel("From")).toBeFocused();
});

test("keeps the draft when the screen changes size", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("region", { name: "Goals", exact: true })
    .getByRole("button", { name: "Add goals", exact: true })
    .click();
  const form = page.getByRole("form", { name: "Add goals" });
  await form.getByLabel("Water (ml)", { exact: true }).fill("2500");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(form.getByLabel("Water (ml)", { exact: true })).toHaveValue(
    "2500",
  );
});

async function savePeriod(
  page: Page,
  startsOn: string,
  goals: {
    daily_burn_kcal?: number;
    food_adjustment_kcal?: number;
    water_ml?: number;
    nutrients: { code: string; value: number }[];
  },
) {
  const response = await page.request.put("/api/goal-periods", {
    data: {
      daily_burn_kcal: 2400,
      food_adjustment_kcal: -400,
      water_ml: null,
      ...goals,
      starts_on: startsOn,
      until: null,
      replace_starts: [],
    },
  });
  expect(response.ok()).toBe(true);
}
