# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: smoke.spec.ts >> submits a text claim and shows a result card
- Location: e2e\smoke.spec.ts:18:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('92')
Expected: visible
Error: strict mode violation: getByText('92') resolved to 2 elements:
    1) <span class="text-4xl font-bold tracking-tight text-slate-900">92</span> aka getByRole('region', { name: 'Overall result' }).getByText('92')
    2) <span class="text-4xl font-bold tracking-tight text-slate-900">92</span> aka getByRole('article').getByText('92')

Call log:
  - Expect "toBeVisible" getByText('92') with timeout 5000ms
  - waiting for getByText('92')

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - generic [ref=e2]:
    - banner [ref=e3]:
      - generic [ref=e4]:
        - link "factcheck-ai" [ref=e5] [cursor=pointer]:
          - /url: /
        - navigation "Main" [ref=e6]:
          - link "Check a claim" [ref=e7] [cursor=pointer]:
            - /url: /
          - link "How it works" [ref=e8] [cursor=pointer]:
            - /url: /how-it-works
    - main [ref=e10]:
      - generic [ref=e11]:
        - heading "Check a claim against cited evidence" [level=1] [ref=e12]
        - paragraph [ref=e13]: Submit a factual claim. The system extracts atomic claims, retrieves sources, classifies the evidence, and computes a score in code. Every result is limited to the sources shown on the result page.
        - paragraph [ref=e14]:
          - text: Automated analysis, not a substitute for professional fact-checking.
          - link "How we score claims" [ref=e15] [cursor=pointer]:
            - /url: /how-it-works
      - generic [ref=e16]:
        - generic [ref=e17]:
          - generic [ref=e18]:
            - generic [ref=e19]: Claim to check
            - textbox "Claim to check" [ref=e20]:
              - /placeholder: "Paste a claim, for example: The economy grew by 2.1 percent last quarter."
              - text: The economy grew by 2.1 percent last quarter.
            - paragraph [ref=e21]: 45 / 2000 characters. Minimum 10.
          - generic [ref=e22]:
            - button "Check claim" [ref=e23]
            - button "Check another claim" [ref=e27]
        - generic [ref=e31]:
          - heading "Progress" [level=2] [ref=e32]
          - list [ref=e33]:
            - listitem [ref=e34]:
              - generic [ref=e38]: Extract atomic claims
              - generic [ref=e39]: 120 ms
            - listitem [ref=e40]:
              - generic [ref=e44]: Search and read sources
        - generic [ref=e45]:
          - heading "Extracted claims" [level=2] [ref=e46]
          - list [ref=e47]:
            - listitem [ref=e48]: The economy grew by 2.1 percent last quarter.
        - generic [ref=e50]:
          - region "Overall result" [ref=e51]:
            - paragraph [ref=e52]: Overall result
            - generic [ref=e54]:
              - generic [ref=e55]: "92"
              - generic [ref=e56]: out of 100
              - generic [ref=e57]: Supported
            - paragraph [ref=e58]: High confidence.
            - link "View full result and exports" [ref=e59] [cursor=pointer]:
              - /url: /c/abcdefghijkl
          - article [ref=e60]:
            - generic [ref=e61]:
              - generic [ref=e62]:
                - paragraph [ref=e63]: Claim 1
                - heading "The economy grew by 2.1 percent last quarter." [level=3] [ref=e64]
              - generic [ref=e65]:
                - generic [ref=e66]:
                  - generic [ref=e67]: "92"
                  - generic [ref=e68]: out of 100
                  - generic [ref=e69]: Supported
                - paragraph [ref=e70]: High confidence
            - paragraph [ref=e71]: Evidence supports the claim [e1].
            - heading "Evidence" [level=4] [ref=e72]
            - list [ref=e73]:
              - listitem [ref=e74]:
                - generic [ref=e75]:
                  - generic [ref=e76]: example.com
                  - generic [ref=e77]: Tier 2
                  - generic [ref=e78]: supports
                  - generic [ref=e79]: direct
                - blockquote [ref=e80]: The economy grew by 2.1 percent last quarter.
                - paragraph [ref=e81]: The report states the figure directly.
                - generic [ref=e82]:
                  - link "Open source" [ref=e83] [cursor=pointer]:
                    - /url: https://example.com/report
                  - generic [ref=e88]: Retrieved 2026-01-15
                  - generic [ref=e89]: Full text
    - contentinfo [ref=e90]:
      - paragraph [ref=e92]: Automated analysis, not a substitute for professional fact-checking. Results are limited to the retrieved sources shown with each check.
  - button "Open Next.js Dev Tools" [ref=e98] [cursor=pointer]
  - alert [ref=e102]
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | 
  3  | const EVIDENCE = {
  4  |   id: "e1",
  5  |   claimId: "c1",
  6  |   sourceUrl: "https://example.com/report",
  7  |   domain: "example.com",
  8  |   tier: 2,
  9  |   stance: "supports",
  10 |   directness: "direct",
  11 |   quote: "The economy grew by 2.1 percent last quarter.",
  12 |   rationale: "The report states the figure directly.",
  13 |   provider: "mock-search",
  14 |   fullText: true,
  15 |   retrievedAt: "2026-01-15T10:00:00.000Z",
  16 | };
  17 | 
  18 | test("submits a text claim and shows a result card", async ({ page }) => {
  19 |   await page.route("**/api/check", async (route) => {
  20 |     const frames: Array<[string, unknown]> = [
  21 |       ["step", { step: "extract_claims", status: "start" }],
  22 |       ["step", { step: "extract_claims", status: "done", ms: 120 }],
  23 |       [
  24 |         "claims",
  25 |         {
  26 |           claims: [
  27 |             {
  28 |               id: "c1",
  29 |               text: "The economy grew by 2.1 percent last quarter.",
  30 |               centrality: 3,
  31 |               checkable: true,
  32 |             },
  33 |           ],
  34 |         },
  35 |       ],
  36 |       ["step", { step: "search", status: "start" }],
  37 |       ["step", { step: "search", status: "done" }],
  38 |       [
  39 |         "claim_result",
  40 |         {
  41 |           claimId: "c1",
  42 |           score: 92,
  43 |           label: "SUPPORTED",
  44 |           confidence: "high",
  45 |           explanation: "Evidence supports the claim [e1].",
  46 |           evidence: [EVIDENCE],
  47 |         },
  48 |       ],
  49 |       [
  50 |         "done",
  51 |         {
  52 |           slug: "abcdefghijkl",
  53 |           overall: {
  54 |             score: 92,
  55 |             label: "SUPPORTED",
  56 |             confidence: "high",
  57 |             partial: false,
  58 |           },
  59 |         },
  60 |       ],
  61 |     ];
  62 | 
  63 |     const body = frames
  64 |       .map(
  65 |         ([event, data]) =>
  66 |           `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
  67 |       )
  68 |       .join("");
  69 | 
  70 |     await route.fulfill({
  71 |       status: 200,
  72 |       headers: { "Content-Type": "text/event-stream" },
  73 |       body,
  74 |     });
  75 |   });
  76 | 
  77 |   await page.goto("/");
  78 |   await expect(page.locator('form[data-hydrated="true"]')).toBeVisible();
  79 |   await page
  80 |     .getByLabel("Claim to check")
  81 |     .fill("The economy grew by 2.1 percent last quarter.");
  82 |   const submit = page.getByRole("button", { name: "Check claim" });
  83 |   await expect(submit).toBeEnabled();
  84 |   await submit.click();
  85 | 
  86 |   await expect(
  87 |     page.getByRole("region", { name: "Overall result" }),
  88 |   ).toBeVisible();
  89 |   await expect(page.getByText("Supported", { exact: true }).first()).toBeVisible();
> 90 |   await expect(page.getByText("92")).toBeVisible();
     |                                      ^ Error: expect(locator).toBeVisible() failed
  91 |   await expect(page.getByText("example.com")).toBeVisible();
  92 |   await expect(
  93 |     page.getByRole("link", { name: "View full result and exports" }),
  94 |   ).toHaveAttribute("href", "/c/abcdefghijkl");
  95 | });
  96 | 
```