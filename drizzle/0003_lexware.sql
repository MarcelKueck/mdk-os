ALTER TABLE "invoice_kits" ADD COLUMN "lexware_status" text;--> statement-breakpoint
ALTER TABLE "invoice_kits" ADD COLUMN "lexware_net" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "invoice_kits" ADD COLUMN "lexware_gross" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "invoice_kits" ADD COLUMN "lexware_open_amount" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "invoice_kits" ADD COLUMN "lexware_paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoice_kits" ADD COLUMN "lexware_checked_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_kits_lexware_invoice_unique" ON "invoice_kits" USING btree ("lexware_invoice_id") WHERE "invoice_kits"."lexware_invoice_id" is not null;