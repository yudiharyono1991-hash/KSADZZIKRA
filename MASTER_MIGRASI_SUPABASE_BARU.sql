-- ============================================================
-- SCRIPT MASTER SETUP SUPABASE BARU (KSA MART SYARIAH)
-- Jalankan SELURUH script ini di SQL Editor Supabase Baru Anda
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- 1. STORAGE BUCKETS (Gambar Produk & Aset Toko)
-- ============================================================
INSERT INTO storage.buckets (id, name, public) 
VALUES ('product-images', 'product-images', true) 
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public) 
VALUES ('store-assets', 'store-assets', true) 
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public Read product-images" ON storage.objects;
CREATE POLICY "Public Read product-images" ON storage.objects FOR SELECT USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "Public Read store-assets" ON storage.objects;
CREATE POLICY "Public Read store-assets" ON storage.objects FOR SELECT USING (bucket_id = 'store-assets');

DROP POLICY IF EXISTS "Public Upload product-images" ON storage.objects;
CREATE POLICY "Public Upload product-images" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'product-images');

DROP POLICY IF EXISTS "Public Upload store-assets" ON storage.objects;
CREATE POLICY "Public Upload store-assets" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'store-assets');

DROP POLICY IF EXISTS "Public Update product-images" ON storage.objects;
CREATE POLICY "Public Update product-images" ON storage.objects FOR UPDATE USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "Public Update store-assets" ON storage.objects;
CREATE POLICY "Public Update store-assets" ON storage.objects FOR UPDATE USING (bucket_id = 'store-assets');


-- ============================================================
-- 2. TABEL: products (Produk & Inventaris)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.products (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    sku TEXT,
    name TEXT NOT NULL,
    category TEXT,
    price NUMERIC NOT NULL DEFAULT 0,
    cost_price NUMERIC NOT NULL DEFAULT 0,
    stock NUMERIC NOT NULL DEFAULT 0,
    min_stock NUMERIC NOT NULL DEFAULT 0,
    unit TEXT,
    barcode TEXT,
    is_halal BOOLEAN DEFAULT true,
    is_ppob BOOLEAN DEFAULT false,
    image TEXT,
    expiry_date TEXT,
    wholesale_price NUMERIC,
    wholesale_min_qty NUMERIC,
    has_box_unit BOOLEAN DEFAULT false,
    box_barcode TEXT,
    pcs_per_box NUMERIC,
    box_price NUMERIC,
    box_cost_price NUMERIC,
    sales_coa_code TEXT,
    cogs_coa_code TEXT,
    branch_id TEXT,
    is_promo_active BOOLEAN DEFAULT false,
    promo_price NUMERIC DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "products_all" ON public.products;
CREATE POLICY "products_all" ON public.products FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 3. TABEL: customers (Pelanggan CRM & Loyalitas)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.customers (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    points NUMERIC DEFAULT 0,
    debt_amount NUMERIC DEFAULT 0,
    branch_id TEXT,
    is_koperasi_member BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "customers_all" ON public.customers;
CREATE POLICY "customers_all" ON public.customers FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 4. TABEL: transactions (Transaksi POS & Kasir)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.transactions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    invoice_no TEXT NOT NULL,
    timestamp TEXT,
    cashier_name TEXT,
    items JSONB DEFAULT '[]'::jsonb,
    total_amount NUMERIC NOT NULL DEFAULT 0,
    shipping_fee NUMERIC DEFAULT 0,
    payment_method TEXT,
    amount_paid NUMERIC NOT NULL DEFAULT 0,
    change_amount NUMERIC NOT NULL DEFAULT 0,
    zakat_contribution NUMERIC NOT NULL DEFAULT 0,
    margin_contribution NUMERIC NOT NULL DEFAULT 0,
    customer_id TEXT,
    points_earned NUMERIC DEFAULT 0,
    points_redeemed NUMERIC DEFAULT 0,
    points_discount NUMERIC DEFAULT 0,
    branch_id TEXT,
    customer_rating TEXT,
    customer_feedback TEXT,
    is_voided BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "transactions_all" ON public.transactions;
CREATE POLICY "transactions_all" ON public.transactions FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 5. TABEL: online_orders (Pesanan Online)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.online_orders (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    order_no TEXT NOT NULL,
    customer_id TEXT,
    customer_name TEXT,
    customer_phone TEXT,
    customer_address TEXT,
    distance_km NUMERIC,
    items JSONB DEFAULT '[]'::jsonb,
    total_amount NUMERIC DEFAULT 0,
    shipping_fee NUMERIC DEFAULT 0,
    status TEXT DEFAULT 'PENDING',
    branch_id TEXT,
    notes TEXT,
    payment_code TEXT,
    payment_method TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.online_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "online_orders_all" ON public.online_orders;
CREATE POLICY "online_orders_all" ON public.online_orders FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 6. TABEL: store_settings (Pengaturan Toko)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.store_settings (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    store_name TEXT,
    store_address TEXT,
    store_phone TEXT,
    business_type TEXT,
    owner_whatsapp TEXT,
    is_tax_enabled BOOLEAN DEFAULT false,
    tax_rate NUMERIC DEFAULT 0,
    payment_timeout_minutes INTEGER DEFAULT 60,
    store_location_lat NUMERIC,
    store_location_lng NUMERIC,
    max_delivery_radius_km NUMERIC DEFAULT 5,
    attendance_radius_meters NUMERIC DEFAULT 50,
    qris_enabled BOOLEAN DEFAULT true,
    qris_image_url TEXT,
    maintenance_mode BOOLEAN DEFAULT false,
    minimum_cash_balance NUMERIC DEFAULT 1000000,
    petty_cash_balance NUMERIC DEFAULT 0,
    zakat_rate NUMERIC DEFAULT 2.5,
    auto_approve_transactions BOOLEAN DEFAULT false,
    owner_bank_name TEXT,
    owner_bank_account TEXT,
    payment_methods JSONB DEFAULT '{"bankTransfer": [], "ewallet": []}'::jsonb,
    landing_page_config JSONB DEFAULT '{}'::jsonb,
    operational_hours JSONB DEFAULT '{"isOpen": true, "openTime": "07:00", "closeTime": "21:00", "closedMessage": "Maaf, toko sedang tutup."}'::jsonb,
    enable_points BOOLEAN DEFAULT false,
    point_earning_rate NUMERIC DEFAULT 1000,
    point_redemption_value NUMERIC DEFAULT 10,
    enable_charity_zakat BOOLEAN DEFAULT false,
    charity_zakat_percentage NUMERIC DEFAULT 2.5,
    charity_title TEXT DEFAULT 'Kewajiban Zakat Niaga',
    charity_description TEXT DEFAULT 'Zakat Kontribusi Sebesar Rp {amount} dari transaksi ini dicadangkan untuk kaum Dhuafa.',
    enable_ppob_integration BOOLEAN DEFAULT false,
    ppob_provider_url TEXT,
    ppob_api_key TEXT,
    default_ppob_admin_fee NUMERIC DEFAULT 0,
    upload_password TEXT,
    upload_password_roles TEXT[],
    updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "store_settings_all" ON public.store_settings;
CREATE POLICY "store_settings_all" ON public.store_settings FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 7. TABEL: coa_accounts (Akun Akuntansi / Bagan Akun)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.coa_accounts (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT,
    normal_balance TEXT,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.coa_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "coa_accounts_all" ON public.coa_accounts;
CREATE POLICY "coa_accounts_all" ON public.coa_accounts FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 8. TABEL: journal_entries (Jurnal Umum Akuntansi)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.journal_entries (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    date TEXT,
    account TEXT,
    description TEXT,
    debit NUMERIC DEFAULT 0,
    credit NUMERIC DEFAULT 0,
    reference_id TEXT,
    reference_type TEXT,
    created_by TEXT,
    branch_id TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "journal_entries_all" ON public.journal_entries;
CREATE POLICY "journal_entries_all" ON public.journal_entries FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 9. TABEL: audit_logs (Log Aktivitas Sistem)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    timestamp TEXT,
    username TEXT,
    action TEXT,
    category TEXT,
    details TEXT,
    ip_address TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "audit_logs_all" ON public.audit_logs;
CREATE POLICY "audit_logs_all" ON public.audit_logs FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 10. TABEL: zakat_records & zakat_distributions
-- ============================================================
CREATE TABLE IF NOT EXISTS public.zakat_records (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    timestamp TEXT,
    gold_price NUMERIC DEFAULT 0,
    nisab_value NUMERIC DEFAULT 0,
    liquid_assets NUMERIC DEFAULT 0,
    inventory_value NUMERIC DEFAULT 0,
    receivables NUMERIC DEFAULT 0,
    liabilities NUMERIC DEFAULT 0,
    net_wealth NUMERIC DEFAULT 0,
    is_eligible BOOLEAN DEFAULT true,
    zakat_due NUMERIC DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.zakat_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "zakat_records_all" ON public.zakat_records;
CREATE POLICY "zakat_records_all" ON public.zakat_records FOR ALL USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.zakat_distributions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    timestamp TEXT,
    amount NUMERIC DEFAULT 0,
    recipient TEXT,
    esg_category TEXT,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.zakat_distributions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "zakat_distributions_all" ON public.zakat_distributions;
CREATE POLICY "zakat_distributions_all" ON public.zakat_distributions FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 11. TABEL: ksa_users (Pengguna, Kasir, Admin, Owner)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.ksa_users (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    name TEXT NOT NULL,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'KASIR',
    phone TEXT,
    branch_id TEXT,
    debt_amount NUMERIC DEFAULT 0,
    employee_id TEXT,
    is_active BOOLEAN DEFAULT true,
    is_approved BOOLEAN DEFAULT true,
    approved_by TEXT,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.ksa_users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ksa_users_all" ON public.ksa_users;
CREATE POLICY "ksa_users_all" ON public.ksa_users FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 12. TABEL: ksa_branches (Cabang Toko)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.ksa_branches (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    name TEXT NOT NULL,
    address TEXT,
    phone TEXT,
    whatsapp TEXT,
    is_active BOOLEAN DEFAULT true,
    qris_image_url TEXT,
    payment_methods JSONB,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.ksa_branches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ksa_branches_all" ON public.ksa_branches;
CREATE POLICY "ksa_branches_all" ON public.ksa_branches FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 13. TABEL: attendance (Absensi Karyawan)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.attendance (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    date TEXT NOT NULL,
    clock_in TIMESTAMPTZ,
    clock_out TIMESTAMPTZ,
    status TEXT,
    branch_id TEXT,
    photo_url TEXT,
    latitude NUMERIC,
    longitude NUMERIC,
    clock_out_photo_url TEXT,
    clock_out_latitude NUMERIC,
    clock_out_longitude NUMERIC,
    is_revised BOOLEAN DEFAULT false,
    correction_status TEXT,
    correction_reason TEXT,
    correction_type TEXT,
    requested_clock_in TIMESTAMPTZ,
    requested_clock_out TIMESTAMPTZ,
    leave_type TEXT,
    reviewed_by TEXT,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "attendance_all" ON public.attendance;
CREATE POLICY "attendance_all" ON public.attendance FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 14. TABEL: product_categories (Kategori)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.product_categories (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "product_categories_all" ON public.product_categories;
CREATE POLICY "product_categories_all" ON public.product_categories FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 15. TABEL: expenses (Pengeluaran Kas)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.expenses (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    branch_id TEXT,
    amount NUMERIC NOT NULL,
    description TEXT NOT NULL,
    category TEXT,
    date TIMESTAMPTZ DEFAULT now(),
    created_by TEXT,
    coa_id TEXT,
    kas_account_id TEXT
);
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "expenses_all" ON public.expenses;
CREATE POLICY "expenses_all" ON public.expenses FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 16. TABEL: closings (Tutup Kasir / Tutup Shift)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.closings (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    date TEXT,
    shift_name TEXT,
    cashier_name TEXT,
    total_expected NUMERIC DEFAULT 0,
    total_actual NUMERIC DEFAULT 0,
    difference NUMERIC DEFAULT 0,
    transactions_count NUMERIC DEFAULT 0,
    expenses_total NUMERIC DEFAULT 0,
    notes TEXT,
    branch_id TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.closings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "closings_all" ON public.closings;
CREATE POLICY "closings_all" ON public.closings FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 17. TABEL: kasbon_payments (Pelunasan Piutang / Kasbon)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.kasbon_payments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'tenant_default',
    customer_id TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    amount_paid NUMERIC(15, 2) NOT NULL DEFAULT 0,
    remaining_debt NUMERIC(15, 2) NOT NULL DEFAULT 0,
    payment_method TEXT NOT NULL DEFAULT 'CASH',
    cashier_name TEXT NOT NULL,
    is_fully_paid BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    target_invoice_nos JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.kasbon_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "kasbon_payments_all" ON public.kasbon_payments;
CREATE POLICY "kasbon_payments_all" ON public.kasbon_payments FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 18. TABEL: stock_movements (Mutasi Stok Produk)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.stock_movements (
    id TEXT PRIMARY KEY,
    tenant_id TEXT DEFAULT 'tenant_default',
    product_id TEXT,
    product_name TEXT,
    type TEXT,
    quantity NUMERIC DEFAULT 0,
    previous_stock NUMERIC DEFAULT 0,
    new_stock NUMERIC DEFAULT 0,
    date TEXT,
    reference_id TEXT,
    notes TEXT,
    created_by TEXT,
    branch_id TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "stock_movements_all" ON public.stock_movements;
CREATE POLICY "stock_movements_all" ON public.stock_movements FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 19. TABEL: promos (Promo / Diskon)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.promos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id TEXT NOT NULL DEFAULT 'tenant_default',
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    value NUMERIC NOT NULL,
    min_purchase NUMERIC DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    branch_id TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.promos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "promos_all" ON public.promos;
CREATE POLICY "promos_all" ON public.promos FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 20. TABEL: banners (Banner Toko)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.banners (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    image_url TEXT NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    sort_order INTEGER DEFAULT 0,
    target_url TEXT,
    tenant_id TEXT DEFAULT 'tenant_default',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.banners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "banners_all" ON public.banners;
CREATE POLICY "banners_all" ON public.banners FOR ALL USING (true) WITH CHECK (true);


-- ============================================================
-- 21. REALTIME REPLICATION (Agar Kasir & Owner Sinkron Instan)
-- ============================================================
ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
ALTER PUBLICATION supabase_realtime ADD TABLE public.customers;
ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.online_orders;
ALTER PUBLICATION supabase_realtime ADD TABLE public.store_settings;
ALTER PUBLICATION supabase_realtime ADD TABLE public.expenses;
ALTER PUBLICATION supabase_realtime ADD TABLE public.closings;
ALTER PUBLICATION supabase_realtime ADD TABLE public.kasbon_payments;
ALTER PUBLICATION supabase_realtime ADD TABLE public.promos;
ALTER PUBLICATION supabase_realtime ADD TABLE public.banners;


-- ============================================================
-- 22. AKUN LOGIN AWAL (Default Owner & Kasir KSA Mart)
-- ============================================================
INSERT INTO public.ksa_branches (id, tenant_id, name, address, phone, is_active)
VALUES ('br_utama', 'tenant_default', 'KSA Mart Pusat', 'Toko KSA Mart', '08123456789', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.ksa_users (id, tenant_id, name, username, password, role, is_active, is_approved, branch_id)
VALUES 
  ('usr_owner', 'tenant_default', 'Owner KSA Mart', 'owner', 'owner123', 'OWNER', true, true, 'br_utama'),
  ('usr_admin', 'tenant_default', 'Admin KSA Mart', 'admin.ksamart', 'admin123!', 'ADMIN', true, true, 'br_utama'),
  ('usr_kasir', 'tenant_default', 'Kasir KSA Mart', 'kasir.ksamart', 'kasir123!', 'CASHIER', true, true, 'br_utama'),
  ('usr_super', '', 'Platform Superadmin', 'superadmin.platform', 'superadmin123!', 'SUPERADMIN', true, true, NULL)
ON CONFLICT (username) DO NOTHING;

INSERT INTO public.store_settings (id, tenant_id, store_name, business_type, petty_cash_balance, is_tax_enabled)
VALUES ('sett_default', 'tenant_default', 'KSA Mart Syariah', 'Minimarket & Retail', 100000, false)
ON CONFLICT (id) DO NOTHING;

-- SELESAI!
SELECT 'Semua tabel, storage, realtime, dan akun awal berhasil disiapkan!' AS status;
