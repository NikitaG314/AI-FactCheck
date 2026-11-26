import { describe, expect, it } from "vitest";
import { createSlug, isSafeSlug, SLUG_LENGTH } from "./slug";

describe("createSlug", () => {
  it("produces a 12-character URL-safe slug", () => {
    const slug = createSlug();
    expect(slug).toHaveLength(SLUG_LENGTH);
    expect(slug).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(isSafeSlug(slug)).toBe(true);
  });

  it("produces different slugs across calls", () => {
    const slugs = new Set(Array.from({ length: 50 }, () => createSlug()));
    expect(slugs.size).toBe(50);
  });
});

describe("isSafeSlug", () => {
  it("rejects short, empty, and unsafe values", () => {
    expect(isSafeSlug("")).toBe(false);
    expect(isSafeSlug("short")).toBe(false);
    expect(isSafeSlug("../../etc/passwd")).toBe(false);
    expect(isSafeSlug("abcdefghijkl!")).toBe(false);
  });

  it("accepts base64url characters at the minimum length", () => {
    expect(isSafeSlug("abcDEF012_-x")).toBe(true);
  });
});
