import { describe, expect, it } from "vitest";
import { parseCheckRequest } from "./check-request";

describe("parseCheckRequest", () => {
  it("accepts and trims valid text", () => {
    const result = parseCheckRequest({ text: "  The economy grew last quarter.  " });
    expect(result).toEqual({
      ok: true,
      data: { text: "The economy grew last quarter." },
    });
  });

  it("rejects missing or non-string text", () => {
    expect(parseCheckRequest({})).toMatchObject({ ok: false });
    expect(parseCheckRequest({ text: 42 })).toMatchObject({ ok: false });
    expect(parseCheckRequest(null)).toMatchObject({ ok: false });
  });

  it("rejects text shorter than 10 characters", () => {
    const result = parseCheckRequest({ text: "short" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain("at least 10");
    }
  });

  it("rejects text longer than 2000 characters", () => {
    const result = parseCheckRequest({ text: "a".repeat(2001) });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain("at most 2000");
    }
  });

  it("accepts valid http/https URLs and rejects invalid schemes", () => {
    expect(parseCheckRequest({ url: " https://example.com/news " })).toEqual({
      ok: true,
      data: { url: "https://example.com/news" },
    });
    expect(parseCheckRequest({ url: "ftp://example.com/file" })).toMatchObject({
      ok: false,
    });
    expect(parseCheckRequest({ url: "not-a-url" })).toMatchObject({ ok: false });
  });

  it("accepts optional llmProvider and llmModel overrides", () => {
    const result = parseCheckRequest({
      text: "The economy grew last quarter.",
      llmProvider: "openrouter",
      llmModel: "  google/gemini-2.5-flash-lite  ",
    });
    expect(result).toEqual({
      ok: true,
      data: {
        text: "The economy grew last quarter.",
        llmProvider: "openrouter",
        llmModel: "google/gemini-2.5-flash-lite",
      },
    });
  });

  it("rejects invalid llmProvider or invalid llmModel", () => {
    expect(
      parseCheckRequest({
        text: "The economy grew last quarter.",
        llmProvider: "unknown",
      }),
    ).toMatchObject({ ok: false });

    expect(
      parseCheckRequest({
        text: "The economy grew last quarter.",
        llmModel: "   ",
      }),
    ).toMatchObject({ ok: false });

    expect(
      parseCheckRequest({
        text: "The economy grew last quarter.",
        llmModel: "bad model with spaces",
      }),
    ).toMatchObject({ ok: false });
  });
});
