/**
 * Source tier resolution.
 *
 * Tiers come from the static map in `data/source-tiers.json` and a small set
 * of TLD rules. Unknown domains are always T4. An LLM may promote an unknown
 * domain to T3 at most; T1 and T2 are never assigned by the model.
 */

import sourceTierData from "../../../data/source-tiers.json";

export type SourceTier = 1 | 2 | 3 | 4;

interface SourceTierFile {
  domains: Record<string, number>;
  tldRules: Array<{ suffix: string; tier: number }>;
}

const data = sourceTierData as SourceTierFile;

export const TIER_WEIGHTS: Record<SourceTier, number> = {
  1: 1.0,
  2: 0.7,
  3: 0.4,
  4: 0.15,
};

function asTier(value: number): SourceTier {
  return value === 1 || value === 2 || value === 3 ? value : 4;
}

function hostFrom(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.length === 0) {
    return "";
  }

  try {
    return new URL(trimmed).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    const withoutScheme = trimmed.replace(/^[a-z]+:\/\//, "");
    const host = withoutScheme.split("/")[0] ?? withoutScheme;
    return host.replace(/^www\./, "");
  }
}

/**
 * Resolves the tier for a URL or hostname. Unknown domains return T4.
 */
export function resolveSourceTier(urlOrHost: string): SourceTier {
  const host = hostFrom(urlOrHost);
  if (host.length === 0) {
    return 4;
  }

  const labels = host.split(".");

  for (let index = 0; index < labels.length - 1; index += 1) {
    const candidate = labels.slice(index).join(".");
    const tier = data.domains[candidate];
    if (tier !== undefined) {
      return asTier(tier);
    }
  }

  for (const rule of data.tldRules) {
    if (host === rule.suffix || host.endsWith(`.${rule.suffix}`)) {
      return asTier(rule.tier);
    }
  }

  return 4;
}

/**
 * Applies an LLM-suggested tier. Only unknown (T4) domains can be promoted,
 * and the result is capped at T3.
 */
export function applyLlmPromotion(
  baseTier: SourceTier,
  suggestedTier: SourceTier,
): SourceTier {
  if (baseTier !== 4) {
    return baseTier;
  }
  return suggestedTier <= 3 ? 3 : 4;
}
