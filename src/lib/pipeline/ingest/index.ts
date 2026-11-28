import type { CheckRequest } from "@/lib/api/check-request";
import type { NormalizedInput } from "@/lib/pipeline/types";
import { assertEnglish } from "./language";
import { ingestUrl, type IngestUrlOptions } from "./url";

export { assertEnglish, isEnglishText } from "./language";
export { ingestUrl } from "./url";

export async function ingestInput(
  request: CheckRequest,
  options: IngestUrlOptions = {},
): Promise<NormalizedInput> {
  if ("url" in request) {
    return ingestUrl(request.url, options);
  }

  assertEnglish(request.text);
  return {
    type: "text",
    text: request.text,
  };
}
