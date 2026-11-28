import { expect, test } from "@playwright/test";

const EVIDENCE = {
  id: "e1",
  claimId: "c1",
  sourceUrl: "https://example.com/report",
  domain: "example.com",
  tier: 2,
  stance: "supports",
  directness: "direct",
  quote: "The economy grew by 2.1 percent last quarter.",
  rationale: "The report states the figure directly.",
  provider: "mock-search",
  fullText: true,
  retrievedAt: "2026-01-15T10:00:00.000Z",
};

test("submits a text claim and shows a result card", async ({ page }) => {
  await page.route("**/api/check", async (route) => {
    const frames: Array<[string, unknown]> = [
      ["step", { step: "extract_claims", status: "start" }],
      ["step", { step: "extract_claims", status: "done", ms: 120 }],
      [
        "claims",
        {
          claims: [
            {
              id: "c1",
              text: "The economy grew by 2.1 percent last quarter.",
              centrality: 3,
              checkable: true,
            },
          ],
        },
      ],
      ["step", { step: "search", status: "start" }],
      ["step", { step: "search", status: "done" }],
      [
        "claim_result",
        {
          claimId: "c1",
          score: 92,
          label: "SUPPORTED",
          confidence: "high",
          explanation: "Evidence supports the claim [e1].",
          evidence: [EVIDENCE],
        },
      ],
      [
        "done",
        {
          slug: "abcdefghijkl",
          overall: {
            score: 92,
            label: "SUPPORTED",
            confidence: "high",
            partial: false,
          },
        },
      ],
    ];

    const body = frames
      .map(
        ([event, data]) =>
          `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
      )
      .join("");

    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
      body,
    });
  });

  await page.goto("/");
  await expect(page.locator('form[data-hydrated="true"]')).toBeVisible();
  await page
    .getByLabel("Claim to check")
    .fill("The economy grew by 2.1 percent last quarter.");
  const submit = page.getByRole("button", { name: "Check claim" });
  await expect(submit).toBeEnabled();
  await submit.click();

  await expect(
    page.getByRole("region", { name: "Overall result" }),
  ).toBeVisible();
  await expect(page.getByText("Supported", { exact: true }).first()).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Overall result" }).getByText("92"),
  ).toBeVisible();
  await expect(page.getByText("example.com")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View full result and exports" }),
  ).toHaveAttribute("href", "/c/abcdefghijkl");
});
