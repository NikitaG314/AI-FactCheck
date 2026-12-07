import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";
import { deleteCheckBySlug } from "@/db/repository";
import { isSameOriginRequest } from "@/lib/security/http-request";
import { isSafeSlug } from "@/lib/security/slug";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { code: "FORBIDDEN", message: "Cross-origin requests are not allowed", retryable: false },
      { status: 403 },
    );
  }

  const { slug } = await params;

  if (!isSafeSlug(slug)) {
    return NextResponse.json(
      { code: "INPUT_INVALID", message: "Invalid permalink", retryable: false },
      { status: 400 },
    );
  }

  const deleted = await deleteCheckBySlug(db, slug);
  if (!deleted) {
    return NextResponse.json(
      { code: "NOT_FOUND", message: "Check not found", retryable: false },
      { status: 404 },
    );
  }

  return new Response(null, { status: 204 });
}
