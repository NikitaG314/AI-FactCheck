import { describe, expect, it } from "vitest";
import { MAX_EXTRACTED_CHARS, extractMainContent } from "./extract";

const ARTICLE_HTML = `<!doctype html>
<html>
  <head>
    <title>Page title</title>
    <meta property="og:site_name" content="Example News" />
    <meta property="article:published_time" content="2026-02-03T10:00:00Z" />
  </head>
  <body>
    <nav>Navigation menu</nav>
    <article>
      <h1>Headline about the economy</h1>
      <p>
        The economy grew by 2.1 percent in the last quarter, according to
        official data released on Tuesday.
      </p>
      <p>
        Analysts said the result was stronger than expected, but warned that
        inflation remains a risk.
      </p>
    </article>
    <footer>Footer text</footer>
    <script>window.secret = "do not include";</script>
  </body>
</html>`;

describe("extractMainContent", () => {
  it("extracts the article text and metadata", () => {
    const page = extractMainContent(ARTICLE_HTML, "https://example.com/story");

    expect(page.title).toContain("economy");
    expect(page.text).toContain("The economy grew by 2.1 percent");
    expect(page.text).toContain("inflation remains a risk");
    expect(page.text).not.toContain("Navigation menu");
    expect(page.text).not.toContain("do not include");
    expect(page.siteName).toBe("Example News");
    expect(page.publishedAt).toBe("2026-02-03T10:00:00.000Z");
  });

  it("falls back to body text when Readability finds no article", () => {
    const page = extractMainContent(
      "<html><body><p>Short note about a claim.</p></body></html>",
    );

    expect(page.text).toContain("Short note about a claim");
  });

  it("caps extracted text at 20,000 characters", () => {
    const longParagraph = "word ".repeat(8_000);
    const page = extractMainContent(
      `<html><body><article><p>${longParagraph}</p></article></body></html>`,
    );

    expect(page.text.length).toBeLessThanOrEqual(MAX_EXTRACTED_CHARS);
  });

  it("reads dates from JSON-LD when meta tags are absent", () => {
    const page = extractMainContent(`<html><head>
      <script type="application/ld+json">
        {"@type":"NewsArticle","datePublished":"2025-06-01T08:30:00Z"}
      </script>
    </head><body><article><p>Body text for the article.</p></article></body></html>`);

    expect(page.publishedAt).toBe("2025-06-01T08:30:00.000Z");
  });
});
