import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  numeric,
  jsonb,
  timestamp,
  date,
} from "drizzle-orm/pg-core";

export const checks = pgTable("checks", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").unique().notNull(),
  status: text("status", { enum: ["running", "done", "failed"] }).notNull(),
  inputType: text("input_type").notNull(),
  inputText: text("input_text").notNull(),
  sourceUrl: text("source_url"),
  overallScore: integer("overall_score"),
  overallLabel: text("overall_label"),
  overallConfidence: text("overall_confidence"),
  partial: boolean("partial").default(false),
  costUsd: numeric("cost_usd"),
  latencyMs: integer("latency_ms"),
  trace: jsonb("trace"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const claims = pgTable("claims", {
  id: uuid("id").primaryKey().defaultRandom(),
  checkId: uuid("check_id")
    .references(() => checks.id, { onDelete: "cascade" })
    .notNull(),
  idx: integer("idx").notNull(),
  text: text("text").notNull(),
  centrality: integer("centrality").notNull(),
  checkable: boolean("checkable").notNull(),
  notCheckableReason: text("not_checkable_reason"),
  score: integer("score"),
  label: text("label"),
  confidence: text("confidence"),
  explanation: text("explanation"),
});

export const evidence = pgTable("evidence", {
  id: uuid("id").primaryKey().defaultRandom(),
  claimId: uuid("claim_id")
    .references(() => claims.id, { onDelete: "cascade" })
    .notNull(),
  url: text("url").notNull(),
  domain: text("domain").notNull(),
  tier: integer("tier").notNull(),
  stance: text("stance").notNull(),
  directness: text("directness").notNull(),
  quote: text("quote").notNull(),
  rationale: text("rationale").notNull(),
  provider: text("provider").notNull(),
  fullText: boolean("full_text").default(true),
  retrievedAt: timestamp("retrieved_at", { withTimezone: true }).defaultNow().notNull(),
});

export const budgetLedger = pgTable("budget_ledger", {
  day: date("day").primaryKey(),
  spentUsd: numeric("spent_usd").notNull().default("0"),
});
