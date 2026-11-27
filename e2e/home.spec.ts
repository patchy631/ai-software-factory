import { test, expect } from "@playwright/test";

test("shows the seeded reading list", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Paper Tracker" })).toBeVisible();
  await expect(page.getByTestId("paper").first()).toBeVisible();
  await expect(page.getByText("Attention Is All You Need")).toBeVisible();
});

test("changing a status updates the counter", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("counts")).toContainText("0 read");
  await page.getByLabel("Status for Attention Is All You Need").selectOption("read");
  await expect(page.getByTestId("counts")).toContainText("1 read");
});
