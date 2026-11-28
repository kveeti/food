import { expect, test } from "@playwright/test";

import {
  closeWaterDrawer,
  expectSameDocument,
  finishSetup,
  login,
  markDocument,
  openWaterDrawer,
} from "./helpers.ts";

test("requires and saves locale and timezone", async ({ page }) => {
  await login(page);

  await expect(
    page.getByRole("heading", { name: "Set up Food" }),
  ).toBeVisible();
  await expect(page.getByLabel("Locale")).toHaveValue("en-US");
  await expect(page.getByLabel("Timezone")).toHaveValue("Europe/Helsinki");

  await page.getByLabel("Locale").fill("en-FI");
  await markDocument(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expectSameDocument(page);

  await page
    .getByRole("link", { name: "You" })
    .dispatchEvent("pointerdown", { button: 0, isPrimary: true });
  await expect(page).toHaveURL(/\/settings$/);
  await expectSameDocument(page);
  await expect(page.getByLabel("Locale")).toHaveValue("en-FI");
  await expect(page.getByLabel("Timezone")).toHaveValue("Europe/Helsinki");
});

test("shows the previous water total while another day loads", async ({
  page,
}) => {
  await login(page);

  const progressPattern = /\/api\/goals\?.*include=progress/;
  let releaseInitial!: () => void;
  const initialGate = new Promise<void>((resolve) => {
    releaseInitial = resolve;
  });
  await page.route(progressPattern, async (route) => {
    await initialGate;
    await route.continue();
  });

  await finishSetup(page);
  const dayTotals = page.getByRole("region", { name: "Day totals" });
  await expect(
    dayTotals.getByRole("status", { name: "Loading water total" }),
  ).toBeVisible();
  await expect(
    page.getByRole("status", { name: "Loading nutrient totals" }),
  ).toBeVisible();

  releaseInitial();
  const total = page.getByLabel("Water total");
  await expect(total).toHaveText("0 ml");
  await expect(dayTotals).toHaveAttribute("aria-busy", "false");
  await page.unroute(progressPattern);

  let releasePreviousDay!: () => void;
  const previousDayGate = new Promise<void>((resolve) => {
    releasePreviousDay = resolve;
  });
  await page.route(progressPattern, async (route) => {
    await previousDayGate;
    await route.continue();
  });

  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(total).toHaveText("0 ml");
  await expect(dayTotals).toHaveAttribute("aria-busy", "true");

  releasePreviousDay();
  await expect(dayTotals).toHaveAttribute("aria-busy", "false");
});

test("shows one retryable error when daily totals fail", async ({ page }) => {
  await login(page);

  const progressPattern = /\/api\/goals\?.*include=progress/;
  let failing = true;
  await page.route(progressPattern, (route) =>
    failing
      ? route.fulfill({ status: 500, body: "Could not load goals" })
      : route.continue(),
  );

  await finishSetup(page);
  const dayTotals = page.getByRole("region", { name: "Day totals" });
  await expect(dayTotals.getByRole("alert")).toHaveText(
    "Error loading daily totals",
    { timeout: 10_000 },
  );
  await expect(dayTotals.getByRole("alert")).toHaveCount(1);
  await expect(page.getByLabel("Calorie total")).toHaveCount(0);
  await expect(page.getByLabel("Water total")).toHaveCount(0);

  failing = false;
  await dayTotals.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Calorie total")).toHaveText("0 kcal");
  await expect(page.getByLabel("Water total")).toHaveText("0 ml");
  await expect(dayTotals.getByRole("alert")).toHaveCount(0);
});

test("logs water with the glass and bottle controls", async ({ page }) => {
  await login(page);
  await finishSetup(page);

  const total = page.getByLabel("Water total");
  await expect(total).toHaveText("0 ml");
  await openWaterDrawer(page);

  const glass = page.getByRole("slider", { name: "Glass amount" });
  await expect(glass).toHaveAttribute("aria-valuenow", "250");
  const bounds = await glass.boundingBox();
  expect(bounds).not.toBeNull();
  await glass.click({
    position: { x: bounds!.width / 2, y: bounds!.height / 2 },
  });
  await expect(glass).toHaveAttribute("aria-valuenow", "300");

  const glassRequest = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/water-entries") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Add water" }).click();
  expect((await glassRequest).ok()).toBe(true);
  await expect(total).toHaveText("300 ml");

  const entries = page.getByRole("list", { name: "Water entries" });
  await expect(entries.getByText("300 ml")).toBeVisible();

  const bottle = page.getByRole("slider", { name: "Bottle amount" });
  await bottle.click();
  await expect(bottle).toHaveAttribute("aria-current", "true");
  await expect(bottle).toHaveAttribute("aria-valuenow", "1000");
  await bottle.press("End");
  await expect(bottle).toHaveAttribute("aria-valuenow", "1500");

  const bottleRequest = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/water-entries") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Add water" }).click();
  expect((await bottleRequest).ok()).toBe(true);
  await expect(total).toHaveText("1,800 ml");
  await expect(entries.getByText("1,500 ml")).toBeVisible();

  const deleteRequest = page.waitForResponse(
    (response) =>
      response.url().includes("/api/water-entries/") &&
      response.request().method() === "DELETE",
  );
  await page.getByRole("button", { name: /Delete 300 ml water entry/ }).click();
  expect((await deleteRequest).ok()).toBe(true);
  await expect(total).toHaveText("1,500 ml");
  await expect(entries.getByText("300 ml")).toHaveCount(0);

  await closeWaterDrawer(page);
  await markDocument(page);
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(page).toHaveURL(/\?date=\d{4}-\d{2}-\d{2}$/);
  await expect(total).toHaveText("0 ml");
  await expectSameDocument(page);

  await page.getByRole("link", { name: "Today" }).dispatchEvent("pointerdown", {
    button: 0,
    isPrimary: true,
    pointerType: "touch",
  });
  await expect(page).toHaveURL((url) => url.pathname === "/" && !url.search);
  await expect(total).toHaveText("1,500 ml");
  await expectSameDocument(page);
});

test("keeps profile edits after a failed save and saves them after another edit", async ({
  page,
}) => {
  await login(page);
  await finishSetup(page);
  await page.getByRole("link", { name: "You" }).click();

  let isFailing = true;
  await page.route("**/api/settings", (route) =>
    route.request().method() === "PUT" && isFailing
      ? route.fulfill({ status: 500, body: "Save failed" })
      : route.continue(),
  );
  const status = page.getByRole("status", { name: "Settings save status" });
  await page.getByLabel("Locale", { exact: true }).fill("fi-FI");
  await page.getByLabel("Timezone", { exact: true }).fill("Pacific/Honolulu");
  await expect(page.getByRole("alert")).toHaveText("Error saving settings");
  await expect(status).toContainText("Settings not saved");
  await expect(page.getByLabel("Locale", { exact: true })).toHaveValue("fi-FI");
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveValue(
    "Pacific/Honolulu",
  );

  isFailing = false;
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/settings") &&
      response.request().method() === "PUT",
  );
  await page.getByLabel("Locale", { exact: true }).fill("en-FI");
  expect((await saved).ok()).toBe(true);
  await expect(status).toContainText("Saved");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Locale", { exact: true })).toHaveValue("en-FI");
  await expect(page.getByLabel("Timezone", { exact: true })).toHaveValue(
    "Pacific/Honolulu",
  );
});

test("shows save status only while saving and soon after", async ({ page }) => {
  await login(page);
  await finishSetup(page);
  await page.getByRole("link", { name: "You" }).click();

  let releaseSave!: () => void;
  const saveGate = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "PUT") await saveGate;
    await route.continue();
  });

  const status = page.getByRole("status", { name: "Settings save status" });
  await page.getByLabel("Locale", { exact: true }).fill("en-FI");
  await expect(status).toBeEmpty();
  await expect(status).toContainText("Saving settings");

  releaseSave();
  await expect(status).toContainText("Saved");
  await expect(status).toBeEmpty({ timeout: 3_000 });
});
