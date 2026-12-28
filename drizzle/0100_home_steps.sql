-- «میز فروش» was part of the switch of the role home page and now has one of its own: whoever chose to show the
-- two keeps both. Without such a choice nothing is written, and the new switches start switched off.
UPDATE "settings" SET "features" = "features" || jsonb_build_object('deskPage', "features"->'roleHome')
WHERE "features"->>'roleHome' IN ('preview', 'on') AND NOT ("features" ? 'deskPage');
