import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findCuratedClaim, loadCuratedClaims } from "./curated";

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "factcheck-replay-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("loadCuratedClaims", () => {
  it("returns an empty list when the index is missing", async () => {
    const dir = await tempDir();
    await expect(loadCuratedClaims(dir)).resolves.toEqual([]);
  });

  it("returns an empty list when the index is malformed", async () => {
    const dir = await tempDir();
    await writeFile(join(dir, "index.json"), "{not json", "utf8");
    await expect(loadCuratedClaims(dir)).resolves.toEqual([]);
  });

  it("loads an object-shaped index", async () => {
    const dir = await tempDir();
    await writeFile(
      join(dir, "index.json"),
      JSON.stringify({
        claims: [
          {
            id: "growth",
            claim: "The economy grew by 2.1 percent last quarter.",
            recorded_at: "2026-01-15T10:00:00.000Z",
          },
        ],
      }),
      "utf8",
    );

    await expect(loadCuratedClaims(dir)).resolves.toEqual([
      {
        id: "growth",
        claim: "The economy grew by 2.1 percent last quarter.",
        recordedAt: "2026-01-15T10:00:00.000Z",
      },
    ]);
  });

  it("loads an array-shaped index", async () => {
    const dir = await tempDir();
    await writeFile(
      join(dir, "index.json"),
      JSON.stringify([
        {
          id: "one",
          claim: "A recorded claim.",
          recorded_at: "2026-02-01T00:00:00.000Z",
        },
      ]),
      "utf8",
    );

    const claims = await loadCuratedClaims(dir);
    expect(claims).toHaveLength(1);
    expect(claims[0]?.id).toBe("one");
  });
});

describe("findCuratedClaim", () => {
  const claims = [
    {
      id: "growth",
      claim: "The economy grew by 2.1 percent last quarter.",
      recordedAt: "2026-01-15T10:00:00.000Z",
    },
  ];

  it("matches on trimmed text", () => {
    expect(
      findCuratedClaim(claims, "  The economy grew by 2.1 percent last quarter. ")?.id,
    ).toBe("growth");
  });

  it("returns undefined for free text", () => {
    expect(findCuratedClaim(claims, "Some other claim.")).toBeUndefined();
  });
});
