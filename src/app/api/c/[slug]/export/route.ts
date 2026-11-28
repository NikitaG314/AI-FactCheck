import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";
import { getCheckBySlug } from "@/db/repository";
import { renderStandaloneHtml } from "@/lib/export/html";
import { isSafeSlug } from "@/lib/security/slug";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;

  if (!isSafeSlug(slug)) {
    return NextResponse.json(
      { code: "INPUT_INVALID", message: "Invalid permalink", retryable: false },
      { status: 400 },
    );
  }

  const check = await getCheckBySlug(db, slug);
  if (!check) {
    return NextResponse.json(
      { code: "NOT_FOUND", message: "Check not found", retryable: false },
      { status: 404 },
    );
  }

  const format = request.nextUrl.searchParams.get("format") ?? "json";

  if (format === "json") {
    return new NextResponse(`${JSON.stringify(check, null, 2)}\n`, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="factcheck-${slug}.json"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (format === "html") {
    return new NextResponse(renderStandaloneHtml(check), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": `attachment; filename="factcheck-${slug}.html"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      },
    });
  }

  return NextResponse.json(
    {
      code: "INPUT_INVALID",
      message: 'Format must be "json" or "html"',
      retryable: false,
    },
    { status: 400 },
  );
}
