import { test, expect, type Page } from "@playwright/test";

const KEY = "paper-tracker.theme";
const DARK = { bg: "rgb(19, 19, 21)", side: "rgb(15, 15, 17)", scheme: "dark" };
const LIGHT = { bg: "rgb(255, 255, 255)", side: "rgb(247, 247, 246)", scheme: "light" };

async function look(page: Page) {
  return page.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    side: getComputedStyle(document.querySelector("[data-testid=sidebar]")!).backgroundColor,
    scheme: getComputedStyle(document.documentElement).colorScheme,
  }));
}

test.describe("with the OS in dark", () => {
  test.use({ colorScheme: "dark" });

  test("first visit follows the OS and the toggle matches", async ({ page }) => {
    await page.goto("/");
    expect((await look(page)).bg).toBe(DARK.bg);
    await expect(page.getByTestId("theme-toggle")).toHaveAttribute("aria-pressed", "true");
  });

  test("a saved light choice overrides the OS after reload", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("theme-toggle").click();
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe("light");
    await page.reload();
    expect(await look(page)).toEqual(LIGHT);
    await expect(page.getByTestId("theme-toggle")).toHaveAttribute("aria-pressed", "false");
  });
});

test.describe("with the OS in light", () => {
  test.use({ colorScheme: "light" });

  test("first visit follows the OS and the toggle matches", async ({ page }) => {
    await page.goto("/");
    expect(await look(page)).toEqual(LIGHT);
    await expect(page.getByTestId("theme-toggle")).toHaveAttribute("aria-pressed", "false");
  });

  test("clicking switches everything at once and back", async ({ page }) => {
    await page.goto("/");
    const toggle = page.getByTestId("theme-toggle");
    await expect(toggle).toHaveAccessibleName("Switch to dark theme");
    const textLight = await page.evaluate(() => getComputedStyle(document.body).color);
    await toggle.click();
    expect(await look(page)).toEqual(DARK);
    expect(await page.evaluate(() => getComputedStyle(document.body).color)).not.toBe(textLight);
    await expect(toggle).toHaveAccessibleName("Switch to light theme");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await toggle.click();
    expect(await look(page)).toEqual(LIGHT);
  });

  test("a saved dark choice overrides the OS after reload", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("theme-toggle").click();
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe("dark");
    await page.reload();
    expect(await look(page)).toEqual(DARK);
  });

  test("an invalid saved value falls back to the OS", async ({ page }) => {
    await page.addInitScript((k) => localStorage.setItem(k, "purple"), KEY);
    await page.goto("/");
    expect(await look(page)).toEqual(LIGHT);
  });

  test("the toggle works when localStorage throws", async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.getItem = () => {
        throw new Error("no storage");
      };
      Storage.prototype.setItem = () => {
        throw new Error("no storage");
      };
    });
    await page.goto("/");
    await page.getByTestId("theme-toggle").click();
    expect((await look(page)).bg).toBe(DARK.bg);
  });

  test("the toggle is in the header of every view and works from the keyboard", async ({ page }) => {
    await page.route("**/arxiv.org/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>pdf</p>" }));
    for (const path of ["/#/", "/#/paper/1706.03762", "/#/paper/1706.03762/read"]) {
      await page.goto(path);
      await expect(page.locator("header.main-header").getByTestId("theme-toggle")).toBeVisible();
    }
    const toggle = page.getByTestId("theme-toggle");
    await toggle.focus();
    await expect(toggle).toBeFocused();
    expect(await toggle.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
    await page.keyboard.press("Enter");
    expect((await look(page)).bg).toBe(DARK.bg);
    await page.keyboard.press("Space");
    expect((await look(page)).bg).toBe(LIGHT.bg);
  });
});
