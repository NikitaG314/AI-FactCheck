import { randomBytes } from "node:crypto";

/** URL-safe permalink slugs are 12 characters (72 bits of randomness). */
export const SLUG_LENGTH = 12;

const SLUG_PATTERN = /^[A-Za-z0-9_-]{12,64}$/;

export function createSlug(): string {
  return randomBytes(9).toString("base64url");
}

export function isSafeSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug);
}
