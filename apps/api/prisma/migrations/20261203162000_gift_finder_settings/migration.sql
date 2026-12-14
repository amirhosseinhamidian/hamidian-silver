ALTER TABLE "site_settings"
  ADD COLUMN "giftFinderConfiguration" JSONB,
  ADD COLUMN "giftFinderRevision" INTEGER NOT NULL DEFAULT 0;

-- Extend registry definitions by adding a version. Existing versions and values remain intact.
DO $$
DECLARE
  seed RECORD;
  current_definition "catalog_attribute_versions"%ROWTYPE;
  additions JSONB;
BEGIN
  FOR seed IN SELECT * FROM (VALUES
    ('gift-recipient', 'گیرنده هدیه', '[
      ["mother","مادر"],["father","پدر"],["partner","همسر / پارتنر"],
      ["friend","دوست"],["sister","خواهر"],["brother","برادر"],
      ["child","فرزند"],["colleague","همکار"],["self","برای خودم"],["other","سایر افراد"]
    ]'::jsonb),
    ('gift-occasion', 'مناسبت هدیه', '[
      ["birthday","تولد"],["anniversary","سالگرد آشنایی یا ازدواج"],["valentine","ولنتاین"],
      ["wedding","ازدواج"],["engagement","نامزدی"],["affection","ابراز علاقه"],
      ["reconciliation","آشتی"],["appreciation","قدردانی"],["surprise","سورپرایز"],
      ["mothers-day","روز مادر"],["womens-day","روز زن"],["fathers-day","روز پدر"],
      ["mens-day","روز مرد"],["girls-day","روز دختر"],["teachers-day","روز معلم"],
      ["nowruz","نوروز"],["yalda","یلدا"],["sepandarmazgan","سپندارمذگان"],
      ["religious-holiday","عید مذهبی"],["graduation","فارغ‌التحصیلی"],
      ["university-admission","قبولی دانشگاه"],["new-job","شغل جدید"],["promotion","ارتقا"],
      ["retirement","بازنشستگی"],["new-baby","تولد فرزند"],["achievement","موفقیت"],
      ["corporate","هدیه سازمانی"],["other","سایر مناسبت‌ها"],["no-occasion","بدون مناسبت"]
    ]'::jsonb),
    ('gift-style', 'سبک هدیه', '[
      ["minimal","مینیمال و ساده"],["classic","کلاسیک"],["romantic","ظریف و رمانتیک"],
      ["modern","مدرن و امروزی"],["unique","خاص و متفاوت"],["luxury","لوکس و مجلسی"]
    ]'::jsonb)
  ) AS s(code, label, options)
  LOOP
    SELECT version.* INTO current_definition
    FROM "catalog_attribute_definitions" definition
    JOIN "catalog_attribute_versions" version
      ON version."attributeCode" = definition.code AND version.version = definition."currentVersion"
    WHERE definition.code = seed.code;
    IF NOT FOUND THEN
      INSERT INTO "catalog_attribute_definitions" (code) VALUES (seed.code)
        ON CONFLICT (code) DO NOTHING;
      INSERT INTO "catalog_attribute_versions"
        ("attributeCode", version, label, kind, unit, source, "categoryIds", options, "legacyMappings")
      SELECT seed.code, 1, seed.label, 'MULTI_SELECT', 'NONE', 'MANUAL',
        ARRAY(SELECT id FROM "categories" WHERE "parentId" IS NULL AND "isActive" AND "deletedAt" IS NULL),
        jsonb_agg(jsonb_build_object('code', item->>0, 'label', item->>1) ORDER BY position), '[]'::jsonb
      FROM jsonb_array_elements(seed.options) WITH ORDINALITY AS option(item, position)
      ON CONFLICT ("attributeCode", version) DO NOTHING;
    ELSIF seed.code <> 'gift-style' AND current_definition.kind IN ('SELECT', 'MULTI_SELECT')
      AND current_definition.source = 'MANUAL' AND jsonb_typeof(current_definition.options) = 'array'
    THEN
      SELECT jsonb_agg(jsonb_build_object('code', item->>0, 'label', item->>1) ORDER BY position)
      INTO additions
      FROM jsonb_array_elements(seed.options) WITH ORDINALITY AS option(item, position)
      WHERE NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(current_definition.options) AS existing
        WHERE existing->>'code' = item->>0
      );
      IF additions IS NOT NULL THEN
        INSERT INTO "catalog_attribute_versions"
          ("attributeCode", version, label, kind, unit, source, "isActive", "isRequired",
           "sortOrder", "categoryIds", "excludedCategoryIds", options, "legacyMappings")
        VALUES (seed.code, current_definition.version + 1, current_definition.label,
          current_definition.kind, current_definition.unit, current_definition.source,
          current_definition."isActive", current_definition."isRequired", current_definition."sortOrder",
          current_definition."categoryIds", current_definition."excludedCategoryIds",
          current_definition.options || additions, current_definition."legacyMappings");
        UPDATE "catalog_attribute_definitions" SET "currentVersion" = current_definition.version + 1
        WHERE code = seed.code;
      END IF;
    END IF;
  END LOOP;
END $$;
