import { test, expect } from "@playwright/test";

// The reader embeds arXiv's PDF. Answer every arXiv request locally so tests stay offline.
const MINIMAL_PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";

let arxivRequests: string[];

test.beforeEach(async ({ page }) => {
  arxivRequests = [];
  await page.route("https://arxiv.org/**", (route) => {
    arxivRequests.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "application/pdf", body: MINIMAL_PDF });
  });
});

test("Read it here opens the arXiv PDF inside the app", async ({ page }) => {
  await page.goto("/#/paper/1706.03762");
  const detail = page.getByTestId("paper-detail");
  await expect(detail.getByTestId("arxiv-link")).toHaveAttribute("href", "https://arxiv.org/abs/1706.03762");
  await detail.getByRole("link", { name: "Read it here" }).click();

  await expect(page).toHaveURL(/#\/paper\/1706\.03762\/read$/);
  const frame = page.getByTestId("reader-frame");
  await expect(frame).toHaveAttribute("src", /^https:\/\/arxiv\.org\/pdf\/1706\.03762(#|$)/);
  await expect(frame).toHaveAttribute("title", "PDF of Attention Is All You Need");
  await expect.poll(() => arxivRequests).toContain("https://arxiv.org/pdf/1706.03762");
  await expect(page).toHaveTitle("Attention Is All You Need (PDF) · Paper Tracker");
});

test("the reader keeps the arXiv link and the status control", async ({ page }) => {
  await page.goto("/#/paper/1706.03762/read");
  await expect(page.getByTestId("reader-frame")).toBeVisible();
  await expect(page.getByTestId("arxiv-link")).toHaveAttribute("href", "https://arxiv.org/abs/1706.03762");
  await expect(page.getByTestId("arxiv-link")).toHaveAttribute("target", "_blank");
  await expect(page.getByTestId("status-pill")).toContainText("Read");
});

test("the reader survives a reload, and the back button and Escape return to the paper", async ({ page }) => {
  await page.goto("/#/paper/2210.03629");
  await page.getByTestId("read-here").click();
  await expect(page.getByTestId("reader-frame")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("reader-frame")).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/#\/paper\/2210\.03629$/);
  await expect(page.getByTestId("paper-detail")).toBeVisible();

  await page.getByTestId("read-here").click();
  await expect(page.getByTestId("reader-frame")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/paper\/2210\.03629$/);
  await expect(page.getByTestId("read-here")).toBeFocused();
});

test("the header back link returns to the paper details", async ({ page }) => {
  await page.goto("/#/paper/2210.03629/read");
  await expect(page.getByTestId("back-link")).toHaveText("ReAct: Synergizing Reasoning and Acting in Language Models");
  await page.getByRole("link", { name: "Back to paper details" }).click();
  await expect(page.getByTestId("paper-detail")).toBeVisible();
});

test("an unknown paper shows not found instead of a reader", async ({ page }) => {
  await page.goto("/#/paper/0000.00000/read");
  await expect(page.getByTestId("not-found")).toBeVisible();
  await expect(page.getByTestId("reader-frame")).toHaveCount(0);
  expect(arxivRequests).toEqual([]);
});
