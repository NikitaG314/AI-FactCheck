import { expect, test } from "@playwright/test";

const REPLAY_LIVE = process.env["REPLAY_LIVE"] === "1";

test.describe("live replay mode in browser", () => {
  test.skip(!REPLAY_LIVE, "Set REPLAY_LIVE=1 to run against live replay app on :3000");

  test("runs curated claim end-to-end, opens permalink, exports, and deletes", async ({
    page,
  }) => {
    const health = await page.request.get("http://localhost:3000/api/health");
    expect(health.status()).toBe(200);
    expect(await health.json()).toEqual({ status: "ok", db: "ok" });

    await page.goto("http://localhost:3000");
    await expect(page.locator('form[data-hydrated="true"]')).toBeVisible();
    await expect(page.getByRole("heading", { name: "Replay mode" })).toBeVisible();

    await page.getByRole("button", { name: "Check claim" }).click();

    const overall = page.getByRole("region", { name: "Overall result" });
    await expect(overall).toBeVisible({ timeout: 15_000 });
    await expect(overall.getByText("Supported", { exact: true })).toBeVisible();
    await expect(overall.getByText("100", { exact: true })).toBeVisible();

    const permalink = page.getByRole("link", { name: "View full result and exports" });
    const href = await permalink.getAttribute("href");
    expect(href).toMatch(/^\/c\/.{12,}$/);

    await permalink.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const jsonRes = await page.request.get(`http://localhost:3000/api${href}/export?format=json`);
    expect(jsonRes.status()).toBe(200);

    const htmlRes = await page.request.get(`http://localhost:3000/api${href}/export?format=html`);
    expect(htmlRes.status()).toBe(200);

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL("http://localhost:3000/");
  });
});
