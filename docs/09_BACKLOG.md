# 📝 Product Backlog — KSA Mart Syariah

> Daftar fitur, perbaikan, dan technical debt yang direncanakan

**Last Updated:** Juli 2026  
**Status Legend:** 🟢 Done | 🟡 In Progress | 🔵 Planned | ⚪ Wishlist


---

## Hotfixes (September 2026)

| # | Item | Status |
|---|------|--------|
| HF.5 | Perbaikan error toLocaleString di Kasir Riwayat karena data PPOB kosong | 🟢 Done |
| HF.6 | Penambahan kolom target_invoice_nos pada kasbon_payments Supabase | 🟢 Done |
| HF.7 | Konfigurasi bucket Supabase (store-assets) untuk upload banner promo | 🟢 Done |
| HF.8 | Koreksi penyesuaian Kas Kecil (1102) otomatis dengan saldo laci fisik shift terakhir 30 Sep 2026 | 🟢 Done |
| HF.9 | Perbaikan bug Struktur Organisasi (mencegah kemunculan user dummy yang dihapus) & proteksi akun Owner default | 🟢 Done |
| HF.10 | Perbaikan sinkronisasi Absensi (penambahan missing columns di Supabase) dan filter role ADMIN di HR Management | 🟢 Done |

---

## Hotfixes (Agustus 2026)

| # | Item | Status |
|---|------|--------|
| HF.1 | Perbaikan filter Saldo Kas/Bank agar tidak terbaca sebagai Persediaan | 🟢 Done |
| HF.2 | Perbaikan filter Pembayaran Piutang Pelanggan di Neraca | 🟢 Done |
| HF.3 | Sinkronisasi Auto-Correct Nama Owner (Dr. Grandis) dengan Supabase | 🟢 Done |
| HF.4 | Opsi Pembayaran Transfer Bank di Pelunasan Kasbon | 🟢 Done |

---

## EPIC 1: Core POS

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 1.1 | Kasir POS — Cash, QRIS, BSI, Kasbon | P0 | 🟢 | Phase 1 |
| 1.2 | Struk digital + cetak PDF | P0 | 🟢 | Phase 1 |
| 1.3 | Split payment multi-metode | P1 | 🟢 | Phase 2 |
| 1.4 | Void transaksi + approval workflow | P1 | 🟢 | Phase 2 |
| 1.5 | Barcode scan via kamera | P2 | 🔵 | Phase 3 |
| 1.6 | Barcode scanner hardware USB | P2 | ⚪ | Phase 3 |
| 1.7 | Thermal printer integration (ESC/POS) | P2 | ⚪ | Phase 3 |
| 1.8 | E-receipt via WhatsApp API | P2 | ⚪ | Phase 3 |
| 1.9 | Kasir Shift — modal awal, rekap shift | P0 | 🟢 | Phase 2 |
| 1.10 | PPOB — Pulsa, token PLN, PDAM, BPJS | P1 | 🟢 | Phase 2 |

---

## EPIC 2: Inventory Management

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 2.1 | CRUD produk (SKU, harga, stok, foto) | P0 | 🟢 | Phase 1 |
| 2.2 | Multi-unit Pcs/Box dengan dual barcode | P1 | 🟢 | Phase 2 |
| 2.3 | Stock opname + rekonsiliasi | P1 | 🟢 | Phase 2 |
| 2.4 | Purchase Order ke supplier | P1 | 🟢 | Phase 2 |
| 2.5 | Expiry date tracking & alert | P1 | 🟢 | Phase 2 |
| 2.6 | Stok minimum alert & notifikasi | P1 | 🟢 | Phase 2 |
| 2.7 | Stock movement history (IN/OUT/ADJUST) | P1 | 🟢 | Phase 2 |
| 2.8 | Bulk import produk via Excel/CSV | P2 | 🔵 | Phase 3 |
| 2.9 | Foto produk via kamera langsung | P2 | 🟢 | Phase 2 |
| 2.10 | Supplier invoice attachment | P2 | 🟢 | Phase 2 |

---

## EPIC 3: Akuntansi Syariah

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 3.1 | Chart of Accounts (CoA) | P0 | 🟢 | Phase 1 |
| 3.2 | Jurnal umum otomatis + manual | P0 | 🟢 | Phase 1 |
| 3.3 | Neraca (Balance Sheet) | P0 | 🟢 | Phase 1 |
| 3.4 | Laba Rugi (Income Statement) | P0 | 🟢 | Phase 1 |
| 3.5 | Arus Kas (Cash Flow) | P1 | 🟢 | Phase 2 |
| 3.6 | Penutupan buku harian/bulanan | P1 | 🟢 | Phase 2 |
| 3.7 | Export Excel & PDF laporan keuangan | P1 | 🟢 | Phase 2 |
| 3.8 | CoA mapping per produk (salesCoaCode, cogsCoaCode) | P2 | 🟢 | Phase 2 |
| 3.9 | Multi-currency support | P3 | ⚪ | Future |
| 3.10 | Integrasi dengan software akuntansi (Jurnal.id, dll.) | P3 | ⚪ | Future |

---

## EPIC 4: Zakat & ESG

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 4.1 | Kalkulasi zakat mal perdagangan | P0 | 🟢 | Phase 1 |
| 4.2 | ESG Dashboard (Environmental, Social, Governance) | P1 | 🟢 | Phase 2 |
| 4.3 | Distribusi zakat per asnaf | P1 | 🟢 | Phase 2 |
| 4.4 | Zakat kontribusi otomatis per transaksi | P1 | 🟢 | Phase 2 |
| 4.5 | Laporan zakat tahunan (PDF) | P2 | 🔵 | Phase 3 |
| 4.6 | Integrasi BAZNAS/Lembaga Amil Zakat | P3 | ⚪ | Future |

---

## EPIC 5: Customer & E-Commerce

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 5.1 | Portal pelanggan member (login, history) | P0 | 🟢 | Phase 1 |
| 5.2 | Katalog umum (tanpa login, GPS delivery) | P1 | 🟢 | Phase 2 |
| 5.3 | Online ordering + status tracking | P1 | 🟢 | Phase 2 |
| 5.4 | Chat real-time admin ↔ pelanggan | P1 | 🟢 | Phase 2 |
| 5.5 | Loyalty program (poin, reward) | P1 | 🟢 | Phase 2 |
| 5.6 | Push notifications (PWA) | P2 | 🔵 | Phase 3 |
| 5.7 | WhatsApp order integration | P2 | ⚪ | Phase 3 |
| 5.8 | Customer review/rating produk | P3 | ⚪ | Future |
| 5.9 | Delivery tracking real-time | P3 | ⚪ | Future |

---

## EPIC 6: SDM & Operasional

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 6.1 | Staff management + role assignment | P0 | 🟢 | Phase 1 |
| 6.2 | Absensi (clock-in/out + foto + GPS) | P1 | 🟢 | Phase 2 |
| 6.3 | Koreksi absen + approval workflow | P1 | 🟢 | Phase 2 |
| 6.4 | Struktur organisasi koperasi | P2 | 🟢 | Phase 2 |
| 6.5 | Payroll / slip gaji otomatis | P3 | ⚪ | Future |
| 6.6 | Evaluasi kinerja karyawan | P3 | ⚪ | Future |

---

## EPIC 7: Koperasi

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 7.1 | Manajemen anggota koperasi | P1 | 🟢 | Phase 2 |
| 7.2 | Kalkulasi SHU (Sisa Hasil Usaha) | P1 | 🟢 | Phase 2 |
| 7.3 | Pembiayaan koperasi | P2 | 🟢 | Phase 2 |
| 7.4 | Laporan keuangan koperasi | P2 | 🟢 | Phase 2 |
| 7.5 | Simpanan pokok, wajib, sukarela | P2 | 🔵 | Phase 3 |
| 7.6 | RAT (Rapat Anggota Tahunan) digital | P3 | ⚪ | Future |

---

## EPIC 8: Multi-Tenant & Multi-Cabang

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 8.1 | Tenant registration + approval | P1 | 🟢 | Phase 2 |
| 8.2 | Branch management | P1 | 🟢 | Phase 2 |
| 8.3 | Data isolation per tenant | P1 | 🟢 | Phase 2 |
| 8.4 | Cross-branch transfer stok | P2 | ⚪ | Phase 3 |
| 8.5 | Consolidated reporting multi-cabang | P2 | 🔵 | Phase 3 |

---

## EPIC 9: Platform & Infrastructure

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 9.1 | PWA (installable, offline) | P0 | 🟢 | Phase 1 |
| 9.2 | Supabase cloud sync | P0 | 🟢 | Phase 1 |
| 9.3 | Netlify deployment | P0 | 🟢 | Phase 1 |
| 9.4 | Audit trail logging | P0 | 🟢 | Phase 1 |
| 9.5 | Maintenance mode | P1 | 🟢 | Phase 2 |
| 9.6 | Backup/restore JSON | P1 | 🟢 | Phase 2 |
| 9.7 | Notification system | P1 | 🟢 | Phase 2 |
| 9.8 | Error boundary | P1 | 🟢 | Phase 2 |

---

## EPIC 10: Security & Compliance (Roadmap)

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 10.1 | Password hashing (bcrypt/argon2) | P0 | 🔵 | Phase 3 |
| 10.2 | Two-Factor Authentication (2FA) | P1 | 🔵 | Phase 3 |
| 10.3 | Session timeout otomatis | P1 | 🔵 | Phase 3 |
| 10.4 | Rate limiting login | P1 | 🔵 | Phase 3 |
| 10.5 | Supabase Auth (JWT-based) | P1 | 🔵 | Phase 3 |
| 10.6 | Field-level encryption | P2 | ⚪ | Future |
| 10.7 | Penetration testing | P2 | ⚪ | Future |

---

## EPIC 11: AI & Analytics (Roadmap)

| # | Item | Priority | Status | Sprint |
|---|------|----------|--------|--------|
| 11.1 | Gemini AI konten Islami | P2 | 🟢 | Phase 2 |
| 11.2 | AI demand forecasting | P3 | ⚪ | Phase 3 |
| 11.3 | Customer segmentation AI | P3 | ⚪ | Future |
| 11.4 | Smart pricing recommendations | P3 | ⚪ | Future |
| 11.5 | Anomaly detection (fraud) | P3 | ⚪ | Future |

---

## Technical Debt

| # | Item | Priority | Status |
|---|------|----------|--------|
| TD.1 | Pecah `store/index.ts` (95KB) menjadi modular slices | P2 | 🔵 |
| TD.2 | Ganti password plaintext → bcrypt | P0 | 🔵 |
| TD.3 | Unit tests (Jest/Vitest) | P2 | 🔵 |
| TD.4 | E2E tests (Playwright/Cypress) | P2 | ⚪ |
| TD.5 | Code splitting / lazy loading routes | P2 | 🔵 |
| TD.6 | Optimize bundle size (3MB → < 1MB) | P2 | 🔵 |
| TD.7 | Standardisasi error handling | P2 | 🔵 |
| TD.8 | API documentation (OpenAPI/Swagger) | P3 | ⚪ |
| TD.9 | Migrate dari localStorage ke IndexedDB | P3 | ⚪ |
| TD.10 | Storybook untuk component library | P3 | ⚪ |

---

## Sprint Summary

| Phase | Periode | Status | Fitur Utama |
|-------|---------|--------|-------------|
| Phase 1 | Q1-Q2 2026 | 🟢 Done | Core POS, Inventori, Akuntansi dasar, Zakat, Portal member |
| Phase 2 | Q2-Q3 2026 | 🟢 Done | Multi-cabang, PPOB, Loyalty, Koperasi, SDM, ESG |
| Phase 3 | Q3-Q4 2026 | 🔵 Planned | Security hardening, Mobile app, API integrations |
| Future | 2027+ | ⚪ Wishlist | AI advanced, Multi-currency, Marketplace |

---

*KSA Mart Syariah — Halal. Amanah. Berkah. 🕌✨*
