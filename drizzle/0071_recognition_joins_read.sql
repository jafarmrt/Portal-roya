-- A «من هم» handed over before its receiver opened the card was seen when they opened it.
UPDATE "recognitions" AS j SET "opened_at" = p."opened_at" FROM "recognitions" AS p WHERE j."parent_id" = p."id" AND j."opened_at" IS NULL AND j."delivered_at" IS NOT NULL AND p."opened_at" IS NOT NULL AND j."delivered_at" <= p."opened_at";
