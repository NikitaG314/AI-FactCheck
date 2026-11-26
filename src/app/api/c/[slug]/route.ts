import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";
import { deleteCheckBySlug } from "@/db/repository";
import { isSafeSlug } from "@/lib/security/slug";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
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
