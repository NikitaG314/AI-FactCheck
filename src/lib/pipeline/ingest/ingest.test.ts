import { describe, it, expect } from "vitest";
import { PipelineError } from "@/lib/errors";
import {
  assertSupportedLanguage,
  ingestInput,
  ingestUrl,
  isSupportedLanguage,
} from "./index";

describe("language gate", () => {
  it("accepts English and Russian sentences", () => {
    expect(isSupportedLanguage("The economy grew by 2.1 percent in 2025.")).toBe(true);
    expect(
      isSupportedLanguage("WHO Director-General Tedros Adhanom spoke in Geneva."),
    ).toBe(true);
    expect(
      isSupportedLanguage("Эйфелева башня имеет высоту около 330 метров."),
    ).toBe(true);
    expect(() =>
      assertSupportedLanguage("Water boils at 100 degrees Celsius."),
    ).not.toThrow();
    expect(() =>
      assertSupportedLanguage("Вода кипит при температуре 100 градусов Цельсия."),
    ).not.toThrow();
  });

  it("rejects unsupported scripts", () => {
    expect(isSupportedLanguage("\u8fd9\u662f\u4e00\u4e2a\u4e2d\u6587\u58f0\u660e")).toBe(
      false,
    );
    expect(() =>
      assertSupportedLanguage("هذه جملة باللغة العربية للاختبار"),
    ).toThrow(PipelineError);
  });

  it("rejects non-English Latin-script sentences", () => {
    expect(
      isSupportedLanguage(
        "La economía creció por encima de las expectativas para los ciudadanos.",
      ),
    ).toBe(false);
    expect(
      isSupportedLanguage(
        "Die Wirtschaft ist im letzten Quartal nicht gewachsen und die Preise steigen.",
      ),
    ).toBe(false);
  });
});

describe("ingestUrl", () => {
  it("extracts article text, title, and published date from HTML", async () => {
    const html = `<!doctype html>
      <html>
        <head>
          <title>Sample Report</title>
          <meta property="article:published_time" content="2026-01-15T10:00:00Z" />
        </head>
        <body>
          <article>
            <h1>Sample Report</h1>
            <p>Global renewable electricity capacity grew by a record amount last year according to official figures.</p>
          </article>
        </body>
      </html>`;

    const result = await ingestUrl("https://example.com/report", {
      fetch: async () => ({
        url: "https://example.com/report",
        finalUrl: "https://example.com/report",
        status: 200,
        contentType: "text/html",
        body: html,
        isPdf: false,
      }),
    });

    expect(result.type).toBe("url");
    expect(result.sourceUrl).toBe("https://example.com/report");
    expect(result.title).toBe("Sample Report");
    expect(result.publishedAt).toBe("2026-01-15T10:00:00.000Z");
    expect(result.text).toContain("Global renewable electricity capacity");
  });

  it("propagates FETCH_BLOCKED when safeFetch rejects a blocked URL", async () => {
    await expect(
      ingestUrl("http://127.0.0.1/admin", {
        fetch: async () => {
          throw new PipelineError({
            step: "fetch",
            code: "FETCH_BLOCKED",
            message: "Private IP blocked",
            retryable: false,
          });
        },
      }),
    ).rejects.toMatchObject({ code: "FETCH_BLOCKED" });
  });

  it("rejects non-English URL content with LANGUAGE_UNSUPPORTED", async () => {
    const html =
      "<html><body><article><p>La economía creció por encima de las expectativas para los ciudadanos y las empresas.</p></article></body></html>";
    await expect(
      ingestInput(
        { url: "https://example.com/es" },
        {
          fetch: async () => ({
            url: "https://example.com/es",
            finalUrl: "https://example.com/es",
            status: 200,
            contentType: "text/html",
            body: html,
            isPdf: false,
          }),
        },
      ),
    ).rejects.toMatchObject({ code: "LANGUAGE_UNSUPPORTED" });
  });
});
