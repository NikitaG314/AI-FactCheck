/**
 * Generates deterministic curated replay fixtures into fixtures/replay/
 * for keyless REPLAY_MODE=replay demos and CI regression tests.
 * Run with: pnpm tsx scripts/generate-replay-fixtures.ts
 */
import { rm, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { renderStandaloneHtml } from "@/lib/export/html";
import type { LLMProvider } from "@/lib/llm/types";
import { runCheck } from "@/lib/pipeline/run";
import { ReplayStore } from "@/lib/replay";
import type { SearchProvider } from "@/lib/search/types";

interface CuratedSpec {
  id: string;
  claim: string;
  recordedAt: string;
  stance: "supports" | "refutes" | "neutral";
  sources: Array<{
    url: string;
    title: string;
    passage: string;
    quote: string;
  }>;
  explanation: string;
}

const SPECS: CuratedSpec[] = [
  {
    id: "c001",
    claim: "Water boils at 100 degrees Celsius at standard atmospheric pressure.",
    recordedAt: "2026-11-28T12:00:00.000Z",
    stance: "supports",
    sources: [
      {
        url: "https://www.nist.gov/pml/water-boiling-point",
        title: "NIST Reference: Boiling Point of Water",
        passage:
          "At standard atmospheric pressure of 101.325 kPa, pure water boils at 100 degrees Celsius (212 degrees Fahrenheit).",
        quote:
          "At standard atmospheric pressure of 101.325 kPa, pure water boils at 100 degrees Celsius",
      },
      {
        url: "https://www.britannica.com/science/boiling-point",
        title: "Boiling Point | Britannica",
        passage:
          "The normal boiling point of water is 100 degrees Celsius at 1 atmosphere of pressure.",
        quote:
          "The normal boiling point of water is 100 degrees Celsius at 1 atmosphere of pressure.",
      },
    ],
    explanation:
      "Scientific reference sources confirm that pure water boils at 100 degrees Celsius at standard atmospheric pressure [e1][e2].",
  },
  {
    id: "c002",
    claim: "The Great Wall of China is visible from the Moon with the naked eye.",
    recordedAt: "2026-11-28T12:00:00.000Z",
    stance: "refutes",
    sources: [
      {
        url: "https://www.nasa.gov/vision/space/workinginspace/great_wall.html",
        title: "NASA: China's Wall Less Great in View from Space",
        passage:
          "The Great Wall of China is not visible from the Moon with the unaided human eye, and is barely discernible even from low Earth orbit.",
        quote:
          "The Great Wall of China is not visible from the Moon with the unaided human eye",
      },
      {
        url: "https://www.reuters.com/fact-check/great-wall-moon",
        title: "Fact Check: Great Wall Visibility",
        passage:
          "Astronauts and space agencies have repeatedly confirmed the Great Wall cannot be seen from the Moon without optical aid.",
        quote:
          "the Great Wall cannot be seen from the Moon without optical aid.",
      },
    ],
    explanation:
      "Evidence from NASA and fact-checking reports contradicts the claim, noting the wall is not visible from the Moon without optical aid [e1][e2].",
  },
  {
    id: "c003",
    claim: "The James Webb Space Telescope launched in December 2021.",
    recordedAt: "2026-11-28T12:00:00.000Z",
    stance: "supports",
    sources: [
      {
        url: "https://science.nasa.gov/mission/webb/",
        title: "NASA: James Webb Space Telescope",
        passage:
          "The James Webb Space Telescope launched on December 25, 2021, aboard an Ariane 5 rocket from Kourou, French Guiana.",
        quote:
          "The James Webb Space Telescope launched on December 25, 2021",
      },
      {
        url: "https://www.reuters.com/technology/space/james-webb-launch-2021",
        title: "Reuters: James Webb Space Telescope Launches",
        passage:
          "An Ariane 5 rocket lifted off from French Guiana on Christmas Day 2021 carrying the observatory.",
        quote:
          "An Ariane 5 rocket lifted off from French Guiana on Christmas Day 2021 carrying the observatory.",
      },
    ],
    explanation:
      "Official space agency records from NASA and ESA confirm the telescope launched on December 25, 2021 [e1][e2].",
  },
  {
    id: "c004",
    claim: "Humans only use ten percent of their brains.",
    recordedAt: "2026-11-28T12:00:00.000Z",
    stance: "refutes",
    sources: [
      {
        url: "https://www.apa.org/topics/neuroscience/brain-myth",
        title: "APA: Brain Function Myths",
        passage:
          "Neuroimaging studies show that humans use virtually every part of the brain, refuting the ten percent myth.",
        quote:
          "humans use virtually every part of the brain, refuting the ten percent myth.",
      },
      {
        url: "https://www.nature.com/articles/brain-imaging-review",
        title: "Nature: Functional Brain Mapping",
        passage:
          "Functional MRI confirms widespread activity across the human brain even during simple tasks, not ten percent.",
        quote:
          "Functional MRI confirms widespread activity across the human brain even during simple tasks",
      },
    ],
    explanation:
      "Neuroscience research and neuroimaging studies contradict the claim, showing activity across virtually the entire brain [e1][e2].",
  },
  {
    id: "c005",
    claim: "An unpublished internal memo proves a secret underground city exists beneath Antarctica.",
    recordedAt: "2026-11-28T12:00:00.000Z",
    stance: "neutral",
    sources: [
      {
        url: "https://www.nsf.gov/geo/opp/antarct/ice-sheet-survey.jsp",
        title: "NSF: Antarctic Subglacial Surveys",
        passage:
          "Radar surveys beneath the Antarctic ice sheet map bedrock topography and subglacial lakes.",
        quote: "",
      },
    ],
    explanation:
      "Available evidence is insufficient to verify the claim because no retrieved source addresses the alleged memo [e1].",
  },
];

async function main(): Promise<void> {
  const dir = "fixtures/replay";
  await rm(dir, { recursive: true, force: true });
  await rm(join("docs", "samples"), { recursive: true, force: true });
  await mkdir(join(dir, "records"), { recursive: true });

  const store = new ReplayStore({ mode: "record", scope: "all", dir });

  for (const spec of SPECS) {
    const llm: LLMProvider = {
      name: "openrouter",
      supportsVision: true,
      async generateObject(args) {
        const name = args.schemaName ?? "";
        if (name === "ExtractedClaims") {
          return {
            data: {
              claims: [
                {
                  text: spec.claim,
                  centrality: 3,
                  checkable: true,
                },
              ],
            } as never,
            usage: { tokensIn: 80, tokensOut: 30 },
            costUsd: 0,
            model: args.model,
          };
        }
        if (name === "ClaimQueries") {
          return {
            data: {
              queries: [spec.claim, `${spec.claim} fact check`],
            } as never,
            usage: { tokensIn: 60, tokensOut: 20 },
            costUsd: 0,
            model: args.model,
          };
        }
        if (name === "EvidenceClassification") {
          const matched = spec.sources.find((s) =>
            args.prompt.prompt.includes(s.passage),
          );
          return {
            data: {
              stance: spec.stance,
              directness: "direct",
              quote: matched?.quote ?? "",
              rationale:
                spec.stance === "neutral"
                  ? "The passage does not address the claim."
                  : `The passage directly ${spec.stance} the claim.`,
            } as never,
            usage: { tokensIn: 120, tokensOut: 40 },
            costUsd: 0,
            model: args.model,
          };
        }
        return {
          data: { explanation: spec.explanation } as never,
          usage: { tokensIn: 100, tokensOut: 35 },
          costUsd: 0,
          model: args.model,
        };
      },
    };

    const searchProviders: SearchProvider[] = ["tavily", "serper", "exa"].map(
      (name) => ({
        name,
        async search() {
          return spec.sources.map((s, idx) => ({
            url: s.url,
            title: s.title,
            snippet: s.passage,
            provider: name,
            rank: idx + 1,
          }));
        },
      }),
    );

    const fetchPage = async (url: string) => {
      const s = spec.sources.find((item) => item.url === url);
      return {
        title: s?.title ?? "",
        text: s?.passage ?? "",
        isPdf: false,
      };
    };

    const result = await runCheck(
      { type: "text", text: spec.claim },
      {
        llm,
        searchProviders,
        fetchPage,
        store,
        now: () => new Date(spec.recordedAt),
        checkId: `fixture-${spec.id}`,
      },
    );

    if (spec.id === "c001" || spec.id === "c002" || spec.id === "c005") {
      await mkdir(join("docs", "samples"), { recursive: true });
      const html = renderStandaloneHtml({
        id: `sample-${spec.id}`,
        slug: `sample-${spec.id}-demo`,
        status: "done",
        inputType: "text",
        inputText: spec.claim,
        sourceUrl: null,
        overall: result.overall,
        claims: result.claims,
        costUsd: result.costUsd,
        latencyMs: result.latencyMs,
        trace: result.trace,
        createdAt: spec.recordedAt,
      });
      const labelSlug = result.overall.label.toLowerCase();
      await writeFile(
        join("docs", "samples", `${spec.id}-${labelSlug}.html`),
        html,
        "utf8",
      );
    }
  }

  const index = SPECS.map((s) => ({
    id: s.id,
    claim: s.claim,
    recorded_at: s.recordedAt,
  }));

  await writeFile(
    join(dir, "index.json"),
    JSON.stringify(index, null, 2) + "\n",
    "utf8",
  );
  console.log(`Generated ${SPECS.length} curated replay fixtures in ${dir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
