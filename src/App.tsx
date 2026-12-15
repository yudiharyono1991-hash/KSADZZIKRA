import React, { useEffect, Suspense, lazy } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import MainLayout from './components/Layout/MainLayout';
import ErrorBoundary from './components/ErrorBoundary';
import LoginPage from './pages/LoginPage';
import { useAppStore } from './store';
import { isSupabaseConfigured, subscribeToTable } from './lib/supabase';
const LandingPage = lazy(() => import('./pages/LandingPage'));
const KasirPOS = lazy(() => import('./pages/KasirPOS'));
const InventoryPage = lazy(() => import('./pages/InventoryPage'));
const TrendPage = lazy(() => import('./pages/TrendPage'));
const SalesReportPage = lazy(() => import('./pages/SalesReportPage'));
const JurnalUmumPage = lazy(() => import('./pages/JurnalUmumPage'));
const ArusKasPage = lazy(() => import('./pages/ArusKasPage'));
const ZakatPage = lazy(() => import('./pages/ZakatPage'));
const AuditLogPage = lazy(() => import('./pages/AuditLogPage'));
const NeracaRugiPage = lazy(() => import('./pages/NeracaRugiPage'));
const AdminManagementPage = lazy(() => import('./pages/AdminManagementPage'));
const PurchaseOrderPage = lazy(() => import('./pages/PurchaseOrderPage'));
const BranchManagementPage = lazy(() => import('./pages/BranchManagementPage'));
const KasirRiwayatPage = lazy(() => import('./pages/KasirRiwayatPage'));
const KasirShiftPage = lazy(() => import('./pages/KasirShiftPage'));
const CustomerManagementPage = lazy(() => import('./pages/CustomerManagementPage'));
const SupplierManagementPage = lazy(() => import('./pages/SupplierManagementPage'));
const PromoManagementPage = lazy(() => import('./pages/PromoManagementPage'));
const StaffManagementPage = lazy(() => import('./pages/StaffManagementPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const StockOpnamePage = lazy(() => import('./pages/StockOpnamePage'));
const StrukturOrganisasiPage = lazy(() => import('./pages/StrukturOrganisasiPage'));
const BannerManagementPage = lazy(() => import('./pages/BannerManagementPage'));
const CustomerPortal = lazy(() => import('./pages/CustomerPortal'));
const OnlineOrdersPage = lazy(() => import('./pages/OnlineOrdersPage'));
const QuranPage = lazy(() => import('./pages/QuranPage'));
const JadwalShalatPage = lazy(() => import('./pages/JadwalShalatPage'));
const ArtikelIslamiPage = lazy(() => import('./pages/ArtikelIslamiPage'));
const BukuPanduanPage = lazy(() => import('./pages/BukuPanduanPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const KatalogUmumPage = lazy(() => import('./pages/KatalogUmumPage'));
const CoAPage = lazy(() => import('./pages/CoAPage'));
const BeritaPusatPage = lazy(() => import('./pages/BeritaPusatPage'));
const LoyaltyProgramPage = lazy(() => import('./pages/LoyaltyProgramPage'));
const PPOBInventoryPage = lazy(() => import('./pages/PPOBInventoryPage'));
const PromoProdukPage = lazy(() => import('./pages/PromoProdukPage'));
const CustomerDisplayPage = lazy(() => import('./pages/CustomerDisplayPage'));
const KasbonRekapPage = lazy(() => import('./pages/KasbonRekapPage'));
const BukuBesarPage = lazy(() => import('./pages/BukuBesarPage'));

// Komponen pembungkus untuk route yang membutuhkan otentikasi
const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const currentUser = useAppStore(state => state.currentUser);
  const maintenanceMode = useAppStore(state => state.settings?.maintenanceMode);
  
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }
  
  if (currentUser.role === 'PELANGGAN') {
    return <Navigate to="/member" replace />;
  }
  if (maintenanceMode && currentUser.role !== 'OWNER' && currentUser.role !== 'SUPERADMIN') {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col justify-center items-center text-white p-6 text-center">
        <div className="w-16 h-16 bg-rose-500 rounded-full flex items-center justify-center mb-6">
          <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <h1 className="text-3xl font-black mb-2">Mode Pemeliharaan</h1>
        <p className="text-slate-400 max-w-md mx-auto mb-8 leading-relaxed">
          Sistem saat ini sedang dalam perbaikan atau rekonsiliasi data oleh Owner. Anda telah diputus secara otomatis untuk mencegah inkonsistensi transaksi. Silakan hubungi Owner.
        </p>
        <button 
          onClick={() => {
            localStorage.removeItem('ksa_current_user');
            window.location.href = '/';
          }}
          className="bg-indigo-600 hover:bg-indigo-700 font-bold py-3 px-8 rounded-xl"
        >
          Kembali ke Beranda
        </button>
      </div>
    );
  }
  
  return <MainLayout>{children}</MainLayout>;
};

export default function App() {
  const initializeStore = useAppStore(state => state.initializeStore);
  const fetchProducts = useAppStore(state => state.fetchProducts);
  const fetchStoreSettings = useAppStore(state => state.fetchStoreSettings);
  const fetchOnlineOrders = useAppStore(state => state.fetchOnlineOrders);
  const isLoading = useAppStore(state => state.isLoading);
  const isDarkMode = useAppStore(state => state.isDarkMode);

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  useEffect(() => {
    const initApp = async () => {
      try {
        const isCatalogOnly = window.location.hash.includes('/katalog') || !localStorage.getItem('ksa_current_user');
        await initializeStore({ catalogOnly: isCatalogOnly, showLoading: !isCatalogOnly });

        // Backup Reminder Logic (H-3)
        if (!isCatalogOnly) {
          const today = new Date();
          const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
          const currentDay = today.getDate();
          if (currentDay >= lastDayOfMonth - 3 && currentDay <= lastDayOfMonth) {
            const hasSeenReminder = localStorage.getItem(`ksa_backup_reminder_${today.getFullYear()}_${today.getMonth()}`);
            if (!hasSeenReminder) {
              const { addNotification } = useAppStore.getState();
              addNotification({
                title: 'Pengingat Backup Data',
                message: `Menjelang akhir bulan (${lastDayOfMonth - currentDay} hari lagi). Segera lakukan Backup Data Toko (Export Laporan/Database) agar data bulan ini aman.`,
                type: 'WARNING',
                targetRole: ['OWNER', 'ADMIN', 'SUPERADMIN', 'MANAGER']
              });
              localStorage.setItem(`ksa_backup_reminder_${today.getFullYear()}_${today.getMonth()}`, 'true');
            }
          }
        }

        // Avoid triggering a full bulk background sync immediately on every page load.
        // Background sync is still available manually from settings when the user wants to
        // push offline changes to Supabase without blocking startup.
      } catch (err) {
        console.error('App initialization error:', err);
      }
    };

    initApp();

    // Register realtime subscriptions to refresh store when remote changes occur
    let unsubscribers: Array<() => void> = [];
    let productsTimeoutId: any = null;
    let settingsTimeoutId: any = null;
    let ordersTimeoutId: any = null;
    let generalTimeoutId: any = null;

    const triggerGeneralSync = (tableName: string) => {
      console.log(`[Realtime] ${tableName} updated, scheduling sync...`);
      if (generalTimeoutId) clearTimeout(generalTimeoutId);
      generalTimeoutId = setTimeout(() => {
        initializeStore({ showLoading: false }).catch(e => console.warn(`Realtime general sync error from ${tableName}:`, e));
      }, 4000);
    };

    if (isSupabaseConfigured) {
      try {
        unsubscribers.push(subscribeToTable('products', () => {
          console.log('[Realtime] Products updated');
          if (productsTimeoutId) clearTimeout(productsTimeoutId);
          productsTimeoutId = setTimeout(() => {
            fetchProducts().catch(e => console.warn('Realtime products sync error:', e));
          }, 3000);
        }));
        unsubscribers.push(subscribeToTable('store_settings', () => {
          console.log('[Realtime] Settings updated');
          if (settingsTimeoutId) clearTimeout(settingsTimeoutId);
          settingsTimeoutId = setTimeout(() => {
            fetchStoreSettings().catch(e => console.warn('Realtime settings sync error:', e));
          }, 3000);
        }));
        unsubscribers.push(subscribeToTable('online_orders', () => {
          console.log('[Realtime] Orders updated');
          if (ordersTimeoutId) clearTimeout(ordersTimeoutId);
          ordersTimeoutId = setTimeout(() => {
            fetchOnlineOrders().catch(e => console.warn('Realtime orders sync error:', e));
          }, 3000);
        }));

        // Subscribe to other tables for general sync
        const generalTables = [
          'transactions', 'expenses', 'journal_entries', 'ksa_users', 
          'ksa_branches', 'purchase_orders', 'suppliers', 'closings',
          'zakat_records', 'zakat_distributions', 'product_categories', 'customers'
        ];
        generalTables.forEach(table => {
          unsubscribers.push(subscribeToTable(table, () => triggerGeneralSync(table)));
        });
      } catch (e) {
        console.warn('Realtime subscription setup failed:', e);
      }
    }

    return () => {
      unsubscribers.forEach(unsub => {
        try { unsub(); } catch (e) {}
      });
      if (productsTimeoutId) clearTimeout(productsTimeoutId);
      if (settingsTimeoutId) clearTimeout(settingsTimeoutId);
      if (ordersTimeoutId) clearTimeout(ordersTimeoutId);
    };
  }, [initializeStore, fetchProducts, fetchStoreSettings, fetchOnlineOrders]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-green-950 flex flex-col justify-center items-center text-white">
        <div className="w-12 h-12 border-4 border-amber-400 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-xs font-mono tracking-wider font-semibold">Menyiapkan Sistem KSA Mart...</p>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <HashRouter>
        <Suspense fallback={
          <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex flex-col justify-center items-center text-slate-800 dark:text-slate-200">
            <div className="w-10 h-10 border-4 border-amber-500 border-t-transparent rounded-full animate-spin mb-4"></div>
            <p className="text-sm font-bold opacity-70">Memuat Halaman...</p>
          </div>
        }>
          <Routes>
            {/* Public Routes */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/katalog" element={<KatalogUmumPage />} />
          <Route path="/member" element={<CustomerPortal />} />
          <Route path="/quran" element={<QuranPage />} />
          <Route path="/jadwal-shalat" element={<JadwalShalatPage />} />
          <Route path="/artikel-islami" element={<ArtikelIslamiPage />} />
          
          <Route path="/berita" element={<BeritaPusatPage />} />
          <Route path="/customer-display" element={<CustomerDisplayPage />} />
          
          {/* Protected Navigation Routes with MainLayout (Admin/Cashier) */}
          <Route path="/kasir" element={<ProtectedRoute><KasirPOS /></ProtectedRoute>} />
          <Route path="/absen" element={<ProtectedRoute><KasirShiftPage /></ProtectedRoute>} />
          <Route path="/kasir-riwayat" element={<ProtectedRoute><KasirRiwayatPage /></ProtectedRoute>} />
          <Route path="/inventory" element={<ProtectedRoute><InventoryPage /></ProtectedRoute>} />
          <Route path="/inventory-ppob" element={<ProtectedRoute><PPOBInventoryPage /></ProtectedRoute>} />
          <Route path="/trend" element={<ProtectedRoute><TrendPage /></ProtectedRoute>} />
          <Route path="/laporan-penjualan" element={<ProtectedRoute><SalesReportPage /></ProtectedRoute>} />
          <Route path="/jurnal-umum" element={<ProtectedRoute><JurnalUmumPage /></ProtectedRoute>} />
          <Route path="/buku-besar" element={<ProtectedRoute><BukuBesarPage /></ProtectedRoute>} />
          <Route path="/coa" element={<ProtectedRoute><CoAPage /></ProtectedRoute>} />
          <Route path="/arus-kas" element={<ProtectedRoute><ArusKasPage /></ProtectedRoute>} />
          <Route path="/neraca-rugi" element={<ProtectedRoute><NeracaRugiPage /></ProtectedRoute>} />
          <Route path="/zakat" element={<ProtectedRoute><ZakatPage /></ProtectedRoute>} />
          <Route path="/audit-log" element={<ProtectedRoute><AuditLogPage /></ProtectedRoute>} />
          <Route path="/admin-management" element={<ProtectedRoute><AdminManagementPage /></ProtectedRoute>} />
          <Route path="/loyalty" element={<ProtectedRoute><LoyaltyProgramPage /></ProtectedRoute>} />
          <Route path="/cabang" element={<ProtectedRoute><BranchManagementPage /></ProtectedRoute>} />
          <Route path="/purchase-order" element={<ProtectedRoute><PurchaseOrderPage /></ProtectedRoute>} />
          <Route path="/customers" element={<ProtectedRoute><CustomerManagementPage /></ProtectedRoute>} />
          <Route path="/kasbon-rekap" element={<ProtectedRoute><KasbonRekapPage /></ProtectedRoute>} />
          <Route path="/online-orders" element={<ProtectedRoute><OnlineOrdersPage /></ProtectedRoute>} />
          <Route path="/suppliers" element={<ProtectedRoute><SupplierManagementPage /></ProtectedRoute>} />
          <Route path="/promos" element={<ProtectedRoute><PromoManagementPage /></ProtectedRoute>} />
          <Route path="/promo-produk" element={<ProtectedRoute><PromoProdukPage /></ProtectedRoute>} />
          <Route path="/stock-opname" element={<ProtectedRoute><StockOpnamePage /></ProtectedRoute>} />
          <Route path="/staff" element={<ProtectedRoute><StaffManagementPage /></ProtectedRoute>} />
          <Route path="/struktur-organisasi" element={<ProtectedRoute><StrukturOrganisasiPage /></ProtectedRoute>} />
          <Route path="/banners" element={<ProtectedRoute><BannerManagementPage /></ProtectedRoute>} />
          <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
          
          {/* Berita Koperasi */}
          <Route path="/berita-koperasi" element={
            <ProtectedRoute>
              <BeritaPusatPage />
            </ProtectedRoute>
          } />

          {/* Buku Panduan */}
          <Route path="/buku-panduan" element={<ProtectedRoute><BukuPanduanPage /></ProtectedRoute>} />
          
          {/* Fallback Catch-all Route */}
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </HashRouter>
    </ErrorBoundary>
  );
}
