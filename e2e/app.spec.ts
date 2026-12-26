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
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Part 2 of 3");
  await page.reload();
  await button(page, "Continue").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Part 2 of 3");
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

test("the warm-up brings back recent lessons daily and older ones monthly, weak ones sooner", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 2, 1, 9));
  await page.goto("/");
  const day = (n: number) => new Date(Date.UTC(2026, 2, 1 - n)).toISOString().slice(0, 10);
  // 40 lessons, one a day up to yesterday. Saved before the warm-up existed, so nothing says when they were revised.
  const old = { version: 1, completed: Array.from({ length: 40 }, (_, i) => day(40 - i)), step: 0, passes: 0, tries: [] };
  const open = async (progress: object) => {
    await page.evaluate((p) => localStorage.setItem("progress", JSON.stringify(p)), progress);
    await page.reload();
  };
  const title = page.getByRole("heading", { name: /to recite from memory/ });

  await open(old);
  await expect(page.getByText("Lesson 41 of")).toBeVisible();
  await expect(title).toHaveText("11 lessons to recite from memory"); // 7 recent and, of 11 overdue, a day's share of 4

  const revised = Object.fromEntries(old.completed.map((_, i) => [i, { on: day(8), clean: i !== 3 }]));
  await open({ ...old, revised });
  await expect(title).toHaveText("8 lessons to recite from memory"); // 7 recent and the weak one
  await page.clock.setFixedTime(new Date(2026, 1, 27, 9)); // two days earlier: too soon for the weak one
  await open({ ...old, completed: old.completed.slice(0, 38), revised });
  await expect(title).toHaveText("7 lessons to recite from memory");

  await button(page, "Start the warm-up").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Warm-up, 1 of 7");
  await expect(button(page, "Hear Al-Husary")).toHaveCount(0);
  for (let i = 0; i < 7; i++) await button(page, "Skip for now").click();
  await expect(page.getByText("7 lessons are still to recite")).toBeVisible();
  await button(page, "Go to the new lesson").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Part 1 of/);
});

test("the progress screen adds up finished lessons", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 2, 10, 9));
  await page.goto("/");
  await page.evaluate(() => {
    // Ten days to the 9th with the 4th missed and two lessons on the 7th. Nothing yet on the 10th.
    const completed = ["02-28", "03-01", "03-02", "03-03", "03-05", "03-06", "03-07", "03-07", "03-08", "03-09"].map((d) => `2026-${d}`);
    localStorage.setItem("progress", JSON.stringify({ version: 1, completed, step: 0, passes: 0, tries: [] }));
  });
  await page.reload();
  await button(page, "See your progress").click();
  await expect(page.getByRole("heading", { name: "5 days in a row" })).toBeVisible();
  await expect(page.locator(".calendar .done")).toHaveCount(8);
  await expect(page.getByLabel("7 March, 2 lessons finished")).toBeVisible();
  await expect(page.locator(".calendar .today")).toHaveText("10");
  await button(page, "Month before").click();
  await expect(page.locator(".calendar .done")).toHaveText("28");
  await expect(page.getByText("At your recent pace of 1.0 lessons a day.")).toBeVisible(); // 10 in 10 days
  await expect(page.getByRole("heading", { name: "Finish around February 2031" })).toBeVisible(); // 1,793 days on
  await page.screenshot({ path: "test-results/progress.png", fullPage: true });
});
