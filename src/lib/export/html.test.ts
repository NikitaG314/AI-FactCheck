import { describe, expect, it } from "vitest";
import type { StoredCheck } from "@/db/repository";
import { renderStandaloneHtml } from "./html";

function storedCheck(): StoredCheck {
  return {
    id: "check-id",
    slug: "abcdefghijkl",
    status: "done",
    inputType: "text",
    inputText: "The <script>alert('x')</script> claim is true.",
    sourceUrl: null,
    createdAt: "2026-03-09T12:00:00.000Z",
    overall: {
      score: 92,
      label: "SUPPORTED",
      confidence: "high",
      partial: false,
    },
    costUsd: 0.0123,
    latencyMs: 4200,
    trace: {},
    claims: [
      {
        claim: {
          id: "c1",
          text: "The <b>claim</b> is true.",
          centrality: 3,
          checkable: true,
        },
        evidence: [
          {
            id: "e1",
            claimId: "c1",
            sourceUrl: "javascript:alert(1)",
            domain: "example.com",
            tier: 2,
            stance: "supports",
            directness: "direct",
            quote: "The claim is <true> & verified.",
            rationale: "The source states it directly.",
            provider: "mock-search",
            fullText: true,
            retrievedAt: "2026-03-09T11:00:00.000Z",
          },
        ],
        score: 92,
        label: "SUPPORTED",
        confidence: "high",
        explanation: "Evidence supports the claim [e1].",
        citationRejected: 0,
      },
    ],
  };
}

describe("renderStandaloneHtml", () => {
  it("includes the score, label, claims, evidence, and disclaimer", () => {
    const html = renderStandaloneHtml(storedCheck());

    expect(html).toContain("92 / 100");
    expect(html).toContain("SUPPORTED");
    expect(html).toContain("The &lt;b&gt;claim&lt;/b&gt; is true.");
    expect(html).toContain("example.com");
    expect(html).toContain("T2");
    expect(html).toContain("The claim is &lt;true&gt; &amp; verified.");
    expect(html).toContain("not a substitute for professional fact-checking");
  });

  it("escapes injected HTML in user and model content", () => {
    const html = renderStandaloneHtml(storedCheck());

    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<b>claim</b>");
    expect(html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
  });

  it("does not emit javascript URLs as links", () => {
    const html = renderStandaloneHtml(storedCheck());
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="#"');
  });
});
