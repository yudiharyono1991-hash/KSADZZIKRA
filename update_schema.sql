-- ============================================================
-- SCRIPT PEMBARUAN AMAN SUPABASE (SAFE UPDATE)
-- Gunakan script ini jika Anda tidak ingin kehilangan data lama.
-- Cukup block (Ctrl+A), Copy, lalu Paste ke SQL Editor Supabase, lalu tekan RUN.
-- ============================================================

-- 1. Tambahkan dukungan Multi-Cabang untuk Produk
ALTER TABLE public.products 
ADD COLUMN IF NOT EXISTS branch_id TEXT;

-- 2. Tambahkan dukungan Multi-Cabang untuk Pelanggan (Member)
ALTER TABLE public.customers 
ADD COLUMN IF NOT EXISTS branch_id TEXT;

-- 3. Tambahkan Feedback & Rating dari Layar Pelanggan (Customer Display)
ALTER TABLE public.transactions 
ADD COLUMN IF NOT EXISTS customer_rating TEXT,
ADD COLUMN IF NOT EXISTS customer_feedback TEXT,
ADD COLUMN IF NOT EXISTS branch_id TEXT;

-- 4. Tambahkan alokasi cabang untuk Pesanan Online
ALTER TABLE public.online_orders 
ADD COLUMN IF NOT EXISTS branch_id TEXT;

-- 5. Tambahkan alokasi cabang untuk Jurnal Akuntansi (CoA)
ALTER TABLE public.journal_entries 
ADD COLUMN IF NOT EXISTS branch_id TEXT;

-- 6. Tambahkan jam operasional untuk Store Settings
ALTER TABLE public.store_settings 
ADD COLUMN IF NOT EXISTS operational_hours JSONB DEFAULT '{"isOpen": true, "openTime": "07:00", "closeTime": "21:00", "closedMessage": "Maaf, toko sedang tutup."}'::jsonb;

-- 7. Tambahkan kolom ongkos kirim pada Transaksi dan Pesanan Online
ALTER TABLE public.transactions
ADD COLUMN IF NOT EXISTS shipping_fee NUMERIC DEFAULT 0;

ALTER TABLE public.online_orders
ADD COLUMN IF NOT EXISTS shipping_fee NUMERIC DEFAULT 0;

-- 8. Tambahkan kolom whatsapp pada ksa_branches
ALTER TABLE public.ksa_branches
ADD COLUMN IF NOT EXISTS whatsapp TEXT;

-- 9. Tambahkan saldo kas kecil (Petty Cash) pada Store Settings
ALTER TABLE public.store_settings
ADD COLUMN IF NOT EXISTS petty_cash_balance NUMERIC DEFAULT 0;

-- 10. Tambahkan Piutang / Kasbon pada ksa_users
ALTER TABLE public.ksa_users
ADD COLUMN IF NOT EXISTS debt_amount NUMERIC DEFAULT 0;

-- 11. Tambahkan titik koordinat dan batas radius untuk Toko
ALTER TABLE public.store_settings
ADD COLUMN IF NOT EXISTS store_location_lat NUMERIC,
ADD COLUMN IF NOT EXISTS store_location_lng NUMERIC,
ADD COLUMN IF NOT EXISTS max_delivery_radius_km NUMERIC DEFAULT 5,
ADD COLUMN IF NOT EXISTS attendance_radius_meters NUMERIC DEFAULT 50;

-- 12. Tambahkan pengaturan program loyalitas Poin
ALTER TABLE public.store_settings
ADD COLUMN IF NOT EXISTS enable_points BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS point_earning_rate NUMERIC DEFAULT 1000,
ADD COLUMN IF NOT EXISTS point_redemption_value NUMERIC DEFAULT 10;

-- 13. Tambahkan kolom yang hilang pada tabel expenses (PENTING: mempengaruhi Laporan Laba Rugi)
ALTER TABLE public.expenses
ADD COLUMN IF NOT EXISTS created_by TEXT,
ADD COLUMN IF NOT EXISTS coa_id TEXT,
ADD COLUMN IF NOT EXISTS kas_account_id TEXT;

-- 14. Tambahkan kolom absensi lengkap pada tabel attendance
ALTER TABLE public.attendance
ADD COLUMN IF NOT EXISTS clock_out_photo_url TEXT,
ADD COLUMN IF NOT EXISTS clock_out_latitude NUMERIC,
ADD COLUMN IF NOT EXISTS clock_out_longitude NUMERIC,
ADD COLUMN IF NOT EXISTS is_revised BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS correction_status TEXT,
ADD COLUMN IF NOT EXISTS correction_reason TEXT,
ADD COLUMN IF NOT EXISTS correction_type TEXT,
ADD COLUMN IF NOT EXISTS requested_clock_in TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS requested_clock_out TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS leave_type TEXT,
ADD COLUMN IF NOT EXISTS reviewed_by TEXT,
ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

-- 15. Tambahkan kolom pengaturan Zakat Infaq, PPOB, dan Password Import pada store_settings (Wajib untuk Import CSV Settings)
ALTER TABLE public.store_settings
ADD COLUMN IF NOT EXISTS enable_charity_zakat BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS charity_zakat_percentage NUMERIC DEFAULT 2.5,
ADD COLUMN IF NOT EXISTS charity_title TEXT DEFAULT 'Kewajiban Zakat Niaga',
ADD COLUMN IF NOT EXISTS charity_description TEXT DEFAULT 'Zakat Kontribusi Sebesar Rp {amount} dari transaksi ini dicadangkan untuk kaum Dhuafa.',
ADD COLUMN IF NOT EXISTS enable_ppob_integration BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS ppob_provider_url TEXT,
ADD COLUMN IF NOT EXISTS ppob_api_key TEXT,
ADD COLUMN IF NOT EXISTS default_ppob_admin_fee NUMERIC DEFAULT 0,
ADD COLUMN IF NOT EXISTS upload_password TEXT,
ADD COLUMN IF NOT EXISTS upload_password_roles TEXT[];

-- Selesai! Script ini aman dijalankan berkali-kali tanpa error.
