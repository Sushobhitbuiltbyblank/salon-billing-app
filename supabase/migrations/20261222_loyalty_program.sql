-- ==============================================================================
-- SALON LOYALTY POINTS PROGRAM MIGRATION (LEDGER-BASED)
-- Tables: loyalty_settings, customer_loyalty, loyalty_transactions, whatsapp_reminder_logs
-- Invoices table updates: historical loyalty snapshots
-- ==============================================================================

-- 1. LOYALTY SETTINGS (ADMIN EDITABLE)
CREATE TABLE IF NOT EXISTS loyalty_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    points_per_rupee NUMERIC(10, 4) NOT NULL DEFAULT 1,
    point_value_inr NUMERIC(10, 4) NOT NULL DEFAULT 0.05,
    expiry_days INTEGER NOT NULL DEFAULT 60,
    max_redeem_percent NUMERIC(5, 2) NOT NULL DEFAULT 50,
    min_points_for_reminder INTEGER NOT NULL DEFAULT 100,
    exclude_memberships_and_products BOOLEAN NOT NULL DEFAULT true,
    is_active BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. CUSTOMER LOYALTY (LIVE BALANCE SNAPSHOT PER CUSTOMER)
CREATE TABLE IF NOT EXISTS customer_loyalty (
    customer_id UUID PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
    points_balance INTEGER NOT NULL DEFAULT 0,
    total_points_earned INTEGER NOT NULL DEFAULT 0,
    total_points_used INTEGER NOT NULL DEFAULT 0,
    last_visit_date DATE,
    expiry_date DATE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. LOYALTY TRANSACTIONS (IMMUTABLE AUDIT LEDGER)
CREATE TABLE IF NOT EXISTS loyalty_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
    tx_type TEXT NOT NULL CHECK (tx_type IN ('earn', 'redeem', 'reversal', 'expire', 'adjust')),
    points INTEGER NOT NULL,
    rupee_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. WHATSAPP REMINDER LOGS (DEDUPLICATION & AUDIT)
CREATE TABLE IF NOT EXISTS whatsapp_reminder_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    reminder_type TEXT NOT NULL CHECK (reminder_type IN ('bill_summary', 'expiry_15d', 'expiry_7d', 'expiry_1d')),
    invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
    points_snapshot INTEGER NOT NULL DEFAULT 0,
    expiry_date_snapshot DATE,
    status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
    meta_message_id TEXT,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. INVOICES TABLE UPDATES (HISTORICAL SNAPSHOTS)
ALTER TABLE invoices
    ADD COLUMN IF NOT EXISTS eligible_service_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS points_earned INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS points_used INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS loyalty_discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS point_value_snapshot NUMERIC(10, 4) NOT NULL DEFAULT 0.05,
    ADD COLUMN IF NOT EXISTS expiry_days_snapshot INTEGER NOT NULL DEFAULT 60;

-- INDEXES FOR HIGH-SPEED LOOKUPS & DAILY SWEEPS
CREATE INDEX IF NOT EXISTS idx_customer_loyalty_expiry_balance
    ON customer_loyalty(expiry_date, points_balance);
CREATE INDEX IF NOT EXISTS idx_loyalty_tx_customer_created
    ON loyalty_transactions(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_loyalty_tx_invoice_id
    ON loyalty_transactions(invoice_id);
CREATE INDEX IF NOT EXISTS idx_loyalty_tx_created_at
    ON loyalty_transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_reminder_logs_dedup
    ON whatsapp_reminder_logs(customer_id, reminder_type, expiry_date_snapshot);
CREATE INDEX IF NOT EXISTS idx_whatsapp_reminder_logs_sent_at
    ON whatsapp_reminder_logs(sent_at DESC);

-- ROW LEVEL SECURITY (RLS) POLICIES MATCHING EXISTING SCHEMA
ALTER TABLE loyalty_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_loyalty ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_reminder_logs ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE loyalty_settings TO anon, authenticated, service_role;
GRANT ALL ON TABLE customer_loyalty TO anon, authenticated, service_role;
GRANT ALL ON TABLE loyalty_transactions TO anon, authenticated, service_role;
GRANT ALL ON TABLE whatsapp_reminder_logs TO anon, authenticated, service_role;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'loyalty_settings' AND policyname = 'Allow all on loyalty_settings'
    ) THEN
        CREATE POLICY "Allow all on loyalty_settings" ON loyalty_settings FOR ALL USING (true) WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'customer_loyalty' AND policyname = 'Allow all on customer_loyalty'
    ) THEN
        CREATE POLICY "Allow all on customer_loyalty" ON customer_loyalty FOR ALL USING (true) WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'loyalty_transactions' AND policyname = 'Allow all on loyalty_transactions'
    ) THEN
        CREATE POLICY "Allow all on loyalty_transactions" ON loyalty_transactions FOR ALL USING (true) WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'whatsapp_reminder_logs' AND policyname = 'Allow all on whatsapp_reminder_logs'
    ) THEN
        CREATE POLICY "Allow all on whatsapp_reminder_logs" ON whatsapp_reminder_logs FOR ALL USING (true) WITH CHECK (true);
    END IF;
END $$;

-- ENABLE SUPABASE REALTIME REPLICATION
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND tablename = 'loyalty_settings'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE loyalty_settings, customer_loyalty, loyalty_transactions, whatsapp_reminder_logs;
    END IF;
EXCEPTION WHEN OTHERS THEN
    NULL;
END $$;

-- SEED DEFAULT LOYALTY SETTINGS
INSERT INTO loyalty_settings (
    id,
    points_per_rupee,
    point_value_inr,
    expiry_days,
    max_redeem_percent,
    min_points_for_reminder,
    exclude_memberships_and_products,
    is_active
)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    1,
    0.05,
    60,
    50,
    100,
    true,
    true
)
ON CONFLICT (id) DO NOTHING;
