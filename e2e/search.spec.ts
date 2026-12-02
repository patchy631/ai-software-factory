import { test, expect, type Page } from "@playwright/test";

const ids = async (page: Page) => page.getByTestId("paper").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));
const type = async (page: Page, text: string) => {
  const box = page.getByTestId("search");
  await box.fill("");
  await box.pressSequentially(text);
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(text);
};

test("search box shows on list routes only and keeps focus while typing", async ({ page }) => {
  for (const route of ["/", "/#/to-read", "/#/reading", "/#/read", "/#/?tag=systems", "/#/read?tag=systems"]) {
    await page.goto(route);
    await expect(page.getByTestId("search")).toBeVisible();
    await expect(page.getByTestId("search")).toHaveAccessibleName(/Search/);
  }
  await page.goto("/");
  await type(page, "FlashAttention");
  await page.goto("/#/paper/1706.03762");
  await expect(page.getByTestId("search")).toHaveCount(0);
  await page.goto("/#/paper/1706.03762/read");
  await expect(page.getByTestId("search")).toHaveCount(0);
});

test("matches title or authors, ignoring case", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("paper")).toHaveCount(40);
  await type(page, "FLASHATTENTION");
  await expect(page.getByTestId("paper")).toHaveCount(2);
  expect((await ids(page)).sort()).toEqual(["2205.14135", "2307.08691"]);
  await expect(page.getByTestId("paper-count")).toHaveText("2 papers");
  await type(page, "dao");
  await expect(page.getByTestId("paper")).toHaveCount(3);
  expect((await ids(page)).sort()).toEqual(["2205.14135", "2307.08691", "2312.00752"]);
  await type(page, "   ");
  await expect(page.getByTestId("paper")).toHaveCount(40);
  await type(page, "dao");
  await page.getByTestId("search").fill("");
  await expect(page.getByTestId("paper")).toHaveCount(40);
});

test("combines with view and tag, and leaves sidebar counts alone", async ({ page }) => {
  await page.goto("/");
  await type(page, "dao");
  await page.evaluate(() => (location.hash = "#/read"));
  await expect(page.getByTestId("paper")).toHaveCount(2);
  await page.evaluate(() => (location.hash = "#/reading"));
  await expect(page.getByTestId("paper")).toHaveCount(1);
  await page.evaluate(() => (location.hash = "#/?tag=systems"));
  await expect(page.getByTestId("paper")).toHaveCount(2);
  await expect(page.getByTestId("view-count")).toHaveText(["40", "26", "4", "10"]);
});

test("the query survives navigation but not a reload, and is not in the URL", async ({ page }) => {
  await page.goto("/");
  await type(page, "dao");
  expect(page.url()).not.toContain("dao");
  await page.getByRole("link", { name: /Reading/ }).first().click();
  await expect(page.getByTestId("search")).toHaveValue("dao");
  await expect(page.getByTestId("paper")).toHaveCount(1);
  await page.getByTestId("paper-title").first().click();
  await expect(page.getByTestId("paper-detail")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/reading$/);
  await expect(page.getByTestId("search")).toHaveValue("dao");
  await expect(page.getByTestId("paper")).toHaveCount(1);
  await page.getByTestId("paper-title").first().click();
  await expect(page.getByTestId("paper-detail")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("search")).toHaveValue("dao");
  await page.reload();
  await expect(page.getByTestId("search")).toHaveValue("");
});

test("no matches shows a search empty state", async ({ page }) => {
  await page.goto("/");
  await type(page, "zzzz");
  await expect(page.getByTestId("paper-count")).toHaveText("0 papers");
  await expect(page.getByTestId("empty-state")).toContainText("zzzz");
  await expect(page.getByTestId("empty-state")).not.toContainText("No papers yet");
  await expect(page.getByTestId("empty-state")).not.toContainText("Your library is empty.");
});
