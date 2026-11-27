import { test, expect } from "@playwright/test";

// Every test shares one server. This paper starts as to-read, so restoring it
// also restores an empty read_at.
const SPECULATIVE = "2211.17192";

test.afterEach(async ({ request }) => {
  await request.patch(`/api/papers/${SPECULATIVE}`, { data: { status: "to-read" } });
});

test("clicking a title opens the detail view with the full paper", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("paper-title").filter({ hasText: "Attention Is All You Need" }).click();

  await expect(page).toHaveURL(/#\/paper\/1706\.03762$/);
  const detail = page.getByTestId("paper-detail");
  await expect(detail.getByRole("heading", { level: 1 })).toHaveText("Attention Is All You Need");
  await expect(detail.getByTestId("detail-authors")).toHaveText("Vaswani et al.");
  await expect(detail.getByTestId("detail-summary")).toContainText("self-attention");
  for (const text of ["2017", "cs.CL", "1706.03762"]) await expect(detail).toContainText(text);
  await expect(detail.getByTestId("tag-chip")).toHaveText(["transformers", "nlp"]);
  await expect(detail.getByTestId("status-pill")).toContainText("Read");
  await expect(detail.getByTestId("arxiv-link")).toHaveAttribute("href", "https://arxiv.org/abs/1706.03762");
  await expect(page).toHaveTitle("Attention Is All You Need · Paper Tracker");
});

test("the detail view survives a reload", async ({ page }) => {
  await page.goto("/#/paper/2005.11401");
  await page.reload();
  await expect(page.getByTestId("paper-detail").getByRole("heading", { level: 1 })).toHaveText(
    "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks",
  );
});

test("the back button and Escape return to the list the paper was opened from", async ({ page }) => {
  await page.goto("/#/reading?tag=inference");
  await page.getByTestId("paper-title").first().click();
  await expect(page.getByTestId("paper-detail")).toBeVisible();
  await expect(page.getByTestId("back-link")).toHaveText("Reading · inference");

  await page.goBack();
  await expect(page).toHaveURL(/#\/reading\?tag=inference$/);
  await expect(page.getByTestId("active-filter")).toHaveText("inference");

  await page.getByTestId("paper-title").first().click();
  await expect(page.getByTestId("paper-detail")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/reading\?tag=inference$/);
  await expect(page.getByTestId("paper-title").first()).toBeFocused();
});

test("Escape on a directly opened paper goes to the list", async ({ page }) => {
  await page.goto("/#/paper/1706.03762");
  await expect(page.getByTestId("paper-detail")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("view-title")).toHaveText("All papers");
});

test("changing the status from the detail view is saved", async ({ page }) => {
  await page.goto(`/#/paper/${SPECULATIVE}`);
  const pill = page.getByTestId("paper-detail").getByTestId("status-pill");
  await pill.click();
  await page.getByRole("menuitemradio", { name: "Reading" }).click();
  await expect(pill).toContainText("Reading");
  await expect(page.getByTestId("toast")).toContainText("Marked as Reading");

  await page.reload();
  await expect(page.getByTestId("paper-detail").getByTestId("status-pill")).toContainText("Reading");
});

test("an unknown paper id shows a not-found state", async ({ page }) => {
  await page.goto("/#/paper/0000.00000");
  await expect(page.getByTestId("not-found")).toContainText("Paper not found");
  await expect(page.getByTestId("not-found")).toContainText("0000.00000");
});
