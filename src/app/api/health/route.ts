import { NextResponse } from "next/server";

export async function GET() {
  let dbStatus: "ok" | "down" = "down";
  try {
    // Dynamic import to avoid issues when db is not available
    const { db } = await import("@/db/client");
    const { sql } = await import("drizzle-orm");
    await db.execute(sql`SELECT 1`);
    dbStatus = "ok";
  } catch {
    dbStatus = "down";
  }

  const status = dbStatus === "ok" ? "ok" : "degraded";
  const statusCode = dbStatus === "ok" ? 200 : 503;

  return NextResponse.json(
    { status, db: dbStatus },
    { status: statusCode },
  );
}
