import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("progress") ?? "null"));

async function openYasin(page: Page) {
  await button(page, "Choose a section").click();
  await page.getByLabel("Surah").selectOption("36");
  await button(page, "Open").click();
}

test("a new lesson starts at Al-Baqarah 1 and remembers its place", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Al-Baqara 1 to 4" })).toBeVisible();
  await button(page, "Start").click();
  await button(page, "Next").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Part 2 of 4");
  await page.reload();
  await button(page, "Continue").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Part 2 of 4");
});

test("the next lesson can be started early, and the day after works as usual", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 0, 5, 23, 50));
  await page.goto("/");
  await page.evaluate(() =>
    localStorage.setItem("progress", JSON.stringify({ version: 1, completed: ["2026-01-05"], step: 0, passes: 0, tries: [] })),
  );
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Today's lesson is done");
  await expect(button(page, "Take the test")).toHaveCount(0);
  await button(page, "Start the next lesson").click();
  await button(page, "Next").click();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Extra lesson");
  await expect(page.getByRole("heading", { name: "Al-Baqara 5 to 7" })).toBeVisible();
  // Left unfinished, it becomes the next day's lesson, with its place kept.
  await page.clock.setFixedTime(new Date(2026, 0, 6, 0, 10));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Today's lesson");
  await expect(page.getByRole("heading", { name: "Al-Baqara 5 to 7" })).toBeVisible();
  await expect(button(page, "Continue")).toBeVisible();
  // Two finished in one day still leave one for the next.
  await page.evaluate(() =>
    localStorage.setItem(
      "progress",
      JSON.stringify({ version: 1, completed: ["2026-01-05", "2026-01-05"], step: 0, passes: 0, extra: "2026-01-05", tries: [] }),
    ),
  );
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Today's lesson");
  await expect(page.getByRole("heading", { name: "Al-Baqara 8 to 11" })).toBeVisible();
});

test("a clean recitation is followed to the end", async ({ page }) => {
  test.skip(!process.env.CLIP, "set CLIP to a recording of Yā-Sīn 1-5");
  await page.goto("/");
  await openYasin(page);
  // The fake microphone plays from the moment it opens, so load the model in a first take.
  await button(page, "Recite").click();
  await expect(page.getByRole("status")).toContainText("Listening", { timeout: 120_000 });
  await button(page, "Stop").click();
  await button(page, "Recite again").click();
  // It stops by itself after the last word.
  await expect(page.getByRole("heading", { name: "No mistakes heard" })).toBeVisible({ timeout: 90_000 });
  await expect(page.locator(".word:not(.said)")).toHaveCount(0);
  expect((await saved(page)).tries.at(-1).result).toBe("clean");
});
