ALTER TABLE "invoice_kits" ADD COLUMN "generated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoice_kits" ADD COLUMN "invoiced_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_kits_invoice_number_unique" ON "invoice_kits" USING btree ("invoice_number") WHERE "invoice_kits"."invoice_number" is not null;