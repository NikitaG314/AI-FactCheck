import { expect, test } from "@playwright/test";

test("switches between Text and Article URL tabs and shows footer disclaimer", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('form[data-hydrated="true"]')).toBeVisible();

  // Text tab is active by default
  const textTab = page.getByRole("tab", { name: "Text" });
  const urlTab = page.getByRole("tab", { name: "Article URL" });
  await expect(textTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Claim to check")).toBeVisible();

  // Switch to Article URL tab
  await urlTab.click();
  await expect(urlTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Article URL")).toBeVisible();

  // Footer disclaimer is present
  await expect(
    page
      .locator("footer")
      .getByText("Automated analysis, not a substitute for professional fact-checking."),
  ).toBeVisible();
});

test("navigates to /how-it-works and renders methodology", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "How it works" }).click();
  await expect(page).toHaveURL(/\/how-it-works$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page
      .locator("footer")
      .getByText("Automated analysis, not a substitute for professional fact-checking."),
  ).toBeVisible();
});

test("switches interface language between EN and RU", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Check a claim against cited evidence",
  );

  await page.getByRole("button", { name: "ru", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Проверка утверждений по цитируемым источникам",
  );
  await expect(page.getByRole("button", { name: "Проверить" })).toBeVisible();

  await page.getByRole("button", { name: "en", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Check a claim against cited evidence",
  );
});
