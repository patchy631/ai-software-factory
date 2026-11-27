import { test, expect } from "@playwright/test";

test("shows a loading skeleton until papers arrive", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/papers", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/");
  await expect(page.getByTestId("loading")).toBeVisible();
  await expect(page.getByTestId("paper")).toHaveCount(0);
  release();
  await expect(page.getByTestId("loading")).toBeHidden();
  await expect(page.getByTestId("paper")).toHaveCount(40);
});

test("shows an error state when the API fails, and Try again recovers", async ({ page }) => {
  await page.route("**/api/papers", (route) => route.fulfill({ status: 500, body: "{}" }));
  await page.goto("/");
  const error = page.getByTestId("error-state");
  await expect(error).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Couldn't load your papers");

  await page.unroute("**/api/papers");
  await page.getByTestId("retry").click();
  await expect(error).toBeHidden();
  await expect(page.getByTestId("paper")).toHaveCount(40);
});

test("shows an empty state when a view has no papers", async ({ page }) => {
  await page.goto("/#/reading?tag=agents");
  const empty = page.getByTestId("empty-state");
  await expect(empty).toContainText("No reading papers tagged agents");
  await expect(page.getByTestId("paper-count")).toHaveText("0 papers");
  await empty.getByRole("link", { name: "Clear filter" }).click();
  await expect(page).toHaveURL(/#\/reading$/);
  await expect(page.getByTestId("paper")).toHaveCount(4);
});

test.describe("on a narrow screen", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the sidebar collapses behind a menu button", async ({ page }) => {
    await page.goto("/");
    const sidebar = page.getByTestId("sidebar");
    const toggle = page.getByTestId("sidebar-toggle");
    await expect(page.getByTestId("paper").first()).toBeVisible();
    await expect(sidebar).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");

    await toggle.click();
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByRole("link", { name: /All papers/ })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(sidebar).toBeHidden();
    await expect(page.getByTestId("sidebar-toggle")).toBeFocused();
  });

  test("choosing a view or tapping outside closes the drawer", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("sidebar-toggle").click();
    await page.getByTestId("view-link").filter({ hasText: "Read" }).last().click();
    await expect(page).toHaveURL(/#\/read$/);
    await expect(page.getByTestId("sidebar")).toBeHidden();

    await page.getByTestId("sidebar-toggle").click();
    await page.getByTestId("scrim").click({ position: { x: 370, y: 400 } });
    await expect(page.getByTestId("sidebar")).toBeHidden();
  });
});

test("the menu button is hidden on a wide screen", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("sidebar")).toBeVisible();
  await expect(page.getByTestId("sidebar-toggle")).toBeHidden();
});
