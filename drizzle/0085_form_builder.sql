CREATE TABLE "process_files" (
	"id" text PRIMARY KEY NOT NULL,
	"case_id" text,
	"uploaded_by_id" text,
	"name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"stored_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "process_roles" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"person_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "process_files" ADD CONSTRAINT "process_files_case_id_hr_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."hr_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_files" ADD CONSTRAINT "process_files_uploaded_by_id_employees_id_fk" FOREIGN KEY ("uploaded_by_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "process_files_case_idx" ON "process_files" USING btree ("case_id");--> statement-breakpoint
-- A first form for the builder, as a draft: the paper form F-FI-011. Who approves it is still to be settled, so nobody sees it until it is published.
INSERT INTO "process_forms" ("id", "state") VALUES ('form-no-invoice', 'off') ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "process_form_versions" ("form_id", "version", "status", "definition") VALUES ('form-no-invoice', 1, 'draft', '{"id":"form-no-invoice","code":"F-FI-011","revision":"00","title":"صورت هزینه‌های بدون فاکتور","label":"هزینه‌های بدون فاکتور","hint":"هزینه‌هایی که برای کار شرکت پرداخته‌اید و فاکتور ندارند؛ هر هزینه در یک ردیف.","minutes":3,"keywords":["هزینه","بدون فاکتور","تنخواه","رسید"],"subject":"none","subjectSees":false,"fields":[{"fields":[{"key":"expenses","label":"هزینه‌ها","type":"rows","required":true,"wide":true,"maxRows":20,"sum":"amount","columns":[{"key":"date","label":"تاریخ","type":"date","required":true},{"key":"amount","label":"مبلغ","type":"rial","required":true},{"key":"about","label":"شرح","type":"text","required":true,"wide":true}]},{"key":"receipts","label":"عکس رسید یا مدرک","type":"file","wide":true,"maxFiles":10},{"key":"note","label":"توضیح","type":"textarea","wide":true}]}],"steps":[{"key":"confirm","label":"تأیید مدیر واحد","signer":"تأییدکننده","who":["head"],"decisions":["approve","reject","return"]},{"key":"approve","label":"تصویب","signer":"تصویب‌کننده","who":["finance"],"decisions":["approve","reject","return"]},{"key":"pay","label":"ثبت پرداخت","signer":"مسئول پرداخت","who":["payment"],"decisions":["approve","return"],"approveLabel":"پرداخت شد","hint":"ثبت سند در راهکاران دستی است؛ شمارهٔ آن را اینجا بنویسید.","fields":[{"fields":[{"key":"voucher","label":"شمارهٔ سند راهکاران","type":"text","max":50}]}]}],"doneText":"هزینه‌ها تأیید و پرداخت آن ثبت شد.","starters":{"who":"everyone"}}'::jsonb) ON CONFLICT DO NOTHING;
