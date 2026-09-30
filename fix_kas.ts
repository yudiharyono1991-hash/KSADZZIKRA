import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';

dotenv.config();

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing Supabase credentials in .env");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

async function fixKas() {
  const tenantId = 'tenant_default'; // Default tenant in KSA Mart
  const dateStr = new Date().toISOString();
  const refId = `KOREKSI_${Date.now()}`;
  const amount = 53826020; // 56.084.520 - 2.258.500
  const createdBy = 'System Koreksi';

  const entries = [
    {
      id: `jrn_${Date.now()}_1`,
      tenant_id: tenantId,
      date: dateStr,
      account: '9999', // Akun Selisih / Suspense (atau ganti sesuai kode beban lain-lain)
      description: 'Koreksi Otomatis Penyesuaian Saldo Sistem Kas Fisik (Tutup Shift 30 Sep 2026)',
      debit: amount,
      credit: 0,
      reference_id: refId,
      reference_type: 'MANUAL',
      created_by: createdBy
    },
    {
      id: `jrn_${Date.now()}_2`,
      tenant_id: tenantId,
      date: dateStr,
      account: '1102', // Kas Kecil
      description: 'Koreksi Otomatis Penyesuaian Saldo Sistem Kas Fisik (Tutup Shift 30 Sep 2026)',
      debit: 0,
      credit: amount,
      reference_id: refId,
      reference_type: 'MANUAL',
      created_by: createdBy
    }
  ];

  console.log("Menyimpan entri jurnal koreksi...", entries);

  const { data, error } = await supabase.from('journal_entries').upsert(entries);

  if (error) {
    console.error("Gagal melakukan koreksi:", error.message);
  } else {
    console.log("Koreksi berhasil disimpan ke database Supabase!");
    console.log("Silakan muat ulang (refresh) halaman Jurnal Umum di browser Anda.");
  }
}

fixKas();
