import { test, expect, type Page } from "@playwright/test";

const input = (page: Page) => page.getByTestId("search-input");
const count = async (page: Page) => Number((await page.getByTestId("paper-count").innerText()).split(" ")[0]);

test("list routes show the search box, detail and reader do not", async ({ page }) => {
  for (const path of ["/", "/#/to-read", "/#/reading", "/#/read", "/#/?tag=agents", "/#/read?tag=agents"]) {
    await page.goto(path);
    await expect(page.getByRole("textbox", { name: "Search papers" })).toBeVisible();
  }
  await page.goto("/#/paper/1706.03762");
  await expect(page.locator("#paper-heading")).toBeVisible();
  await expect(input(page)).toHaveCount(0);
  await page.route(/arxiv\.org/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>pdf</p>" }));
  await page.goto("/#/paper/1706.03762/read");
  await expect(page.getByTestId("reader")).toBeVisible();
  await expect(input(page)).toHaveCount(0);
});

test("filters on every keystroke by title or authors, ignoring case", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("paper-count")).toHaveText("40 papers");
  await input(page).fill("TOUVRON");
  await expect(page.getByTestId("paper-count")).toHaveText("2 papers");
  expect((await page.getByTestId("paper-title").allTextContents()).sort()).toEqual(
    ["LLaMA: Open and Efficient Foundation Language Models", "Llama 2: Open Foundation and Fine-Tuned Chat Models"].sort(),
  );
  await input(page).fill("llama");
  await expect(page.getByTestId("paper-count")).toHaveText("2 papers");
  await expect(page.getByTestId("paper-title").filter({ hasText: "Llama 2: Open Foundation and Fine-Tuned Chat Models" })).toHaveCount(1);
  await expect(page.getByTestId("paper-title").filter({ hasText: "LLaMA: Open and Efficient Foundation Language Models" })).toHaveCount(1);
  await input(page).fill("  attention ");
  await expect(page.getByTestId("paper-count")).toHaveText("5 papers");
  for (const title of await page.getByTestId("paper-title").allTextContents()) expect(title.toLowerCase()).toContain("attention");
  await input(page).fill("   ");
  await expect(page.getByTestId("paper-count")).toHaveText("40 papers");
});

test("typing keeps focus and the full string", async ({ page }) => {
  await page.goto("/");
  await input(page).click();
  await input(page).pressSequentially("transformer", { delay: 20 });
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue("transformer");
});

test("search combines with view, tag and sort; sidebar counts stay", async ({ page }) => {
  await page.goto("/#/to-read?tag=agents");
  await expect(page.getByTestId("paper-count")).toHaveText("4 papers");
  const before = await page.getByTestId("sidebar").innerText();
  await input(page).fill("yao");
  await expect(page.getByTestId("paper-count")).toHaveText("1 paper");
  await expect(page.getByTestId("paper")).toHaveCount(1);
  await expect(page.getByTestId("paper-title")).toHaveText("Tree of Thoughts: Deliberate Problem Solving with Large Language Models");
  await expect(page.getByTestId("paper-title").filter({ hasText: "ReAct" })).toHaveCount(0);
  expect(await page.getByTestId("sidebar").innerText()).toBe(before);

  await page.goto("/");
  await input(page).fill("attention");
  await expect(page.getByTestId("paper-count")).toHaveText("5 papers");
  await page.getByTestId("sort-menu").click();
  await page.getByRole("menuitemradio", { name: "Title A to Z" }).click();
  const titles = await page.getByTestId("paper-title").allTextContents();
  expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
  await page.getByTestId("sort-menu").click();
  await page.getByRole("menuitemradio", { name: "Recently added" }).click();
});

test("no matches shows empty state; Clear search and Escape restore the list", async ({ page }) => {
  await page.goto("/");
  await input(page).fill("zzzzqq");
  await expect(page.getByTestId("empty-state")).toContainText('No papers match "zzzzqq"');
  await page.getByTestId("clear-search").click();
  await expect(input(page)).toHaveValue("");
  await expect(input(page)).toBeFocused();
  await expect(page.getByTestId("paper-count")).toHaveText("40 papers");

  await input(page).fill("zzzzqq");
  await expect(page.getByTestId("empty-state")).toBeVisible();
  await input(page).press("Escape");
  await expect(input(page)).toHaveValue("");
  await expect(input(page)).toBeFocused();
  await expect(page).toHaveURL(/#\/$|:\d+\/$/);
  await expect(page.getByTestId("paper-count")).toHaveText("40 papers");
});

test("query lives in client state: survives detail and view switches, not reload", async ({ page }) => {
  await page.goto("/");
  await input(page).fill("attention");
  await page.getByTestId("paper-title").first().click();
  await expect(page.locator("#paper-heading")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(input(page)).toHaveValue("attention");
  await page.getByTestId("paper-title").first().click();
  await page.goBack();
  await expect(input(page)).toHaveValue("attention");
  await page.locator('[data-testid=sidebar] a[href="#/read"]').click();
  await expect(input(page)).toHaveValue("attention");
  expect(page.url()).not.toContain("attention");
  await page.reload();
  await expect(input(page)).toHaveValue("");
});

test("the search input is reachable with Tab", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("paper-count")).toBeVisible();
  for (let i = 0; i < 80 && !(await input(page).evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(input(page)).toBeFocused();  await expect(input(page)).toHaveCSS("outline-style", "solid");
  await expect(input(page)).not.toHaveCSS("outline-width", "0px");
});
