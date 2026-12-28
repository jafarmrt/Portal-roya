-- What an approved training, transfer, salary change or clearance leaves to be done becomes a step of its own, «اجرا»
-- (shared/hrCases.ts, FORM_EXECUTION). Each form gets it in a draft of the form builder: nothing changes until the
-- draft is published, one form at a time. A form that has a draft already keeps it, and so does one with an «اجرا».
INSERT INTO "process_form_versions" ("form_id", "version", "status", "definition")
SELECT latest."form_id", latest."version" + 1, 'draft',
  jsonb_set(latest."definition", '{steps}', (latest."definition"->'steps') || jsonb_build_array(added."step"))
    || CASE WHEN latest."definition"->>'doneText' = added."was" THEN jsonb_build_object('doneText', added."becomes") ELSE '{}'::jsonb END
FROM (SELECT DISTINCT ON ("form_id") * FROM "process_form_versions" ORDER BY "form_id", "version" DESC) latest
JOIN (VALUES
  ('training', '{"key":"execute","label":"برنامه‌ریزی دوره","signer":"منابع انسانی","who":["hr"],"decisions":["approve"],"approveLabel":"برنامه‌ریزی شد","hint":"برای هر آموزش یک دوره بسازید یا بیرون از پرتال هماهنگ کنید.","task":"execute"}'::jsonb, 'تأیید شد و در برنامهٔ آموزش می‌آید.', 'آموزش برنامه‌ریزی شد.'),
  ('transfer', '{"key":"execute","label":"اجرای جابه‌جایی","signer":"منابع انسانی","who":["hr"],"decisions":["approve"],"approveLabel":"انجام شد","hint":"واحد و سمت همکار را در پرتال و سامانه‌های دیگر عوض کنید.","task":"execute"}'::jsonb, 'جابه‌جایی تأیید شد. منابع انسانی آن را اجرا و در سامانه‌ها ثبت می‌کند.', 'جابه‌جایی انجام شد.'),
  ('salary', '{"key":"execute","label":"اعمال در حقوق","signer":"مسئول پرداخت","who":["payment"],"decisions":["approve"],"approveLabel":"در حقوق اعمال شد","hint":"حقوق تازه را از ماه تعیین‌شده در محاسبهٔ حقوق وارد کنید.","task":"execute"}'::jsonb, 'تأیید شد و از ماه تعیین‌شده در حقوق اعمال می‌شود.', 'در حقوق اعمال شد.'),
  ('exit', '{"key":"execute","label":"بستن حساب و تعیین جانشین","signer":"منابع انسانی","who":["hr"],"decisions":["approve"],"approveLabel":"انجام شد","hint":"صفحهٔ دوم فرم (رسید و اثر انگشت) را چاپ کنید تا همکار امضا کند، بعد حساب او را ببندید و جانشینش را تعیین کنید.","task":"execute","from":"lastDay"}'::jsonb, 'تسویه‌حساب تأیید شد. صفحهٔ دوم فرم (رسید و اثر انگشت) را چاپ کنید تا همکار امضا کند.', 'تسویه‌حساب تمام شد.')
) AS added("form", "step", "was", "becomes") ON added."form" = latest."form_id"
WHERE latest."status" <> 'draft'
  AND NOT latest."definition"->'steps' @> '[{"task": "execute"}]'::jsonb
  AND NOT latest."definition"->'steps' @> '[{"key": "execute"}]'::jsonb;
