import { mkdirSync } from "node:fs";
import { test, expect } from "@playwright/test";

const screenshots = process.env.JOURNAL_PLAYER_SCREENSHOTS;
if (screenshots) mkdirSync(screenshots, { recursive: true });

test("portrait framing keeps faces visible across screen sizes", async ({ page }) => {
  await page.goto("/");
  for (const [index, name] of ["Balasar", "Grug", "Galador", "Leafland"].entries()) {
    if (index) await page.getByRole("button", { name: "Switch character" }).click();
    await page.getByRole("button", { name: new RegExp(name) }).click();
    await expect(page.getByRole("heading", { name: name + "’s Journal" })).toBeVisible();
    const portrait = page.locator(".painted-hero");
    await portrait.evaluate((el: HTMLImageElement) => el.decode());
    for (const viewport of [{ width: 1440, height: 740 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      if (name !== "Leafland") {
        expect(await portrait.evaluate(el => getComputedStyle(el).objectPosition)).toBe("50% 0%");
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      if (screenshots) await page.screenshot({ path: screenshots + "/" + name.toLowerCase() + "-" + viewport.width + ".png" });
    }
  }
});

test("session detail uses compact art and avoids repeating its title", async ({ page }) => {
  await page.route("**/api/journal", async route => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const feed = await response.json();
    const session = feed.entries.find((entry: { id: string }) => entry.id === "day");
    if (session) {
      session.title = "The Copper Crossing";
      session.sessionTitle = "The Copper Crossing";
    }
    await route.fulfill({ response, json: feed });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Leafland/ }).click();
  await page.getByRole("link", { name: "Journal", exact: true }).click();
  await page.getByRole("link", { name: /The Copper Crossing/ }).click();
  const title = page.getByRole("heading", { name: "The Copper Crossing" });
  await expect(title).toBeVisible();
  await expect(page.locator(".session-label")).toHaveText("Session 20");
  await expect(page.locator(".session-ornament")).toBeVisible();
  await expect(page.locator(".detail-art")).toHaveCount(0);
  const body = page.getByText("The party reached Khundrukar at dusk.");
  for (const viewport of [{ width: 1440, height: 740 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const [heading, ornament, text, bar] = await Promise.all([
      title.boundingBox(), page.locator(".session-ornament").boundingBox(),
      body.boundingBox(), page.locator(".tab-bar").boundingBox(),
    ]);
    expect(heading && ornament && text && bar).toBeTruthy();
    if (!heading || !ornament || !text || !bar) throw Error("Missing session layout bounds");
    expect(heading.height).toBeLessThan(100);
    expect(ornament.height).toBeLessThan(24);
    expect(text.y + text.height).toBeLessThan(bar.y);
    if (screenshots) await page.screenshot({ path: screenshots + "/session-" + viewport.width + ".png" });
  }
});
