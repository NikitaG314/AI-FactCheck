CREATE TABLE "budget_ledger" (
	"day" date PRIMARY KEY NOT NULL,
	"spent_usd" numeric DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"status" text NOT NULL,
	"input_type" text NOT NULL,
	"input_text" text NOT NULL,
	"source_url" text,
	"overall_score" integer,
	"overall_label" text,
	"overall_confidence" text,
	"partial" boolean DEFAULT false,
	"cost_usd" numeric,
	"latency_ms" integer,
	"trace" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checks_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"check_id" uuid NOT NULL,
	"idx" integer NOT NULL,
	"text" text NOT NULL,
	"centrality" integer NOT NULL,
	"checkable" boolean NOT NULL,
	"not_checkable_reason" text,
	"score" integer,
	"label" text,
	"confidence" text,
	"explanation" text
);
--> statement-breakpoint
CREATE TABLE "evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"url" text NOT NULL,
	"domain" text NOT NULL,
	"tier" integer NOT NULL,
	"stance" text NOT NULL,
	"directness" text NOT NULL,
	"quote" text NOT NULL,
	"rationale" text NOT NULL,
	"provider" text NOT NULL,
	"full_text" boolean DEFAULT true,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_check_id_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."checks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;