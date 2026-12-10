-- ==============================================================================
-- SALON MEMBERSHIP MODULE MIGRATION
-- Tables: membership_settings, membership_service_rules, memberships
-- Also seeds default settings, "Salon Membership" catalog item, and initial rules.
-- ==============================================================================

-- 1. MEMBERSHIP SETTINGS
CREATE TABLE IF NOT EXISTS membership_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    membership_fee NUMERIC(10, 2) NOT NULL DEFAULT 100.00,
    duration_days INTEGER NOT NULL DEFAULT 365,
    default_discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 5.00,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. MEMBERSHIP SERVICE RULES (MEMBER RATE CHART REFERENCE)
CREATE TABLE IF NOT EXISTS membership_service_rules (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    service_id UUID NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE UNIQUE,
    rule_type TEXT NOT NULL CHECK (rule_type IN ('fixed_price', 'percentage_off')),
    rule_value NUMERIC(10, 2) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. MEMBERSHIPS (PHYSICAL CARD ALLOTMENT & VALIDITY)
CREATE TABLE IF NOT EXISTS memberships (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    member_card_id TEXT NOT NULL UNIQUE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE UNIQUE,
    start_date DATE NOT NULL DEFAULT CURRENT_DATE,
    expiry_date DATE NOT NULL DEFAULT (CURRENT_DATE + 365),
    fee_paid NUMERIC(10, 2) NOT NULL DEFAULT 100.00,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- INDEXES FOR FAST LOOKUP AT POS COUNTER
CREATE INDEX IF NOT EXISTS idx_memberships_customer_id ON memberships(customer_id);
CREATE INDEX IF NOT EXISTS idx_memberships_card_id ON memberships(member_card_id);
CREATE INDEX IF NOT EXISTS idx_memberships_expiry_date ON memberships(expiry_date);
CREATE INDEX IF NOT EXISTS idx_membership_rules_service_id ON membership_service_rules(service_id);

-- ROW LEVEL SECURITY (RLS) POLICIES MATCHING EXISTING SCHEMA
ALTER TABLE membership_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_service_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE membership_settings TO anon, authenticated, service_role;
GRANT ALL ON TABLE membership_service_rules TO anon, authenticated, service_role;
GRANT ALL ON TABLE memberships TO anon, authenticated, service_role;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'membership_settings' AND policyname = 'Allow all on membership_settings'
    ) THEN
        CREATE POLICY "Allow all on membership_settings" ON membership_settings FOR ALL USING (true) WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'membership_service_rules' AND policyname = 'Allow all on membership_service_rules'
    ) THEN
        CREATE POLICY "Allow all on membership_service_rules" ON membership_service_rules FOR ALL USING (true) WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'memberships' AND policyname = 'Allow all on memberships'
    ) THEN
        CREATE POLICY "Allow all on memberships" ON memberships FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- ENABLE SUPABASE REALTIME REPLICATION
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND tablename = 'memberships'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE membership_settings, membership_service_rules, memberships;
    END IF;
EXCEPTION WHEN OTHERS THEN
    NULL;
END $$;

-- SEED DEFAULT MEMBERSHIP SETTINGS
INSERT INTO membership_settings (id, membership_fee, duration_days, default_discount_percent)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    100.00,
    365,
    5.00
) ON CONFLICT (id) DO NOTHING;

-- SEED BILLABLE "SALON MEMBERSHIP" ITEM IN POS CATALOG
INSERT INTO catalog_items (id, category_id, name, type, price, cost_price, sku, is_active)
SELECT
    '33333333-3333-3333-3333-333333330901'::uuid,
    (SELECT id FROM categories WHERE type = 'product' LIMIT 1),
    'Salon Membership',
    'product',
    100.00,
    0.00,
    'MBR-001',
    true
WHERE NOT EXISTS (
    SELECT 1 FROM catalog_items
    WHERE id = '33333333-3333-3333-3333-333333330901'::uuid
       OR LOWER(TRIM(name)) = 'salon membership'
);

-- SEED INITIAL MEMBER SERVICE RATE CHART RULES
-- 1) Cutting -> ₹160 fixed price
INSERT INTO membership_service_rules (service_id, rule_type, rule_value, is_active)
SELECT id, 'fixed_price', 160.00, true
FROM catalog_items
WHERE type = 'service'
  AND is_active = true
  AND LOWER(TRIM(name)) IN ('hair cut', 'haircut', 'cutting')
ON CONFLICT (service_id) DO NOTHING;

-- 2) Shave -> ₹80 fixed price
INSERT INTO membership_service_rules (service_id, rule_type, rule_value, is_active)
SELECT id, 'fixed_price', 80.00, true
FROM catalog_items
WHERE type = 'service'
  AND is_active = true
  AND LOWER(TRIM(name)) IN ('shave', 'shaving')
ON CONFLICT (service_id) DO NOTHING;

-- 3) Facial, Clean up, and De-tan -> 5% off (excluding bundled offer combos)
INSERT INTO membership_service_rules (service_id, rule_type, rule_value, is_active)
SELECT id, 'percentage_off', 5.00, true
FROM catalog_items
WHERE type = 'service'
  AND is_active = true
  AND LOWER(TRIM(name)) NOT LIKE 'offer%'
  AND (
      LOWER(name) LIKE '%facial%'
      OR LOWER(name) LIKE '%clean up%'
      OR LOWER(name) LIKE '%cleanup%'
      OR LOWER(name) LIKE '%cleansing%'
      OR LOWER(name) LIKE '%detan%'
      OR LOWER(name) LIKE '%de-tan%'
  )
ON CONFLICT (service_id) DO NOTHING;
