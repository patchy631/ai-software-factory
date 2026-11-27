import { test, expect } from "@playwright/test";

test("shows the library with live counts per view", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("view-title")).toHaveText("All papers");
  await expect(page.getByTestId("paper-count")).toHaveText("40 papers");
  await expect(page.getByTestId("paper")).toHaveCount(40);

  const counts = page.getByTestId("view-count");
  await expect(counts).toHaveText(["40", "26", "4", "10"]);
});

test("each row shows authors, year, category, arXiv id, tags and status", async ({ page }) => {
  await page.goto("/");
  const row = page.locator('[data-testid=paper][data-id="1706.03762"]');
  await expect(row.getByTestId("paper-title")).toHaveText("Attention Is All You Need");
  for (const text of ["Vaswani et al.", "2017", "cs.CL", "1706.03762"]) await expect(row).toContainText(text);
  await expect(row.getByTestId("tag-chip")).toHaveText(["transformers", "nlp"]);
  await expect(row.getByTestId("status-pill")).toContainText("Read");
});

test("library views show only papers with that status", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("view-link").filter({ hasText: "Reading" }).click();
  await expect(page).toHaveURL(/#\/reading$/);
  await expect(page.getByTestId("view-title")).toHaveText("Reading");
  await expect(page.getByTestId("paper")).toHaveCount(4);
  for (const pill of await page.getByTestId("status-pill").all()) await expect(pill).toContainText("Reading");
  await expect(page.getByTestId("view-link").filter({ hasText: "Reading" })).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveTitle("Reading · Paper Tracker");
});

test("sorts by recently added, newest and title, and remembers the choice", async ({ page }) => {
  await page.goto("/");
  const firstTitle = page.getByTestId("paper-title").first();
  await expect(firstTitle).toHaveText("Visual Instruction Tuning");

  await page.getByTestId("sort-menu").click();
  await page.getByRole("menuitemradio", { name: "Newest" }).click();
  await expect(firstTitle).toContainText("DeepSeek-R1");

  await page.getByTestId("sort-menu").click();
  await page.getByRole("menuitemradio", { name: "Title A to Z" }).click();
  await expect(firstTitle).toHaveText("An Image is Worth 16x16 Words: Transformers for Image Recognition at Scale");

  await page.reload();
  await expect(page.getByTestId("sort-menu")).toContainText("Title A to Z");
  await expect(firstTitle).toHaveText("An Image is Worth 16x16 Words: Transformers for Image Recognition at Scale");
});

test("the sort menu works from the keyboard", async ({ page }) => {
  await page.goto("/");
  const sort = page.getByTestId("sort-menu");
  await sort.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "Recently added" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: "Newest" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(sort).toBeFocused();
});

test("a tag gets the same color in the sidebar and on every chip", async ({ page }) => {
  await page.goto("/");
  const colorOf = async (cls: string | null) => cls?.match(/tag-c\d+/)?.[0];
  const sidebar = await colorOf(await page.locator('[data-testid=tag-link][data-tag="agents"]').getAttribute("class"));
  expect(sidebar).toBeTruthy();
  for (const chip of await page.getByTestId("tag-chip").filter({ hasText: /^agents$/ }).all()) {
    expect(await colorOf(await chip.getAttribute("class"))).toBe(sidebar);
  }
});
