import { expect, test } from "@playwright/test";

test.skip(!process.env.CLIP, "set CLIP to a recording of Yā-Sīn 1-5");

test("a clean recitation is followed to the end with no mistakes", async ({ page }) => {
  await page.goto("/?passage=yasin");
  // The fake microphone plays from the moment it opens, so load the model in a first take.
  for (let take = 0; take < 2; take++) {
    if (take) await page.click("#toggle");
    await expect(page.locator("#toggle")).toHaveText("Start");
    await page.click("#toggle");
    await expect(page.locator("#status")).toContainText("Listening", { timeout: 120_000 });
  }
  await expect(page.locator(".word").last()).toHaveClass(/said/, { timeout: 60_000 });
  await page.click("#toggle");
  await expect(page.locator("#verdict")).toHaveText("Clean pass", { timeout: 30_000 });
  await expect(page.locator("#mistakes li")).toHaveCount(0);
});
