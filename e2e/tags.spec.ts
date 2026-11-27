import { test, expect } from "@playwright/test";

test("clicking a tag chip filters the list and shows a removable filter", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-testid=paper][data-id="2210.03629"]').getByTestId("tag-chip").filter({ hasText: "agents" }).click();

  await expect(page).toHaveURL(/#\/\?tag=agents$/);
  await expect(page.getByTestId("active-filter")).toHaveText("agents");
  await expect(page.getByTestId("paper-count")).toHaveText("5 papers");
  for (const row of await page.getByTestId("paper").all()) {
    await expect(row.getByTestId("tag-chip").filter({ hasText: /^agents$/ })).toHaveCount(1);
  }

  await page.getByRole("link", { name: "Remove filter: agents" }).click();
  await expect(page.getByTestId("active-filter")).toBeHidden();
  await expect(page.getByTestId("paper-count")).toHaveText("40 papers");
});

test("a sidebar tag combines with the current view and toggles off", async ({ page }) => {
  await page.goto("/#/read");
  const agents = page.locator('[data-testid=tag-link][data-tag="agents"]');
  await agents.click();

  await expect(page).toHaveURL(/#\/read\?tag=agents$/);
  await expect(agents).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("view-title")).toHaveText("Read");
  await expect(page.getByTestId("paper-count")).toHaveText("1 paper");
  await expect(page.getByTestId("paper-title")).toHaveText(["ReAct: Synergizing Reasoning and Acting in Language Models"]);

  await agents.click();
  await expect(page).toHaveURL(/#\/read$/);
  await expect(page.getByTestId("paper-count")).toHaveText("10 papers");
});

test("the tag filter survives a reload and the back button", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-testid=tag-link][data-tag="retrieval"]').click();
  await expect(page.getByTestId("paper-count")).toHaveText("4 papers");
  await page.reload();
  await expect(page.getByTestId("active-filter")).toHaveText("retrieval");
  await page.goBack();
  await expect(page.getByTestId("paper-count")).toHaveText("40 papers");
});
