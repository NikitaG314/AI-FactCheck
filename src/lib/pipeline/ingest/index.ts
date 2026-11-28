import type { CheckRequest } from "@/lib/api/check-request";
import type { NormalizedInput } from "@/lib/pipeline/types";
import { assertSupportedLanguage } from "./language";
import { ingestUrl, type IngestUrlOptions } from "./url";

export { assertSupportedLanguage, isSupportedLanguage } from "./language";
export { ingestUrl } from "./url";

export async function ingestInput(
  request: CheckRequest,
  options: IngestUrlOptions = {},
): Promise<NormalizedInput> {
  if ("url" in request) {
    return ingestUrl(request.url, options);
  }

  assertSupportedLanguage(request.text);
  return {
    type: "text",
    text: request.text,
  };
}
