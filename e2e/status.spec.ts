import { test, expect, type Page } from "@playwright/test";

// Every test shares one server, so put back any status a test changes.
const CHINCHILLA = "2203.15556";

test.afterEach(async ({ request }) => {
  await request.patch(`/api/papers/${CHINCHILLA}`, { data: { status: "to-read" } });
});

const row = (page: Page) => page.locator(`[data-testid=paper][data-id="${CHINCHILLA}"]`);

test("the sidebar footer shows reading progress", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("read-total")).toHaveText("10 of 40 read");
  await expect(page.getByTestId("read-this-week")).toHaveText("4 read in the last 7 days");
});

test("changing a status from the pill updates the row, counts and progress, and is saved", async ({ page }) => {
  await page.goto("/");
  const pill = row(page).getByTestId("status-pill");
  await expect(pill).toContainText("To read");

  await pill.click();
  await page.getByRole("menuitemradio", { name: "Read", exact: true }).click();

  await expect(pill).toContainText("Read");
  await expect(page.getByTestId("toast")).toContainText("Marked as Read");
  await expect(page.getByTestId("view-count")).toHaveText(["40", "25", "4", "11"]);
  await expect(page.getByTestId("read-total")).toHaveText("11 of 40 read");
  await expect(page.getByTestId("read-this-week")).toHaveText("5 read in the last 7 days");

  await page.reload();
  await expect(row(page).getByTestId("status-pill")).toContainText("Read");
});

test("a failed save puts the old status back and says so", async ({ page }) => {
  await page.route("**/api/papers/*", (route) =>
    route.request().method() === "PATCH" ? route.fulfill({ status: 500, body: "{}" }) : route.continue(),
  );
  await page.goto("/");
  const pill = row(page).getByTestId("status-pill");
  await pill.click();
  await page.getByRole("menuitemradio", { name: "Reading" }).click();

  await expect(page.getByTestId("toast").filter({ hasText: "Couldn't save" })).toBeVisible();
  await expect(pill).toContainText("To read");
  await expect(page.getByTestId("view-count")).toHaveText(["40", "26", "4", "10"]);
});

test("the status menu works from the keyboard and keeps focus on the pill", async ({ page }) => {
  await page.goto("/");
  const pill = row(page).getByTestId("status-pill");
  await pill.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: "To read" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  await expect(pill).toContainText("Reading");
  await expect(row(page).getByTestId("status-pill")).toBeFocused();
  await expect(pill).toHaveAccessibleName("Status for Training Compute-Optimal Large Language Models: Reading");
});
