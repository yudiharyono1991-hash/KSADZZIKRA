import { create } from 'zustand';
import { Product, CartItem, Transaction, AuditLog, ZakatCalculation, ZakatDistribution, CurrentUser, Expense, ClosingRecord, ShiftClosingRecord, UserRole, UserAccount, PurchaseOrder, JournalEntry, JournalSourceType, Branch, Customer, Supplier, Promo, Banner, Attendance, StoreSettings, StockMovement, OnlineOrder, ChatMessage, CoaAccount } from '../types';
import { supabaseService, isSupabaseConfigured, uploadImageToStorage } from '../lib/supabase';
import LZString from 'lz-string';

// Worker flags to avoid concurrent processors across calls
let imageWorkerRunning = false;
let forceSyncRunning = false;

function dataUrlToFile(dataUrl: string, filename = 'image.jpg') {
  const arr = dataUrl.split(',');
  const mimeMatch = arr[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], filename, { type: mime });
}

const parseStorageData = (dataStr: string | null) => {
  if (!dataStr) return null;
  try {
    if (dataStr.startsWith('[') || dataStr.startsWith('{') || dataStr === 'null' || dataStr === 'true' || dataStr === 'false' || !Number.isNaN(Number(dataStr))) {
      return JSON.parse(dataStr);
    }
    const decompressed = LZString.decompressFromUTF16(dataStr);
    if (decompressed) {
      return JSON.parse(decompressed);
    }
    return JSON.parse(dataStr);
  } catch (e) {
    return null;
  }
};

const getStorage = (key: string, tenantId?: string) => {
  try {
    let tid = tenantId;
    if (!tid) {
      const userStr = localStorage.getItem('ksa_current_user');
      if (userStr) {
        try { tid = JSON.parse(userStr).tenantId || 'tenant_default'; } catch (e) { tid = 'tenant_default'; }
      }
    }
    if (!tid) {
      tid = 'tenant_default';
    }

    if (tid) {
      const scopedKey = `${key}__${tid}`;
      const scoped = localStorage.getItem(scopedKey);
      if (scoped) return parseStorageData(scoped);
    }

    const saved = localStorage.getItem(key);
    if (saved) return parseStorageData(saved);
  } catch (err) { }
  return null;
};

const saveStorage = (key: string, data: any, tenantId?: string) => {
  try {
    let tid = tenantId;
    if (!tid) {
      const userStr = localStorage.getItem('ksa_current_user');
      if (userStr) {
        try { tid = JSON.parse(userStr).tenantId || 'tenant_default'; } catch (e) { tid = 'tenant_default'; }
      }
    }
    if (!tid) {
      tid = 'tenant_default';
    }

    const storageKey = tid ? `${key}__${tid}` : key;
    const dataStr = JSON.stringify(data);
    
    // Jangan kompres key esensial yang mungkin dibaca manual di tempat lain
    const skipCompress = key === 'ksa_current_user' || key === 'ksa_tenants' || key === 'ksa_dark_mode';
    const finalStr = skipCompress ? dataStr : LZString.compressToUTF16(dataStr);

    localStorage.setItem(storageKey, finalStr);
  } catch (e: any) {
    console.error(`Gagal menyimpan data lokal (${key}):`, e);
    if (e.name === 'QuotaExceededError') {
      try {
        // Auto-cleanup data tidak penting
        localStorage.removeItem('ksa_audit_logs');
        localStorage.removeItem('ksa_audit_logs__tenant_default');
        localStorage.removeItem('ksa_chat_messages');
        localStorage.removeItem('ksa_chat_messages__tenant_default');
        
        // Retry
        let tid = tenantId || 'tenant_default';
        const storageKey = tid ? `${key}__${tid}` : key;
        const dataStr = JSON.stringify(data);
        const finalStr = (key === 'ksa_current_user' || key === 'ksa_tenants' || key === 'ksa_dark_mode') ? dataStr : LZString.compressToUTF16(dataStr);
        localStorage.setItem(storageKey, finalStr);
      } catch (retryError) {
        alert('Penyimpanan lokal penuh (Quota Exceeded). Silakan bersihkan riwayat atau hubungi developer.');
      }
    }
  }
};

const chunkArray = <T,>(array: T[], chunkSize: number): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += chunkSize) {
    chunks.push(array.slice(i, i + chunkSize));
  }
  return chunks;
};

const runSupabaseTask = async <T>(label: string, task: () => Promise<T>, onSuccess: (result: T) => void, timeoutMs = 60000) => {
  try {
    const result = await new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      task()
        .then((value) => {
          clearTimeout(timer);
          resolve(value);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });

    if (result !== undefined && result !== null) {
      onSuccess(result);
    }
  } catch (err) {
    console.warn(`[Supabase] ${label} failed:`, err);
  }
};

interface AppState {
  isDarkMode: boolean;
  toggleDarkMode: () => void;
  tenants: import('../types').Tenant[];
  registerTenant: (tenant: Omit<import('../types').Tenant, 'id' | 'status' | 'createdAt'>) => void;
  approveTenant: (tenantId: string) => void;
  loadTenantData: (tenantId: string) => void;
  syncFromSupabase: () => Promise<void>;

  products: Product[];
  cart: CartItem[];
  lastTransactionId: string | null;
  customerCart: CartItem[]; // Khusus portal pelanggan
  transactions: Transaction[];
  onlineOrders: OnlineOrder[];
  chatMessages: ChatMessage[];
  auditLogs: AuditLog[];
  zakatRecords: ZakatCalculation[];
  zakatDistributions: ZakatDistribution[];
  currentUser: CurrentUser | null;
  isLoading: boolean;

  // Custom accounting features
  expenses: Expense[];
  closings: ClosingRecord[];
  shiftClosings: ShiftClosingRecord[];
  users: UserAccount[];
  purchaseOrders: PurchaseOrder[];
  journalEntries: JournalEntry[];
  branches: Branch[];
  categories: string[];
  addCategory: (category: string) => void;
  removeCategory: (category: string) => void;
  setCategories: (categories: string[]) => void;
  customers: Customer[];
  suppliers: Supplier[];
  promos: Promo[];
  banners: Banner[];
  attendances: Attendance[];
  imageQueue: string[];
  enqueueImageGeneration: (productId: string) => void;
  processImageQueue: () => Promise<void>;

  // Phase 2 features
  settings: StoreSettings;
  stockMovements: StockMovement[];
  activeBranchId: string;
  notifications: import('../types').AppNotification[];

  // Settings
  updateSettings: (settings: Partial<StoreSettings>) => void;

  // Stock Movement & Opname
  addStockMovement: (movement: Omit<StockMovement, 'id' | 'date' | 'userId'>) => void;
  opnameRequests: import('../types').StockOpnameRequest[];
  requestStockOpname: (data: Omit<import('../types').StockOpnameRequest, 'id' | 'status' | 'requestDate'>) => void;
  reviewStockOpname: (id: string, isApproved: boolean, approvalReason: string, approverName: string) => void;
  kasbonPayments: import('../types').KasbonPaymentRecord[];
  addKasbonPayment: (payment: Omit<import('../types').KasbonPaymentRecord, 'id' | 'paymentDate'>) => void;

  // Branch Filter
  setActiveBranchId: (branchId: string) => void;

  // Void
  requestVoidTransaction: (txId: string, reason: string) => void;
  approveVoidTransaction: (txId: string, isApproved: boolean) => void;

  // Notifications
  addNotification: (notif: Omit<import('../types').AppNotification, 'id' | 'createdAt' | 'isRead' | 'tenantId'>) => void;
  markNotificationAsRead: (id: string) => void;

  // Branch Actions
  addBranch: (branch: Omit<Branch, 'id' | 'createdAt'>) => void;
  updateBranch: (id: string, updates: Partial<Branch>) => void;
  deleteBranch: (id: string) => void;

  // CRM & Supplier
  addCustomer: (customer: Omit<Customer, 'id' | 'createdAt'> & { id?: string }) => void;
  updateCustomer: (id: string, updates: Partial<Customer>) => void;
  deleteCustomer: (id: string) => void;
  addSupplier: (supplier: Omit<Supplier, 'id' | 'createdAt'>) => void;
  updateSupplier: (id: string, updates: Partial<Supplier>) => void;
  deleteSupplier: (id: string) => void;

  // Promos
  setPromos: (promos: Promo[]) => void;
  addPromo: (promo: Promo) => void;
  updatePromo: (promo: Promo) => void;
  deletePromo: (id: string) => void;

  // Banners
  setBanners: (banners: Banner[]) => void;
  addBanner: (banner: Banner) => void;
  updateBanner: (banner: Banner) => void;
  deleteBanner: (id: string) => void;

  // Attendance
  setAttendances: (attendances: Attendance[]) => void;
  clockIn: (userId: string, userName: string, photoUrl?: string, latitude?: number, longitude?: number) => void;
  clockOut: (attendanceId: string, photoUrl?: string, latitude?: number, longitude?: number) => void;

  // Auth Actions
  login: (username: string, password: string) => Promise<'SUCCESS' | 'PENDING' | 'INVALID'>;
  logout: () => void;
  registerUser: (user: Omit<UserAccount, 'id' | 'createdAt' | 'isActive' | 'isApproved'>) => boolean;
  updateUser: (id: string, updates: Partial<UserAccount>) => void;
  deleteUser: (id: string) => void;
  approveUser: (id: string, approverName: string) => void;
  rejectUser: (id: string) => void;

  // PO & Journal Actions
  addPurchaseOrder: (po: Omit<PurchaseOrder, 'id'>) => void;
  updatePurchaseOrder: (id: string, updates: Partial<PurchaseOrder>) => void;
  addJournalEntry: (entry: Omit<JournalEntry, 'id'>) => void;
  addJournalEntries: (entries: Omit<JournalEntry, 'id'>[]) => void;
  deleteJournalEntryByRef: (refId: string) => void;

  // Cart Actions (Admin)
  addToCart: (product: Product, isBox?: boolean, targetNumber?: string) => void;
  removeFromCart: (productId: string, isBox?: boolean) => void;
  updateCartQuantity: (productId: string, quantity: number, isBox?: boolean) => void;
  clearCart: () => void;

  // Customer Portal Actions
  addToCustomerCart: (product: Product) => void;
  removeFromCustomerCart: (productId: string) => void;
  updateCustomerCartQuantity: (productId: string, quantity: number) => void;
  clearCustomerCart: () => void;
  submitOnlineOrder: (customerId: string, customerName: string, customerPhone: string, notes: string, customerAddress?: string, paymentCode?: string, distanceKm?: number, branchId?: string) => void;
  updateOrderStatus: (orderId: string, status: OnlineOrder['status']) => void;
  sendChatMessage: (orderId: string, senderId: string, senderName: string, text: string) => void;
  processOnlineOrderPayment: (orderId: string, paymentMethod: 'CASH' | 'QRIS_SHARIAH' | 'TRANSFER_BSI') => void;

  // Transaction Actions
  checkout: (options: {
    paymentMethod: 'CASH' | 'QRIS_SHARIAH' | 'TRANSFER_BSI' | 'KASBON' | 'EWALLET' | 'BANK_LAIN';
    amountPaid: number;
    shippingFee?: number;
    customerId?: string;
    promoId?: string;
    pointsToRedeem?: number;
    splitPayments?: { method: 'CASH' | 'QRIS_SHARIAH' | 'TRANSFER_BSI' | 'EWALLET' | 'BANK_LAIN'; amount: number }[];
    infaqContribution?: number;
  }) => Transaction | null;

  // Product/Stock actions
  addProduct: (product: Omit<Product, 'id'>) => void;
  addProductsBulk: (newProds: Omit<Product, 'id'>[]) => void;
  updateProduct: (product: Product) => void;
  deleteProduct: (id: string) => void;
  clearProducts: () => void;
  adjustStock: (productId: string, amount: number) => void;

  // Zakat Actions
  addZakatRecord: (record: Omit<ZakatCalculation, 'id' | 'timestamp'>) => void;
  addZakatDistribution: (dist: Omit<ZakatDistribution, 'id' | 'timestamp'>) => void;

  // Expenses & Closing Actions
  addExpense: (expense: Omit<Expense, 'id' | 'createdBy'>) => void;
  updateExpense: (id: string, updates: Partial<Expense>) => void;
  deleteExpense: (id: string) => void;
  getCalculatedPettyCash: () => number;
  addPettyCashDeposit: (amount: number, description: string) => void;
  addClosing: (closing: Omit<ClosingRecord, 'id' | 'timestamp' | 'createdBy'>) => void;
  addShiftClosing: (closing: Omit<ShiftClosingRecord, 'id' | 'tenantId' | 'createdAt'>) => Promise<ShiftClosingRecord | null>;
  clearAllData: () => void;

  // Attendance Correction Actions
  requestAttendanceCorrection: (attendanceId: string, correctionType: 'CLOCK_IN' | 'CLOCK_OUT' | 'BOTH', reason: string, requestedClockIn?: string, requestedClockOut?: string) => void;
  reviewAttendanceCorrection: (attendanceId: string, approved: boolean) => void;

  // System Log API
  addLog: (action: string, category: AuditLog['category'], details: string) => void;
  deleteAuditLogs: (startDateStr: string, endDateStr: string) => Promise<void>;

  // Supabase Initial Sync
  isFullAccountingLoaded: boolean;
  pettyCashSnapshot: number | null;
  initializeStore: (options?: { showLoading?: boolean; catalogOnly?: boolean }) => Promise<void>;
  ensureFullAccountingLoaded: () => Promise<void>;
  fetchProducts: () => Promise<void>;
  fetchPromos: () => Promise<void>;
  fetchBanners: () => Promise<void>;
  fetchStoreSettings: () => Promise<void>;
  fetchOnlineOrders: () => Promise<void>;
  fetchAuditLogs: () => Promise<void>;
  applyRealtimeEvent: (table: string, payload: any) => void;
  forceSyncAllToCloud: () => Promise<void>;

  // CoA Actions
  coaList: CoaAccount[];
  addCoaAccount: (account: Omit<CoaAccount, 'id'>) => void;
  addCoaAccountsBulk: (accounts: Omit<CoaAccount, 'id'>[]) => void;
  updateCoaAccount: (account: CoaAccount) => void;
  deleteCoaAccount: (id: string) => void;
  clearCoaList: () => void;
  // Feedback Actions
  updateTransactionFeedback: (id: string, rating: 'PUAS' | 'TIDAK_PUAS', feedback?: string) => void;
}

const DEFAULT_COA: CoaAccount[] = [
  // 1000 - ASET
  { id: 'coa_1000', tenantId: 'tenant_default', code: '1000', name: 'ASET', category: 'ASSET', isActive: true },
  { id: 'coa_1100', tenantId: 'tenant_default', code: '1100', name: 'Aset Lancar', category: 'ASSET', isActive: true },
  { id: 'coa_1101', tenantId: 'tenant_default', code: '1101', name: 'Kas', category: 'ASSET', isActive: true },
  { id: 'coa_1102', tenantId: 'tenant_default', code: '1102', name: 'Kas Kecil', category: 'ASSET', isActive: true },
  { id: 'coa_1103', tenantId: 'tenant_default', code: '1103', name: 'Bank Syariah Indonesia (BSI)', category: 'ASSET', isActive: true },
  { id: 'coa_1104', tenantId: 'tenant_default', code: '1104', name: 'Bank Syariah Lainnya', category: 'ASSET', isActive: true },
  { id: 'coa_1020', tenantId: 'tenant_default', code: '1020', name: 'QRIS Syariah Dana', category: 'ASSET', isActive: true },
  { id: 'coa_1030', tenantId: 'tenant_default', code: '1030', name: 'Piutang Kasbon Pelanggan', category: 'ASSET', isActive: true },
  { id: 'coa_1105', tenantId: 'tenant_default', code: '1105', name: 'Piutang Murabahah', category: 'ASSET', isActive: true },
  { id: 'coa_1106', tenantId: 'tenant_default', code: '1106', name: 'Piutang Ijarah', category: 'ASSET', isActive: true },
  { id: 'coa_1107', tenantId: 'tenant_default', code: '1107', name: 'Piutang Qardh', category: 'ASSET', isActive: true },
  { id: 'coa_1108', tenantId: 'tenant_default', code: '1108', name: 'Cadangan Kerugian Piutang', category: 'ASSET', isActive: true },
  { id: 'coa_1109', tenantId: 'tenant_default', code: '1109', name: 'Persediaan Barang Murabahah', category: 'ASSET', isActive: true },
  { id: 'coa_1110', tenantId: 'tenant_default', code: '1110', name: 'Persediaan Unit Toko', category: 'ASSET', isActive: true },
  { id: 'coa_1111', tenantId: 'tenant_default', code: '1111', name: 'Persediaan Konsinyasi', category: 'ASSET', isActive: true },
  { id: 'coa_1112', tenantId: 'tenant_default', code: '1112', name: 'Saldo Dana & Digital PPOB', category: 'ASSET', isActive: true },
  { id: 'coa_1113', tenantId: 'tenant_default', code: '1113', name: 'Biaya Dibayar Dimuka', category: 'ASSET', isActive: true },
  { id: 'coa_1117', tenantId: 'tenant_default', code: '1117', name: 'Saldo Dana Dokuku', category: 'ASSET', isActive: true },
  { id: 'coa_1200', tenantId: 'tenant_default', code: '1200', name: 'Aset Tidak Lancar', category: 'ASSET', isActive: true },
  { id: 'coa_1201', tenantId: 'tenant_default', code: '1201', name: 'Tanah', category: 'ASSET', isActive: true },
  { id: 'coa_1202', tenantId: 'tenant_default', code: '1202', name: 'Bangunan', category: 'ASSET', isActive: true },
  { id: 'coa_1203', tenantId: 'tenant_default', code: '1203', name: 'Kendaraan', category: 'ASSET', isActive: true },
  { id: 'coa_1204', tenantId: 'tenant_default', code: '1204', name: 'Peralatan Usaha', category: 'ASSET', isActive: true },
  { id: 'coa_1205', tenantId: 'tenant_default', code: '1205', name: 'Peralatan Kantor', category: 'ASSET', isActive: true },
  { id: 'coa_1206', tenantId: 'tenant_default', code: '1206', name: 'Akumulasi Penyusutan Bangunan', category: 'ASSET', isActive: true },
  { id: 'coa_1207', tenantId: 'tenant_default', code: '1207', name: 'Akumulasi Penyusutan Kendaraan', category: 'ASSET', isActive: true },
  { id: 'coa_1208', tenantId: 'tenant_default', code: '1208', name: 'Akumulasi Penyusutan Peralatan', category: 'ASSET', isActive: true },
  { id: 'coa_1209', tenantId: 'tenant_default', code: '1209', name: 'Aset Tak Berwujud', category: 'ASSET', isActive: true },

  // 2000 - LIABILITAS
  { id: 'coa_2000', tenantId: 'tenant_default', code: '2000', name: 'LIABILITAS', category: 'LIABILITY', isActive: true },
  { id: 'coa_2100', tenantId: 'tenant_default', code: '2100', name: 'Liabilitas Jangka Pendek', category: 'LIABILITY', isActive: true },
  { id: 'coa_2101', tenantId: 'tenant_default', code: '2101', name: 'Utang Usaha', category: 'LIABILITY', isActive: true },
  { id: 'coa_2102', tenantId: 'tenant_default', code: '2102', name: 'Utang Bagi Hasil', category: 'LIABILITY', isActive: true },
  { id: 'coa_2103', tenantId: 'tenant_default', code: '2103', name: 'Utang Gaji', category: 'LIABILITY', isActive: true },
  { id: 'coa_2104', tenantId: 'tenant_default', code: '2104', name: 'Utang Pajak', category: 'LIABILITY', isActive: true },
  { id: 'coa_2105', tenantId: 'tenant_default', code: '2105', name: 'Utang Listrik & Operasional', category: 'LIABILITY', isActive: true },
  { id: 'coa_2106', tenantId: 'tenant_default', code: '2106', name: 'Titipan IPL', category: 'LIABILITY', isActive: true },
  { id: 'coa_2107', tenantId: 'tenant_default', code: '2107', name: 'Simpanan Titipan', category: 'LIABILITY', isActive: true },
  { id: 'coa_2108', tenantId: 'tenant_default', code: '2108', name: 'Dana Zakat Terhutang', category: 'LIABILITY', isActive: true },
  { id: 'coa_2109', tenantId: 'tenant_default', code: '2109', name: 'Dana Infaq Sedekah', category: 'LIABILITY', isActive: true },
  { id: 'coa_2110', tenantId: 'tenant_default', code: '2110', name: 'Angsuran Pembiayaan', category: 'LIABILITY', isActive: true },
  { id: 'coa_2200', tenantId: 'tenant_default', code: '2200', name: 'Liabilitas Jangka Panjang', category: 'LIABILITY', isActive: true },
  { id: 'coa_2201', tenantId: 'tenant_default', code: '2201', name: 'Simpanan Berjangka Panjang', category: 'LIABILITY', isActive: true },
  { id: 'coa_2202', tenantId: 'tenant_default', code: '2202', name: 'Pembiayaan Bank', category: 'LIABILITY', isActive: true },
  { id: 'coa_2203', tenantId: 'tenant_default', code: '2203', name: 'Utang Jangka Panjang Lainnya', category: 'LIABILITY', isActive: true },

  // 3000 - EKUITAS
  { id: 'coa_3000', tenantId: 'tenant_default', code: '3000', name: 'EKUITAS', category: 'EQUITY', isActive: true },
  { id: 'coa_3100', tenantId: 'tenant_default', code: '3100', name: 'Modal Anggota / Modal Awal', category: 'EQUITY', isActive: true },
  { id: 'coa_3101', tenantId: 'tenant_default', code: '3101', name: 'Simpanan Pokok', category: 'EQUITY', isActive: true },
  { id: 'coa_3102', tenantId: 'tenant_default', code: '3102', name: 'Simpanan Wajib', category: 'EQUITY', isActive: true },
  { id: 'coa_3103', tenantId: 'tenant_default', code: '3103', name: 'Simpanan Sukarela', category: 'EQUITY', isActive: true },
  { id: 'coa_3104', tenantId: 'tenant_default', code: '3104', name: 'Simpanan Berjangka Ekuitas', category: 'EQUITY', isActive: true },
  { id: 'coa_3105', tenantId: 'tenant_default', code: '3105', name: 'Tabungan Anggota', category: 'EQUITY', isActive: true },
  { id: 'coa_3200', tenantId: 'tenant_default', code: '3200', name: 'Cadangan', category: 'EQUITY', isActive: true },
  { id: 'coa_3201', tenantId: 'tenant_default', code: '3201', name: 'Cadangan Umum', category: 'EQUITY', isActive: true },
  { id: 'coa_3202', tenantId: 'tenant_default', code: '3202', name: 'SHU Tahun Berjalan', category: 'EQUITY', isActive: true },
  { id: 'coa_3203', tenantId: 'tenant_default', code: '3203', name: 'SHU Belum Dibagi', category: 'EQUITY', isActive: true },
  { id: 'coa_3204', tenantId: 'tenant_default', code: '3204', name: 'Dana Pengembang Usaha', category: 'EQUITY', isActive: true },
  { id: 'coa_3205', tenantId: 'tenant_default', code: '3205', name: 'Dana Pengawas', category: 'EQUITY', isActive: true },
  { id: 'coa_3206', tenantId: 'tenant_default', code: '3206', name: 'Dana Pendidikan', category: 'EQUITY', isActive: true },
  { id: 'coa_3207', tenantId: 'tenant_default', code: '3207', name: 'Dana Sosial', category: 'EQUITY', isActive: true },
  { id: 'coa_3208', tenantId: 'tenant_default', code: '3208', name: 'Dana Pengurus', category: 'EQUITY', isActive: true },

  // 4000 - PENDAPATAN
  { id: 'coa_4000', tenantId: 'tenant_default', code: '4000', name: 'PENDAPATAN', category: 'REVENUE', isActive: true },
  { id: 'coa_4100', tenantId: 'tenant_default', code: '4100', name: 'Pendapatan Pembiayaan', category: 'REVENUE', isActive: true },
  { id: 'coa_4101', tenantId: 'tenant_default', code: '4101', name: 'Margin Murabahah', category: 'REVENUE', isActive: true },
  { id: 'coa_4102', tenantId: 'tenant_default', code: '4102', name: 'Pendapatan Ijarah', category: 'REVENUE', isActive: true },
  { id: 'coa_4103', tenantId: 'tenant_default', code: '4103', name: 'Bagi Hasil Mudharabah', category: 'REVENUE', isActive: true },
  { id: 'coa_4104', tenantId: 'tenant_default', code: '4104', name: 'Bagi Hasil Musyarakah', category: 'REVENUE', isActive: true },
  { id: 'coa_4105', tenantId: 'tenant_default', code: '4105', name: 'Pendapatan Administrasi', category: 'REVENUE', isActive: true },
  { id: 'coa_4200', tenantId: 'tenant_default', code: '4200', name: 'Pendapatan Unit Usaha', category: 'REVENUE', isActive: true },
  { id: 'coa_4201', tenantId: 'tenant_default', code: '4201', name: 'Penjualan Barang Toko', category: 'REVENUE', isActive: true },
  { id: 'coa_4202', tenantId: 'tenant_default', code: '4202', name: 'Pendapatan Jasa Printing', category: 'REVENUE', isActive: true },
  { id: 'coa_4203', tenantId: 'tenant_default', code: '4203', name: 'Pendapatan Sewa', category: 'REVENUE', isActive: true },
  { id: 'coa_4204', tenantId: 'tenant_default', code: '4204', name: 'Pendapatan Layanan PPOB', category: 'REVENUE', isActive: true },
  { id: 'coa_4300', tenantId: 'tenant_default', code: '4300', name: 'Pendapatan Non Operasional', category: 'REVENUE', isActive: true },
  { id: 'coa_4301', tenantId: 'tenant_default', code: '4301', name: 'Pendapatan Infaq Sedekah', category: 'REVENUE', isActive: true },
  { id: 'coa_4303', tenantId: 'tenant_default', code: '4303', name: 'Keuntungan Pelepasan Aset', category: 'REVENUE', isActive: true },
  { id: 'coa_4902', tenantId: 'tenant_default', code: '4902', name: 'Pendapatan Lain-lain', category: 'REVENUE', isActive: true },

  // 5000 - BEBAN
  { id: 'coa_5000', tenantId: 'tenant_default', code: '5000', name: 'BEBAN', category: 'EXPENSE', isActive: true },
  { id: 'coa_5001', tenantId: 'tenant_default', code: '5001', name: 'Harga Pokok Penjualan (HPP)', category: 'EXPENSE', isActive: true },
  { id: 'coa_5100', tenantId: 'tenant_default', code: '5100', name: 'Beban SDM', category: 'EXPENSE', isActive: true },
  { id: 'coa_5101', tenantId: 'tenant_default', code: '5101', name: 'Gaji Karyawan', category: 'EXPENSE', isActive: true },
  { id: 'coa_5102', tenantId: 'tenant_default', code: '5102', name: 'Tunjangan & Bonus Staf', category: 'EXPENSE', isActive: true },
  { id: 'coa_5103', tenantId: 'tenant_default', code: '5103', name: 'Honor Pengurus', category: 'EXPENSE', isActive: true },
  { id: 'coa_5104', tenantId: 'tenant_default', code: '5104', name: 'Honor Pengawas', category: 'EXPENSE', isActive: true },
  { id: 'coa_5105', tenantId: 'tenant_default', code: '5105', name: 'BPJS dan Ketenagakerjaan', category: 'EXPENSE', isActive: true },
  { id: 'coa_5200', tenantId: 'tenant_default', code: '5200', name: 'Beban Kantor', category: 'EXPENSE', isActive: true },
  { id: 'coa_5201', tenantId: 'tenant_default', code: '5201', name: 'ATK', category: 'EXPENSE', isActive: true },
  { id: 'coa_5202', tenantId: 'tenant_default', code: '5202', name: 'Listrik', category: 'EXPENSE', isActive: true },
  { id: 'coa_5203', tenantId: 'tenant_default', code: '5203', name: 'Air', category: 'EXPENSE', isActive: true },
  { id: 'coa_5204', tenantId: 'tenant_default', code: '5204', name: 'Telepon dan Internet', category: 'EXPENSE', isActive: true },
  { id: 'coa_5205', tenantId: 'tenant_default', code: '5205', name: 'Transport', category: 'EXPENSE', isActive: true },
  { id: 'coa_5206', tenantId: 'tenant_default', code: '5206', name: 'Konsumsi', category: 'EXPENSE', isActive: true },
  { id: 'coa_5207', tenantId: 'tenant_default', code: '5207', name: 'Pemeliharaan Inventaris', category: 'EXPENSE', isActive: true },
  { id: 'coa_5208', tenantId: 'tenant_default', code: '5208', name: 'Pemeliharaan Bangunan', category: 'EXPENSE', isActive: true },
  { id: 'coa_5300', tenantId: 'tenant_default', code: '5300', name: 'Beban Penyusutan', category: 'EXPENSE', isActive: true },
  { id: 'coa_5301', tenantId: 'tenant_default', code: '5301', name: 'Penyusutan Bangunan', category: 'EXPENSE', isActive: true },
  { id: 'coa_5302', tenantId: 'tenant_default', code: '5302', name: 'Penyusutan Kendaraan', category: 'EXPENSE', isActive: true },
  { id: 'coa_5303', tenantId: 'tenant_default', code: '5303', name: 'Penyusutan Peralatan', category: 'EXPENSE', isActive: true },
  { id: 'coa_5400', tenantId: 'tenant_default', code: '5400', name: 'Beban Operasional Lainnya', category: 'EXPENSE', isActive: true },
  { id: 'coa_5401', tenantId: 'tenant_default', code: '5401', name: 'Beban Pemasaran', category: 'EXPENSE', isActive: true },
  { id: 'coa_5402', tenantId: 'tenant_default', code: '5402', name: 'Beban Profesional / Audit', category: 'EXPENSE', isActive: true },
  { id: 'coa_5403', tenantId: 'tenant_default', code: '5403', name: 'Beban Asuransi', category: 'EXPENSE', isActive: true },
  { id: 'coa_5404', tenantId: 'tenant_default', code: '5404', name: 'Beban RAT', category: 'EXPENSE', isActive: true },
  { id: 'coa_5405', tenantId: 'tenant_default', code: '5405', name: 'Beban ZIS', category: 'EXPENSE', isActive: true },
  { id: 'coa_5406', tenantId: 'tenant_default', code: '5406', name: 'Kerugian Piutang Tak Tertagih', category: 'EXPENSE', isActive: true }
];

const getSavedCoaList = (): CoaAccount[] => {
  const saved = getStorage('ksa_coa_list');
  let parsed = (saved && Array.isArray(saved) && saved.length > 0) ? (saved as CoaAccount[]) : [...DEFAULT_COA];
  let changed = false;

  // Hapus duplikat kode legacy yang ber-strip (misal: 1-1020, 1-1030) agar tidak ganda
  const cleanParsed = parsed.filter(c => {
    if (c.code === '1-1020' && parsed.some(x => x.code === '1020')) return false;
    if (c.code === '1-1030' && parsed.some(x => x.code === '1030')) return false;
    return true;
  });

  if (cleanParsed.length !== parsed.length) {
    parsed = cleanParsed;
    changed = true;
  }

  // Automatically sync all DEFAULT_COA accounts
  DEFAULT_COA.forEach(defaultAcc => {
    const existingIdx = parsed.findIndex(c => c.code === defaultAcc.code);
    if (existingIdx === -1) {
      parsed.push(defaultAcc);
      changed = true;
    } else {
      if (parsed[existingIdx].name !== defaultAcc.name || parsed[existingIdx].category !== defaultAcc.category) {
        parsed[existingIdx] = { ...parsed[existingIdx], name: defaultAcc.name, category: defaultAcc.category };
        changed = true;
      }
    }
  });

  // Persist immediately so it shows up in CoA list
  if (changed) {
    try { localStorage.setItem('ksa_coa_list', JSON.stringify(parsed)); } catch (e) {}
  }

  return parsed;
};

const DEFAULT_PRODUCTS: Product[] = [];

const DEFAULT_TRANSACTIONS: Transaction[] = [];

const DEFAULT_AUDIT_LOGS: AuditLog[] = [];

const DEFAULT_ZAKAT_RECORDS: ZakatCalculation[] = [];

const DEFAULT_ZAKAT_DISTRIBUTIONS: ZakatDistribution[] = [];

const getSavedUsers = (): UserAccount[] => {
  const saved = getStorage('ksa_users');
  if (saved) {
    try {
      return saved as any[];
    } catch (e) { }
  }
  return [
    { id: 'usr_0', tenantId: '', name: 'Platform Admin', username: 'superadmin.platform', password: 'superadmin123!', role: 'SUPERADMIN', createdAt: new Date().toISOString(), isActive: true, isApproved: true },
    { id: 'usr_1', tenantId: 'tenant_default', name: 'Kasir KSA Mart', username: 'kasir.ksamart', password: 'kasir123!', role: 'CASHIER', createdAt: new Date().toISOString(), isActive: true, isApproved: true },
    { id: 'usr_2', tenantId: 'tenant_default', name: 'Admin KSA Mart', username: 'admin.ksamart', password: 'admin123!', role: 'ADMIN', createdAt: new Date().toISOString(), isActive: true, isApproved: true },
    { id: 'usr_3', tenantId: 'tenant_default', name: 'Dr. Grandis Imama Hendra, S.E.I., M.Sc (Acc), SAS.', username: 'owner', password: 'owner123', role: 'OWNER', createdAt: new Date().toISOString(), isActive: true, isApproved: true },
    { id: 'usr_4', tenantId: 'tenant_default', name: 'Pelanggan Demo', username: 'pelanggan1', password: 'password123', role: 'PELANGGAN', createdAt: new Date().toISOString(), isActive: true, isApproved: true }
  ];
};

const getSavedPurchaseOrders = (): PurchaseOrder[] => {
  const saved = getStorage('ksa_purchase_orders');
  if (saved) { try { return saved as PurchaseOrder[]; } catch (e) { } }
  return [];
};

const getSavedJournalEntries = (): JournalEntry[] => {
  const saved = getStorage('ksa_journal_entries');
  if (saved) {
    try {
      const entries = saved as JournalEntry[];
      let changed = false;
      entries.forEach(e => {
        if (e.account === 'KAS') { e.account = '1101'; changed = true; }
        if (e.account === 'BEBAN') { e.account = '5400'; changed = true; }
        if (e.account === '1-1000') { e.account = '1101'; changed = true; }
        if (e.account === '1-1010') { e.account = '1103'; changed = true; }
        if (e.account === '1-1040') { e.account = '1110'; changed = true; }
        if (e.account === '5-2020') { e.account = '5400'; changed = true; }
        if (e.account === '5-2000') { e.account = '5101'; changed = true; }
        if (e.account === '1-1030') { e.account = '1107'; changed = true; }
        if (e.account === '2-1000') { e.account = '2106'; changed = true; }
        if (e.account === '3-1000') { e.account = '3103'; changed = true; }
        
        if (e.account?.startsWith('1-1000')) { e.account = '1101 - Kas'; changed = true; }
        if (e.account?.startsWith('1-1010')) { e.account = '1103 - Bank Syariah Indonesia'; changed = true; }
        if (e.account?.startsWith('1-1040')) { e.account = '1110 - Persediaan Unit Toko'; changed = true; }
        if (e.account?.startsWith('5-2020')) { e.account = '5400 - Beban Operasional Lain'; changed = true; }
        if (e.account?.startsWith('5-2000')) { e.account = '5101 - Beban Gaji'; changed = true; }
        if (e.account?.startsWith('1-1030')) { e.account = '1107 - Piutang Qardh'; changed = true; }
        if (e.account?.startsWith('2-1000')) { e.account = '2106 - Titipan IPL'; changed = true; }
        if (e.account?.startsWith('3-1000')) { e.account = '3103 - Simpanan Sukarela'; changed = true; }

        // Auto-correct Kas Kecil journals that were mistakenly saved to 1101
        if (e.referenceType === 'AUTO_BEBAN' && e.account?.startsWith('1101') && e.description?.includes('Kas Kecil:')) {
          e.account = '1102';
          changed = true;
        }

        // Consolidate all legacy 1101 cash journals to 1102 (Kas Kecil) as store uses Kas Kecil for all drawer operations
        if (e.referenceType === 'AUTO_TRANSAKSI' && (e.account?.startsWith('1101') || e.account === 'KAS' || e.account === '1-1000') && (e.description?.includes('Penjualan') || e.description?.includes('CASH'))) {
          e.account = '1102';
          changed = true;
        }
      });
      if (changed) localStorage.setItem('ksa_journal_entries', JSON.stringify(entries));
      return entries;
    } catch (e) { }
  }
  return [];
};

const getSavedExpenses = (): Expense[] => {
  const saved = getStorage('ksa_expenses');
  if (saved) {
    try {
      const expenses = saved as Expense[];
      let changed = false;
      expenses.forEach(e => {
        if (e.kasAccountId === '1-1000') { e.kasAccountId = '1101'; changed = true; }
        if (e.kasAccountId === '1-1010') { e.kasAccountId = '1103'; changed = true; }
        
        // CoaId Migrations
        if (e.coaId === '1-1000') { e.coaId = '1101'; changed = true; }
        if (e.coaId === '1-1010') { e.coaId = '1103'; changed = true; }
        if (e.coaId === '1-1040') { e.coaId = '1110'; changed = true; }
        if (e.coaId === '5-2020') { e.coaId = '5400'; changed = true; }
        if (e.coaId === '5-2000') { e.coaId = '5101'; changed = true; }
        if (e.coaId === '1-1030') { e.coaId = '1107'; changed = true; }
        if (e.coaId === '2-1000') { e.coaId = '2106'; changed = true; }
        if (e.coaId === '3-1000') { e.coaId = '3103'; changed = true; }
        
        // Auto-correct Kas Kecil expenses that were mistakenly saved to 1101
        if (e.description?.startsWith('Kas Kecil:') && (!e.kasAccountId || e.kasAccountId === '1101' || e.kasAccountId === '1-1000')) {
          e.kasAccountId = '1102';
          changed = true;
        }
      });
      if (changed) localStorage.setItem('ksa_expenses', JSON.stringify(expenses));
      return expenses;
    } catch {
      return [];
    }
  }
  return [];
};

const getSavedClosings = (): ClosingRecord[] => {
  const saved = getStorage('ksa_closings');
  if (saved) { try { return saved as ClosingRecord[]; } catch (e) { } }
  return [];
};

const getSavedShiftClosings = (): ShiftClosingRecord[] => {
  const saved = getStorage('ksa_shift_closings');
  if (saved && Array.isArray(saved)) { return saved as ShiftClosingRecord[]; }
  return [];
};

const getSavedProducts = (): Product[] => {
  const saved = getStorage('ksa_products');
  if (saved) {
    try {
      const parsed = saved as any[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as Product[];
    } catch (e) { }
  }
  return DEFAULT_PRODUCTS;
};

const getSavedTransactions = (): Transaction[] => {
  const saved = getStorage('ksa_transactions');
  if (saved) {
    try {
      let parsed = saved as any[];
      if (Array.isArray(parsed)) {
        let changed = false;
        parsed = parsed.map(tx => {
          if (tx.invoiceNo && tx.invoiceNo.startsWith('INV-20260607-') && tx.timestamp) {
            const txDate = new Date(tx.timestamp);
            const yyyy = txDate.getFullYear();
            const mm = String(txDate.getMonth() + 1).padStart(2, '0');
            const dd = String(txDate.getDate()).padStart(2, '0');
            const correctDateStr = `${yyyy}${mm}${dd}`;
            if (correctDateStr !== '20260607') {
              const suffix = tx.invoiceNo.split('-')[2];
              tx.invoiceNo = `INV-${correctDateStr}-${suffix}`;
              changed = true;
            }
          }
          return tx;
        });
        if (changed) {
          localStorage.setItem('ksa_transactions', JSON.stringify(parsed));
        }
        return parsed as Transaction[];
      }
    } catch (e) { }
  }
  return DEFAULT_TRANSACTIONS;
};

const getSavedAuditLogs = (): AuditLog[] => {
  const saved = getStorage('ksa_audit_logs');
  if (saved) {
    try {
      const parsed = saved as any[];
      if (Array.isArray(parsed)) return parsed as AuditLog[];
    } catch (e) { }
  }
  return DEFAULT_AUDIT_LOGS;
};

const getSavedZakatRecords = (): ZakatCalculation[] => {
  const saved = getStorage('ksa_zakat_records');
  if (saved) {
    try {
      const parsed = saved as any[];
      if (Array.isArray(parsed)) return parsed as ZakatCalculation[];
    } catch (e) { }
  }
  return DEFAULT_ZAKAT_RECORDS;
};

const getSavedZakatDistributions = (): ZakatDistribution[] => {
  const saved = getStorage('ksa_zakat_distributions');
  if (saved) {
    try {
      const parsed = saved as any[];
      if (Array.isArray(parsed)) return parsed as ZakatDistribution[];
    } catch (e) { }
  }
  return DEFAULT_ZAKAT_DISTRIBUTIONS;
};

const getSavedBranches = (): Branch[] => {
  const saved = getStorage('ksa_branches');
  if (saved) { try { const parsed = saved as any[]; if (Array.isArray(parsed)) return parsed as Branch[]; } catch (e) { } }
  return [
    { id: 'br_1', tenantId: 'tenant_default', name: 'KSA Mart Pusat', address: 'Koperasi Syariah ADZ-ZIKRA', phone: '08123456789', whatsapp: '628123456789', isActive: true, createdAt: new Date().toISOString() }
  ];
};

const getSavedCategories = (tenantId?: string): string[] => {
  const saved = getStorage('ksa_product_categories', tenantId);
  if (saved) {
    try {
      const parsed = saved as any[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Auto-fix: if the cache contains objects instead of strings, purge it
        if (typeof parsed[0] === 'object' && parsed[0] !== null) {
          localStorage.removeItem('ksa_product_categories');
          return ['Sembako', 'Fresh Food', 'Minuman', 'Kebutuhan Rumah', 'Alat Listrik', 'Perkakas', 'Bahan Bangunan', 'Alat Tulis & Kantor', 'Elektronik', 'Pakaian', 'Kesehatan', 'Mainan', 'Lainnya'];
        }
        
        const dummyList = ['Sembako', 'Fresh Food', 'Minuman', 'Kebutuhan Rumah', 'Alat Listrik', 'Perkakas', 'Bahan Bangunan', 'Alat Tulis & Kantor', 'Elektronik', 'Pakaian', 'Kesehatan', 'Mainan', 'Lainnya'];
        const filtered = parsed
          .map((item) => String(item).trim())
          .filter((item) => item.length > 0 && !dummyList.includes(item));
        return filtered;
      }
    } catch (e) { }
  }
  return [];
};

const getSavedCustomers = (): Customer[] => {
  const saved = getStorage('ksa_customers');
  if (saved) { try { return saved as Customer[]; } catch (e) { } }
  return [];
};

const getSavedSuppliers = (): Supplier[] => {
  const saved = getStorage('ksa_suppliers');
  if (saved) { try { return saved as Supplier[]; } catch (e) { } }
  return [];
};

const getSavedPromos = (): Promo[] => {
  const saved = getStorage('ksa_promos');
  if (saved) { try { return saved as Promo[]; } catch (e) { } }
  return [];
};

const getSavedBanners = (): Banner[] => {
  const saved = getStorage('ksa_banners');
  if (saved) { try { return saved as Banner[]; } catch (e) { } }
  return [];
};

const getSavedAttendances = (): Attendance[] => {
  const saved = getStorage('ksa_attendances');
  if (saved) { try { return saved as Attendance[]; } catch (e) { } }
  return [];
};

const getSavedSettings = (): StoreSettings => {
  const saved = getStorage('ksa_settings');
  if (saved) { try { return saved as StoreSettings; } catch (e) { } }
  return {
    tenantId: 'tenant_default',
    isTaxEnabled: false,
    taxRate: 11,
    ownerBankName: 'BSI (Bank Syariah Indonesia)',
    ownerBankAccount: '7182938495',
    qrisEnabled: true,
    businessType: 'KOPERASI',
    ownerWhatsapp: '085881893650',
    maxDeliveryRadiusKm: 5
  };
};

const getSavedStockMovements = (): StockMovement[] => {
  const saved = getStorage('ksa_stock_movements');
  if (saved) { try { return saved as StockMovement[]; } catch (e) { } }
  return [];
};

const getSavedOnlineOrders = (): OnlineOrder[] => {
  const saved = getStorage('ksa_online_orders');
  if (saved) { try { return saved as OnlineOrder[]; } catch (e) { } }
  return [];
};

const getSavedChatMessages = (): ChatMessage[] => {
  const saved = getStorage('ksa_chat_messages');
  if (saved) { try { return saved as ChatMessage[]; } catch (e) { } }
  return [];
};

export const useAppStore = create<AppState>((set, get) => ({
  isDarkMode: localStorage.getItem('ksa_dark_mode') === 'true',
  toggleDarkMode: () => {
    const newVal = !get().isDarkMode;
    set({ isDarkMode: newVal });
    localStorage.setItem('ksa_dark_mode', String(newVal));
  },
  tenants: (() => {
    const saved = localStorage.getItem('ksa_tenants');
    const parsed = saved ? JSON.parse(saved) : [];

    // Force update owner name in default tenant for Dr. Grandis
    const withUpdatedOwner = parsed.map((t: any) => {
      if (t.id === 'tenant_default') {
        return { ...t, ownerName: 'Dr. Grandis Imama Hendra, S.E.I., M.Sc (Acc), SAS.' };
      }
      return t;
    });

    // Ensure default tenant always exists for demo data
    if (!withUpdatedOwner.find((t: any) => t.id === 'tenant_default')) {
      const defaultTenant = {
        id: 'tenant_default',
        name: 'KSA Mart Syariah',
        ownerName: 'Dr. Grandis Imama Hendra, S.E.I., M.Sc (Acc), SAS.',
        email: 'owner.23kk',
        phone: '081234567890',
        address: 'Jl. Contoh No.1, Jakarta',
        businessType: 'KOPERASI' as const,
        status: 'ACTIVE' as const,
        createdAt: new Date().toISOString()
      };
      withUpdatedOwner.unshift(defaultTenant);
      localStorage.setItem('ksa_tenants', JSON.stringify(withUpdatedOwner));
    }
    return withUpdatedOwner;
  })(),
  products: getStorage('ksa_products') || [],
  cart: getStorage('ksa_cart') || [],
  lastTransactionId: getStorage('ksa_last_transaction') || null,
  customerCart: [],
  transactions: getSavedTransactions(),
  onlineOrders: getSavedOnlineOrders(),
  chatMessages: getSavedChatMessages(),
  auditLogs: getSavedAuditLogs(),
  zakatRecords: getSavedZakatRecords(),
  zakatDistributions: getSavedZakatDistributions(),
  currentUser: (() => {
    const saved = localStorage.getItem('ksa_current_user');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.role === 'OWNER' || parsed.username === 'owner' || parsed.name?.toLowerCase().includes('koperasi')) {
          parsed.name = 'Dr. Grandis Imama Hendra, S.E.I., M.Sc (Acc), SAS.';
          localStorage.setItem('ksa_current_user', JSON.stringify(parsed));
        }
        return {
          ...parsed,
          tenantId: parsed.tenantId || 'tenant_default'
        };
      } catch (e) { }
    }
    return null;
  })(),
  isLoading: false,
  isFullAccountingLoaded: false,
  pettyCashSnapshot: null,
  expenses: getSavedExpenses(),
  closings: getSavedClosings(),
  shiftClosings: getSavedShiftClosings(),
  users: getSavedUsers(),
  purchaseOrders: getSavedPurchaseOrders(),
  journalEntries: getSavedJournalEntries(),
  branches: getSavedBranches(),
  categories: (() => {
    const savedUser = localStorage.getItem('ksa_current_user');
    let tenantId = 'tenant_default';
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        tenantId = parsed.tenantId || tenantId;
      } catch (e) { }
    }
    return getSavedCategories(tenantId);
  })(),
  addCategory: (category: string) => {
    if (!category || typeof category !== 'string') return;
    const normalized = category.trim();
    if (!normalized) return;
    const rawCategories = get().categories;
    const currentCategories = Array.isArray(rawCategories) ? rawCategories : [];
    
    // Defensively handle cases where categories might be objects due to Supabase sync
    const nextCategories = Array.from(new Set([
      ...currentCategories.map((c: any) => {
        if (!c) return '';
        if (typeof c === 'object') return (c.name || '').toString().trim();
        return String(c).trim();
      }).filter(c => c.length > 0),
      normalized
    ]));
    set({ categories: nextCategories });
    saveStorage('ksa_product_categories', nextCategories, get().currentUser?.tenantId);
  },
  removeCategory: (category: string) => {
    if (!category || typeof category !== 'string') return;
    const normalized = category.trim();
    const rawCategories = get().categories;
    const currentCategories = Array.isArray(rawCategories) ? rawCategories : [];
    const nextCategories = currentCategories
      .map((c: any) => {
        if (!c) return '';
        if (typeof c === 'object') return (c.name || '').toString().trim();
        return String(c).trim();
      })
      .filter((c) => c !== normalized && c.length > 0);
    set({ categories: nextCategories });
    saveStorage('ksa_product_categories', nextCategories, get().currentUser?.tenantId);
  },
  setCategories: (categories: any[]) => {
    const safeCategories = Array.isArray(categories) ? categories : [];
    const nextCategories = Array.from(new Set(
      safeCategories
        .map((c: any) => {
          if (!c) return '';
          if (typeof c === 'object') return (c.name || '').toString().trim();
          return String(c).trim();
        })
        .filter((c) => c.length > 0)
    ));
    set({ categories: nextCategories });
    saveStorage('ksa_product_categories', nextCategories, get().currentUser?.tenantId);
  },
  customers: getSavedCustomers(),
  suppliers: getSavedSuppliers(),
  promos: getSavedPromos(),
  banners: getSavedBanners(),
  attendances: getSavedAttendances(),
  settings: getStorage('ksa_settings', undefined) || {
    tenantId: 'tenant_default',
    isTaxEnabled: true,
    taxRate: 11,
    qrisEnabled: true,
    qrisImageUrl: '',
    storeName: 'KSA Mart Syariah',
    businessType: 'UMUM',
    maintenanceMode: false,
    minimumCashBalance: 1000000,
    zakatRate: 2.5,
    autoApproveTransactions: false,
  },
  stockMovements: getStorage('ksa_stock_movements', undefined) || [],
  opnameRequests: getStorage('ksa_stock_opname_requests', undefined) || [],
  kasbonPayments: getStorage('ksa_kasbon_payments', undefined) || [],
  activeBranchId: '', // Default to global view initially
  notifications: getStorage('ksa_notifications', undefined) || [],
  coaList: getSavedCoaList(),

  // Cross-tab sync: update in-memory state when localStorage changes in other tabs
  // This allows uploads/imports in one tab to reflect in other open tabs without full reload.
  // We attach listener once when store is created.
  // Note: guard for browser environment
  ...(typeof window !== 'undefined' ? (() => {
    try {
      window.addEventListener('storage', (e: StorageEvent) => {
        try {
          if (!e.key) return;
          const tenant = get().currentUser?.tenantId;
          const keysToSync = ['ksa_settings', 'ksa_products', 'ksa_customers', 'ksa_coa_list', 'ksa_transactions', 'ksa_users', 'ksa_product_categories', 'ksa_cart', 'ksa_last_transaction', 'ksa_journal_entries', 'ksa_expenses', 'ksa_zakat_records'];
          for (const k of keysToSync) {
            if (e.key === k || (tenant && e.key === `${k}__${tenant}`)) {
              const parsed = e.newValue ? JSON.parse(e.newValue) : (k === 'ksa_last_transaction' ? null : []);
              if (k === 'ksa_settings') set({ settings: parsed });
              if (k === 'ksa_products') set({ products: parsed });
              if (k === 'ksa_customers') set({ customers: parsed });
              if (k === 'ksa_coa_list') set({ coaList: parsed });
              if (k === 'ksa_transactions') set({ transactions: parsed });
              if (k === 'ksa_users') set({ users: parsed });
              if (k === 'ksa_product_categories') set({ categories: parsed });
              if (k === 'ksa_cart') set({ cart: parsed });
              if (k === 'ksa_last_transaction') set({ lastTransactionId: parsed });
              if (k === 'ksa_journal_entries') set({ journalEntries: parsed });
              if (k === 'ksa_expenses') set({ expenses: parsed });
              if (k === 'ksa_zakat_records') set({ zakatRecords: parsed });
            }
          }
        } catch (err) { }
      });
    } catch (e) { }
    return {} as any;
  })() : {}),

  // Branch implementations
  setActiveBranchId: (branchId) => set({ activeBranchId: branchId }),

  // CoA Actions
  addCoaAccount: (accountData) => {
    const { currentUser } = get();
    const newAccount: CoaAccount = {
      ...accountData,
      id: `coa_${Date.now()}`,
      tenantId: currentUser?.tenantId || 'tenant_default',
      isActive: true
    };
    const updated = [...get().coaList, newAccount];
    set({ coaList: updated });
    saveStorage('ksa_coa_list', updated);
    get().addLog('COA_ADD', 'FINANCE', `Menambah akun CoA baru: ${newAccount.code} - ${newAccount.name}`);

    if (isSupabaseConfigured) {
      supabaseService.saveCoaAccount(newAccount);
    }
  },

  addCoaAccountsBulk: (accounts) => {
    const { currentUser } = get();
    const startId = Date.now();
    const newAccounts = accounts.map((acc, idx) => ({
      ...acc,
      id: `coa_${startId}_${idx}`,
      tenantId: currentUser?.tenantId || 'tenant_default',
      isActive: acc.isActive ?? true
    }));
    const updated = [...get().coaList, ...newAccounts];
    set({ coaList: updated });
    saveStorage('ksa_coa_list', updated);
    get().addLog('COA_IMPORT', 'FINANCE', `Mengimpor ${newAccounts.length} akun CoA baru`);

    if (isSupabaseConfigured) {
      (supabaseService as any).saveCoaAccountsBulk(newAccounts);
    }
  },

  updateCoaAccount: (updatedAccount) => {
    const { currentUser } = get();
    const updated = get().coaList.map(c => c.id === updatedAccount.id ? updatedAccount : c);
    set({ coaList: updated });
    saveStorage('ksa_coa_list', updated);
    get().addLog('COA_UPDATE', 'FINANCE', `Mengubah akun CoA: ${updatedAccount.code} - ${updatedAccount.name}`);

    if (isSupabaseConfigured) {
      supabaseService.saveCoaAccount(updatedAccount);
    }
  },

  clearCoaList: () => {
    set({ coaList: [] });
    saveStorage('ksa_coa_list', [], get().currentUser?.tenantId);
  },

  deleteCoaAccount: (id) => {
    const account = get().coaList.find(c => c.id === id);
    if (!account) return;
    const updated = get().coaList.filter(c => c.id !== id);
    set({ coaList: updated });
    saveStorage('ksa_coa_list', updated);
    get().addLog('COA_DELETE', 'FINANCE', `Menghapus akun CoA permanen: ${account.code} - ${account.name}`);

    if (isSupabaseConfigured) {
      supabaseService.deleteCoaAccount(id);
    }
  },

  // Settings
  updateSettings: (updates) => {
    const updated = { ...get().settings, ...updates };
    set({ settings: updated });
    saveStorage('ksa_settings', updated, get().currentUser?.tenantId);
    get().addLog('SETTINGS_UPDATE', 'SYSTEM', 'Update pengaturan toko (Pajak)');

    if (isSupabaseConfigured) {
      supabaseService.saveStoreSettings(updated);
    }
  },

  // Stock Opname Approvals
  requestStockOpname: (data) => {
    const newRequest: import('../types').StockOpnameRequest = {
      ...data,
      id: `so_${Date.now()}`,
      status: 'PENDING',
      requestDate: new Date().toISOString()
    };
    const updated = [newRequest, ...get().opnameRequests];
    set({ opnameRequests: updated });
    saveStorage('ksa_stock_opname_requests', updated, get().currentUser?.tenantId);
    get().addLog('STOCK_OPNAME_REQ', 'INVENTORY', `Pengajuan Opname: ${data.productName} dari ${data.systemStock} ke ${data.physicalStock}. Oleh: ${data.requestedBy}`);
    get().addNotification({
      title: 'Pengajuan Penyesuaian Stok Opname',
      message: `${data.requestedBy} mengajukan penyesuaian stok untuk barang ${data.productName} sejumlah selisih ${data.variance} item.`,
      type: 'APPROVAL',
      targetRole: ['MANAGER', 'OWNER', 'SUPERADMIN'],
      link: '/stock-opname'
    });
  },
  reviewStockOpname: (id, isApproved, approvalReason, approverName) => {
    const requests = get().opnameRequests;
    const reqIndex = requests.findIndex(r => r.id === id);
    if (reqIndex === -1) return;
    
    const request = requests[reqIndex];
    const updatedRequest: import('../types').StockOpnameRequest = {
      ...request,
      status: isApproved ? 'APPROVED' : 'REJECTED',
      approvalReason,
      approvedBy: approverName,
      approvalDate: new Date().toISOString()
    };
    
    const updated = [...requests];
    updated[reqIndex] = updatedRequest;
    
    set({ opnameRequests: updated });
    saveStorage('ksa_stock_opname_requests', updated, get().currentUser?.tenantId);
    
    if (isApproved) {
      // Execute the stock adjustment
      const prod = get().products.find(p => p.id === request.productId);
      if (prod) {
        get().adjustStock(request.productId, request.variance);
        get().addStockMovement({
          tenantId: get().currentUser?.tenantId || 'tenant_default',
          productId: request.productId,
          type: 'ADJUST',
          qty: Math.abs(request.variance),
          reason: `Opname Fisik (${request.reason}) | Appr: ${approvalReason}`,
          branchId: request.branchId
        });
      }
      get().addLog('STOCK_OPNAME_APPR', 'INVENTORY', `Disetujui Opname: ${request.productName}. Oleh: ${approverName}`);
    } else {
      get().addLog('STOCK_OPNAME_REJ', 'INVENTORY', `Ditolak Opname: ${request.productName}. Oleh: ${approverName}`);
    }
    
    get().addNotification({
      title: `Opname ${isApproved ? 'Disetujui' : 'Ditolak'}`,
      message: `Pengajuan penyesuaian stok ${request.productName} telah ${isApproved ? 'DISETUJUI' : 'DITOLAK'} oleh ${approverName}.`,
      type: 'INFO',
      targetRole: ['CASHIER', 'ADMIN'],
      link: '/stock-opname'
    });
  },

  // Stock Movements
  addStockMovement: (movement) => {
    const { currentUser } = get();
    if (!currentUser) return;
    const newMovement: StockMovement = {
      ...movement,
      id: `sm_${Date.now()}`,
      date: new Date().toISOString(),
      userId: currentUser.username
    };
    const updated = [newMovement, ...get().stockMovements];
    set({ stockMovements: updated });
    saveStorage('ksa_stock_movements', updated, get().currentUser?.tenantId);
  },

  // Kasbon Payments
  addKasbonPayment: (payment) => {
    const newPayment: import('../types').KasbonPaymentRecord = {
      ...payment,
      id: `kp_${Date.now()}`,
      paymentDate: new Date().toISOString()
    };
    const updated = [newPayment, ...get().kasbonPayments];
    set({ kasbonPayments: updated });
    saveStorage('ksa_kasbon_payments', updated, get().currentUser?.tenantId);
    get().addLog('KASBON_PAY', 'FINANCE', `Pelunasan kasbon ${payment.customerName} sisa: ${payment.remainingDebt}`);
    // Sync kasbon payment ke Supabase agar tidak hilang antar tab/device
    if (isSupabaseConfigured) {
      try { (supabaseService as any).saveKasbonPayment(newPayment); } catch (e) {}
    }
  },

  // Notifications
  addNotification: (notif) => {
    const newNotif = {
      ...notif,
      id: `notif_${Date.now()}`,
      tenantId: get().currentUser?.tenantId || 'tenant_default',
      isRead: false,
      createdAt: new Date().toISOString()
    };
    const updated = [newNotif, ...get().notifications];
    set({ notifications: updated });
    saveStorage('ksa_notifications', updated, get().currentUser?.tenantId);
  },

  markNotificationAsRead: (id) => {
    const updated = get().notifications.map(n => n.id === id ? { ...n, isRead: true } : n);
    set({ notifications: updated });
    saveStorage('ksa_notifications', updated, get().currentUser?.tenantId);
  },

  // Void
  requestVoidTransaction: (txId, reason) => {
    const { transactions, currentUser } = get();
    if (!currentUser) return;
    const tx = transactions.find(t => t.id === txId);
    if (!tx || tx.isVoided || tx.voidStatus === 'PENDING') return;

    const updatedTx = { ...tx, voidStatus: 'PENDING' as const, voidReason: reason, voidRequestedBy: currentUser.name };
    const updatedTransactions = transactions.map(t => t.id === txId ? updatedTx : t);

    set({ transactions: updatedTransactions });
    saveStorage('ksa_transactions', updatedTransactions, currentUser.tenantId);
    get().addLog('TRANSACTION_VOID_REQUEST', 'POS', `Pengajuan void transaksi ${tx.invoiceNo}: ${reason}`);
    
    if (isSupabaseConfigured) {
      (supabaseService as any).saveTransaction(updatedTx);
    }

    get().addNotification({
      title: 'Pengajuan Void Transaksi',
      message: `${currentUser.name} mengajukan pembatalan untuk transaksi ${tx.invoiceNo}.`,
      type: 'APPROVAL',
      targetRole: ['MANAGER', 'OWNER', 'SUPERADMIN'],
      branchId: tx.branchId,
      link: '/kasir-riwayat'
    });
  },

  updateTransactionFeedback: (id: string, rating: 'PUAS' | 'TIDAK_PUAS', feedback?: string) => {
    const { transactions, currentUser } = get();
    const updated = transactions.map(t =>
      t.id === id ? { ...t, customerRating: rating, customerFeedback: feedback } : t
    );
    set({ transactions: updated });
    saveStorage('ksa_transactions', updated, currentUser?.tenantId);

    // Sync to Supabase in background
    runSupabaseTask('Update Feedback', async () => {
      const tx = updated.find(t => t.id === id);
      if (tx) {
        await (supabaseService as any).saveTransaction(tx);
      }
    }, () => { }).catch(() => { });
  },

  approveVoidTransaction: (txId, isApproved) => {
    const { transactions, currentUser, products, journalEntries } = get();
    if (!currentUser) return;
    const tx = transactions.find(t => t.id === txId);
    if (!tx || tx.isVoided || tx.voidStatus !== 'PENDING') return;

    if (!isApproved) {
      const updatedTx = { ...tx, voidStatus: 'REJECTED' as const };
      const updatedTransactions = transactions.map(t => t.id === txId ? updatedTx : t);
      set({ transactions: updatedTransactions });
      saveStorage('ksa_transactions', updatedTransactions, currentUser.tenantId);
      get().addLog('TRANSACTION_VOID_REJECT', 'POS', `Penolakan void transaksi ${tx.invoiceNo} oleh ${currentUser.name}`);
      if (isSupabaseConfigured) {
        (supabaseService as any).saveTransaction(updatedTx);
      }
      get().addNotification({
        title: 'Penolakan Void Transaksi',
        message: `Pengajuan void untuk transaksi ${tx.invoiceNo} telah DITOLAK oleh ${currentUser.name}.`,
        type: 'INFO',
        targetRole: ['CASHIER', 'ADMIN'],
        branchId: tx.branchId,
        link: '/kasir-riwayat'
      });
      return;
    }

    // 1. Mark as voided
    const updatedTx = { ...tx, isVoided: true, voidStatus: 'APPROVED' as const };
    const updatedTransactions = transactions.map(t => t.id === txId ? updatedTx : t);

    // 2. Rollback stocks
    let updatedProducts = [...products];
    tx.items.forEach(item => {
      const prod = updatedProducts.find(p => p.id === item.productId);
      if (prod) {
        if (!prod.isPPOB) {
          prod.stock += item.quantity;
          get().addStockMovement({
            tenantId: currentUser.tenantId || 'tenant_default',
            productId: item.productId,
            type: 'IN',
            qty: item.quantity,
            reason: `VOID APPROVED: ${tx.invoiceNo}`,
            branchId: tx.branchId
          });
        }
      }
    });

    // 3. Rollback journal (Create reversing entries)
    const now = new Date().toISOString();
    const jId = `je_void_${Date.now()}`;
    const reversingJournals: import('../types').JournalEntry[] = [];

    // Find all journals related to this tx
    const relatedJournals = journalEntries.filter(j => j.referenceId === tx.id);
    relatedJournals.forEach((j, i) => {
      reversingJournals.push({
        id: `${jId}_${i}`,
        tenantId: currentUser.tenantId || 'tenant_default',
        date: now,
        account: j.account,
        description: `[Auto] VOID Reversal: ${j.description}`,
        debit: j.credit, // swap debit/credit
        credit: j.debit,
        referenceId: tx.id,
        referenceType: 'AUTO_TRANSAKSI',
        createdBy: currentUser.name,
        branchId: tx.branchId
      });
    });

    const updatedJournals = [...reversingJournals, ...journalEntries];

    set({
      transactions: updatedTransactions,
      products: updatedProducts,
      journalEntries: updatedJournals
    });

    saveStorage('ksa_transactions', updatedTransactions, get().currentUser?.tenantId);
    saveStorage('ksa_products', updatedProducts, get().currentUser?.tenantId);
    saveStorage('ksa_journal_entries', updatedJournals, get().currentUser?.tenantId);

    get().addLog('TRANSACTION_VOID_APPROVED', 'POS', `Void transaksi ${tx.invoiceNo} disetujui oleh ${currentUser.name}`);

    if (isSupabaseConfigured) {
      supabaseService.saveTransaction(updatedTx);
      if (reversingJournals.length > 0) {
        (supabaseService as any).saveJournalEntriesBulk(reversingJournals);
      }
      // Save affected products
      tx.items.forEach(item => {
        const prod = updatedProducts.find(p => p.id === item.productId);
        if (prod && !prod.isPPOB) {
          supabaseService.saveProduct(prod);
        }
      });
    }
  },

  addBranch: (branchData) => {
    const newBranch: Branch = {
      ...branchData,
      id: `br_${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    const updated = [...get().branches, newBranch];
    set({ branches: updated });
    saveStorage('ksa_branches', updated, get().currentUser?.tenantId);
    get().addLog('BRANCH_ADD', 'SYSTEM', `Menambah cabang baru: ${newBranch.name}`);
    if (isSupabaseConfigured) {
      (supabaseService as any).saveBranch(newBranch);
    }
  },

  updateBranch: (id, updates) => {
    const updated = get().branches.map(b => b.id === id ? { ...b, ...updates } : b);
    set({ branches: updated });
    saveStorage('ksa_branches', updated, get().currentUser?.tenantId);
    get().addLog('BRANCH_UPDATE', 'SYSTEM', `Update data cabang: ${updated.find(b => b.id === id)?.name}`);
    if (isSupabaseConfigured) {
      const branchToUpdate = updated.find(b => b.id === id);
      if (branchToUpdate) (supabaseService as any).saveBranch(branchToUpdate);
    }
  },

  deleteBranch: (id) => {
    const branch = get().branches.find(b => b.id === id);
    const updated = get().branches.filter(b => b.id !== id);
    set({ branches: updated });
    saveStorage('ksa_branches', updated, get().currentUser?.tenantId);
    if (branch) {
      get().addLog('BRANCH_DELETE', 'SYSTEM', `Menghapus cabang: ${branch.name}`);
    }
    if (isSupabaseConfigured) {
      (supabaseService as any).deleteBranch(id);
    }
  },

  // CRM & Supplier
  addCustomer: (customerData) => {
    const newCustomer: Customer = {
      ...customerData,
      id: customerData.id || `cust_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString(),
      branchId: customerData.branchId || get().currentUser?.branchId
    };
    const updated = [...get().customers, newCustomer];
    set({ customers: updated });
    saveStorage('ksa_customers', updated, get().currentUser?.tenantId);
    get().addLog('CUSTOMER_ADD', 'SYSTEM', `Menambah pelanggan: ${newCustomer.name}`);
    if (isSupabaseConfigured) supabaseService.saveCustomer(newCustomer);
  },
  updateCustomer: (id, updates) => {
    const oldCustomer = get().customers.find(c => c.id === id);
    const updated = get().customers.map(c => c.id === id ? { ...c, ...updates } : c);
    set({ customers: updated });
    saveStorage('ksa_customers', updated, get().currentUser?.tenantId);
    get().addLog('CUSTOMER_UPDATE', 'SYSTEM', `Update pelanggan ID: ${id}`);
    
    if (oldCustomer) {
      if ((updates.phone && oldCustomer.phone !== updates.phone) || (updates.name && oldCustomer.name !== updates.name)) {
        const linkedUser = get().users.find(u => u.role === 'PELANGGAN' && u.username === oldCustomer.phone);
        if (linkedUser) {
          get().updateUser(linkedUser.id, { 
            username: updates.phone || linkedUser.username, 
            name: updates.name || linkedUser.name 
          });
        }
      }
    }

    const cust = updated.find(c => c.id === id);
    if (cust && isSupabaseConfigured) supabaseService.saveCustomer(cust);
  },
  deleteCustomer: (id) => {
    const updated = get().customers.filter(c => c.id !== id);
    set({ customers: updated });
    saveStorage('ksa_customers', updated, get().currentUser?.tenantId);
    get().addLog('CUSTOMER_DELETE', 'SYSTEM', `Menghapus pelanggan ID: ${id}`);
  },

  addSupplier: (supplierData) => {
    const newSupplier: Supplier = { ...supplierData, id: `sup_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`, createdAt: new Date().toISOString() };
    const updated = [...get().suppliers, newSupplier];
    set({ suppliers: updated });
    saveStorage('ksa_suppliers', updated, get().currentUser?.tenantId);
    get().addLog('SUPPLIER_ADD', 'SYSTEM', `Menambah supplier: ${newSupplier.name}`);

    if (isSupabaseConfigured) {
      (supabaseService as any).saveSupplier(newSupplier);
    }
  },
  updateSupplier: (id, updates) => {
    const updated = get().suppliers.map(s => s.id === id ? { ...s, ...updates } : s);
    set({ suppliers: updated });
    saveStorage('ksa_suppliers', updated, get().currentUser?.tenantId);
    get().addLog('SUPPLIER_UPDATE', 'SYSTEM', `Update supplier ID: ${id}`);

    if (isSupabaseConfigured) {
      const updatedSupplier = updated.find(s => s.id === id);
      if (updatedSupplier) (supabaseService as any).saveSupplier(updatedSupplier);
    }
  },
  deleteSupplier: (id) => {
    const updated = get().suppliers.filter(s => s.id !== id);
    set({ suppliers: updated });
    saveStorage('ksa_suppliers', updated, get().currentUser?.tenantId);
    get().addLog('SUPPLIER_DELETE', 'SYSTEM', `Menghapus supplier ID: ${id}`);

    if (isSupabaseConfigured) {
      (supabaseService as any).deleteSupplier(id);
    }
  },

  // Promos
  setPromos: (promos) => set({ promos }),
  addPromo: (promo) => {
    const updated = [promo, ...get().promos];
    set({ promos: updated });
    saveStorage('ksa_promos', updated, get().currentUser?.tenantId);
    get().addLog('PROMO_ADD', 'SYSTEM', `Menambah promo: ${promo.name}`);

    if (isSupabaseConfigured) {
      supabaseService.savePromo(promo);
    }
  },
  updatePromo: (promo) => {
    const updated = get().promos.map(p => p.id === promo.id ? promo : p);
    set({ promos: updated });
    saveStorage('ksa_promos', updated, get().currentUser?.tenantId);
    get().addLog('PROMO_UPDATE', 'SYSTEM', `Update promo ID: ${promo.id}`);

    if (isSupabaseConfigured) {
      supabaseService.savePromo(promo);
    }
  },
  deletePromo: (id) => {
    const updated = get().promos.filter(p => p.id !== id);
    set({ promos: updated });
    saveStorage('ksa_promos', updated, get().currentUser?.tenantId);
    get().addLog('PROMO_DELETE', 'SYSTEM', `Menghapus promo ID: ${id}`);

    if (isSupabaseConfigured) {
      supabaseService.deletePromo(id);
    }
  },

  // Banners
  setBanners: (banners) => set({ banners }),
  addBanner: (banner) => {
    const updated = [banner, ...get().banners];
    set({ banners: updated });
    saveStorage('ksa_banners', updated, get().currentUser?.tenantId);
    if (isSupabaseConfigured) (supabaseService as any).addBanner(banner);
  },
  updateBanner: (banner) => {
    const updated = get().banners.map(b => b.id === banner.id ? banner : b);
    set({ banners: updated });
    saveStorage('ksa_banners', updated, get().currentUser?.tenantId);
    if (isSupabaseConfigured) (supabaseService as any).updateBanner(banner);
  },
  deleteBanner: (id) => {
    const updated = get().banners.filter(b => b.id !== id);
    set({ banners: updated });
    saveStorage('ksa_banners', updated, get().currentUser?.tenantId);
    if (isSupabaseConfigured) (supabaseService as any).deleteBanner(id);
  },

  // Attendance
  setAttendances: (attendances) => set({ attendances }),
  clockIn: (userId, userName, photoUrl, latitude, longitude) => {
    const now = new Date();
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const resolvedUserId = userId || get().currentUser?.id || get().currentUser?.username || 'unknown';
    const newAtt: Attendance = {
      id: `att_${Date.now()}`,
      tenantId: get().currentUser?.tenantId || 'tenant_default',
      userId: resolvedUserId,
      userName,
      date: localDate,
      clockIn: now.toISOString(),
      status: 'PRESENT',
      branchId: get().activeBranchId || get().currentUser?.branchId,
      photoUrl,
      latitude,
      longitude
    };
    const updated = [newAtt, ...get().attendances];
    set({ attendances: updated });
    saveStorage('ksa_attendances', updated, get().currentUser?.tenantId);
    if (isSupabaseConfigured) {
      supabaseService.saveAttendance(newAtt);
    }
    get().addLog('ATTENDANCE', 'SYSTEM', `${userName} Clock-In Shift`);
  },
  clockOut: (attendanceId, photoUrl, latitude, longitude) => {
    const updated = get().attendances.map(a =>
      a.id === attendanceId ? { ...a, clockOut: new Date().toISOString(), clockOutPhotoUrl: photoUrl, clockOutLatitude: latitude, clockOutLongitude: longitude } : a
    );
    set({ attendances: updated });
    saveStorage('ksa_attendances', updated, get().currentUser?.tenantId);
    const modifiedAtt = updated.find(a => a.id === attendanceId);
    if (isSupabaseConfigured && modifiedAtt) {
      supabaseService.saveAttendance(modifiedAtt);
    }
    get().addLog('ATTENDANCE', 'SYSTEM', `Selesai Shift (Clock-Out) ID: ${attendanceId}`);
  },

  requestAttendanceCorrection: (attendanceId, correctionType, reason, requestedClockIn, requestedClockOut) => {
    const updated = get().attendances.map(a =>
      a.id === attendanceId
        ? { ...a, correctionStatus: 'PENDING' as const, correctionReason: reason, correctionType, requestedClockIn, requestedClockOut }
        : a
    );
    set({ attendances: updated });
    saveStorage('ksa_attendances', updated, get().currentUser?.tenantId);
    const modifiedAtt = updated.find(a => a.id === attendanceId);
    if (isSupabaseConfigured && modifiedAtt) {
      supabaseService.saveAttendance(modifiedAtt);
    }
    get().addLog('ATTENDANCE', 'SYSTEM', `Permohonan koreksi absen diajukan untuk ID: ${attendanceId}`);
    
    const attUser = get().attendances.find(a => a.id === attendanceId)?.userName || get().currentUser?.name;
    get().addNotification({
      title: 'Pengajuan Koreksi Absensi/Izin',
      message: `${attUser} mengajukan izin/koreksi absensi karena: ${reason}.`,
      type: 'APPROVAL',
      targetRole: ['MANAGER', 'OWNER', 'SUPERADMIN'],
      link: '/admin'
    });
  },

  reviewAttendanceCorrection: (attendanceId, approved) => {
    const updated = get().attendances.map(a => {
      if (a.id !== attendanceId) return a;
      if (!approved) {
        return { ...a, correctionStatus: 'REJECTED' as const };
      }
      // Apply the requested corrections
      const patch: Partial<typeof a> = { correctionStatus: 'APPROVED' as const, isRevised: true };
      if (a.correctionType === 'CLOCK_IN' || a.correctionType === 'BOTH') {
        if (a.requestedClockIn) patch.clockIn = a.requestedClockIn;
      }
      if (a.correctionType === 'CLOCK_OUT' || a.correctionType === 'BOTH') {
        if (a.requestedClockOut) patch.clockOut = a.requestedClockOut;
      }
      return { ...a, ...patch };
    });
    set({ attendances: updated });
    saveStorage('ksa_attendances', updated, get().currentUser?.tenantId);
    const modifiedAtt = updated.find(a => a.id === attendanceId);
    if (isSupabaseConfigured && modifiedAtt) {
      supabaseService.saveAttendance(modifiedAtt);
    }
    get().addLog('ATTENDANCE', 'SYSTEM', `Koreksi absen ${approved ? 'DISETUJUI' : 'DITOLAK'} untuk ID: ${attendanceId}`);
    
    const attUser = modifiedAtt?.userName || 'Staf';
    get().addNotification({
      title: `Koreksi Absen ${approved ? 'Disetujui' : 'Ditolak'}`,
      message: `Pengajuan izin/koreksi absen Anda telah ${approved ? 'DISETUJUI' : 'DITOLAK'} oleh Owner/Manager.`,
      type: 'INFO',
      targetRole: ['CASHIER', 'ADMIN'],
      link: '/absen'
    });
  },

  // Authentication logic

  registerTenant: (tenantData) => {
    const newTenant: import('../types').Tenant = {
      ...tenantData,
      id: `tenant_${Date.now()}`,
      status: 'PENDING',
      createdAt: new Date().toISOString()
    };
    const updatedTenants = [...get().tenants, newTenant];
    set({ tenants: updatedTenants });
    saveStorage('ksa_tenants', updatedTenants);
  },

  approveTenant: (tenantId) => {
    const tenants = get().tenants;
    const tenant = tenants.find(t => t.id === tenantId);
    if (!tenant) return;

    tenant.status = 'ACTIVE';
    set({ tenants: [...tenants] });
    saveStorage('ksa_tenants', get().tenants);

    // Create owner account
    const ownerAccount: import('../types').UserAccount = {
      id: `user_${Date.now()}`,
      tenantId,
      name: tenant.ownerName,
      username: tenant.email,
      password: 'password123',
      role: 'OWNER',
      createdAt: new Date().toISOString(),
      isActive: true,
      isApproved: true
    };

    const users = getStorage('ksa_users') || [];
    users.push(ownerAccount);
    saveStorage('ksa_users', users);
  },

  loadTenantData: (tenantId) => {
    // Load tenant-scoped data with sensible defaults, and persist seed if missing
    const settingsSaved = getStorage('ksa_settings', tenantId) as StoreSettings | null;
    const stockMovementsSaved = getStorage('ksa_stock_movements', tenantId) as StockMovement[] | null;
    const opnameRequestsSaved = getStorage('ksa_stock_opname_requests', tenantId) as import('../types').StockOpnameRequest[] | null;
    const kasbonPaymentsSaved = getStorage('ksa_kasbon_payments', tenantId) as import('../types').KasbonPaymentRecord[] | null;
    const transactionsSaved = getStorage('ksa_transactions', tenantId) as Transaction[] | null;
    const productsSaved = getStorage('ksa_products', tenantId) as Product[] | null;
    const categoriesSaved = getStorage('ksa_product_categories', tenantId) as string[] | null;
    const journalSaved = getStorage('ksa_journal_entries', tenantId) as JournalEntry[] | null;
    const branchesSaved = getStorage('ksa_branches', tenantId) as Branch[] | null;
    const customersSaved = getStorage('ksa_customers', tenantId) as Customer[] | null;
    const suppliersSaved = getStorage('ksa_suppliers', tenantId) as Supplier[] | null;
    const promosSaved = getStorage('ksa_promos', tenantId) as Promo[] | null;
    const bannersSaved = getStorage('ksa_banners', tenantId) as Banner[] | null;
    const attendancesSaved = getStorage('ksa_attendances', tenantId) as Attendance[] | null;
    const onlineOrdersSaved = getStorage('ksa_online_orders', tenantId) as OnlineOrder[] | null;
    const chatSaved = getStorage('ksa_chat_messages', tenantId) as ChatMessage[] | null;
    const zakatSaved = getStorage('ksa_zakat_records', tenantId) as ZakatCalculation[] | null;
    const zakatDistSaved = getStorage('ksa_zakat_distributions', tenantId) as ZakatDistribution[] | null;
    const purchaseOrdersSaved = getStorage('ksa_purchase_orders', tenantId) as PurchaseOrder[] | null;
    const expensesSaved = getStorage('ksa_expenses', tenantId) as Expense[] | null;
    const closingsSaved = getStorage('ksa_closings', tenantId) as ClosingRecord[] | null;
    const shiftClosingsSaved = getStorage('ksa_shift_closings', tenantId) as ShiftClosingRecord[] | null;
    const auditSaved = getStorage('ksa_audit_logs', tenantId) as AuditLog[] | null;

    const defaultSettings: StoreSettings = settingsSaved || { tenantId, isTaxEnabled: false, taxRate: 11, businessType: 'KOPERASI', ownerWhatsapp: '', qrisEnabled: true, maxDeliveryRadiusKm: 5, storeName: '', storeAddress: '', storePhone: '' };

    const migratedTransactions = (transactionsSaved || []).map((t: any) => {
      let pm = t.paymentMethod;
      if (pm === 'TEMPO') pm = 'KASBON';
      if (pm === 'QRIS') pm = 'QRIS_SHARIAH';
      if (pm === 'TRANSFER') pm = 'TRANSFER_BSI';
      return { ...t, paymentMethod: pm };
    });

    set({
      settings: defaultSettings,
      stockMovements: stockMovementsSaved || [],
      opnameRequests: opnameRequestsSaved || [],
      kasbonPayments: kasbonPaymentsSaved || [],
      transactions: migratedTransactions,
      products: productsSaved || [],
      journalEntries: journalSaved || [],
      branches: branchesSaved || [],
      categories: categoriesSaved || getSavedCategories(tenantId),
      customers: customersSaved || [],
      suppliers: suppliersSaved || [],
      promos: promosSaved || [],
      banners: bannersSaved || [],
      attendances: attendancesSaved || [],
      onlineOrders: onlineOrdersSaved || [],
      chatMessages: chatSaved || [],
      zakatRecords: zakatSaved || [],
      zakatDistributions: zakatDistSaved || [],
      purchaseOrders: purchaseOrdersSaved || [],
      expenses: expensesSaved || [],
      closings: closingsSaved || [],
      shiftClosings: shiftClosingsSaved || [],
      auditLogs: auditSaved || []
    });

    // Persist seed defaults when nothing existed
    if (!settingsSaved) saveStorage('ksa_settings', defaultSettings, tenantId);
    if (!branchesSaved || (branchesSaved && branchesSaved.length === 0)) saveStorage('ksa_branches', branchesSaved && branchesSaved.length > 0 ? branchesSaved : [{ id: `br_${Date.now()}`, tenantId, name: 'Cabang Utama', address: '', phone: '', isActive: true, createdAt: new Date().toISOString() }], tenantId);
    if (!categoriesSaved) saveStorage('ksa_product_categories', getSavedCategories(tenantId), tenantId);
    if (!productsSaved) saveStorage('ksa_products', [], tenantId);
    if (!transactionsSaved) saveStorage('ksa_transactions', [], tenantId);
    if (!customersSaved) saveStorage('ksa_customers', [], tenantId);
    if (!suppliersSaved) saveStorage('ksa_suppliers', [], tenantId);
    if (!promosSaved) saveStorage('ksa_promos', [], tenantId);
    if (!bannersSaved) saveStorage('ksa_banners', [], tenantId);
    if (!auditSaved) saveStorage('ksa_audit_logs', [], tenantId);
  },

  syncFromSupabase: async () => {
    if (!isSupabaseConfigured) return;
    const tenantId = get().currentUser?.tenantId || 'tenant_default';
    get().addNotification({ title: 'Sinkronisasi Dimulai', message: 'Mengambil data terbaru dari Supabase...', type: 'INFO' });
    try {
      // Pull products (includes isPPOB flag)
      const remoteProducts = await supabaseService.getProducts();
      if (remoteProducts && remoteProducts.length > 0) {
        const mapped = remoteProducts.map((p: any) => ({
          id: p.id, tenantId: p.tenant_id, sku: p.sku, name: p.name,
          category: p.category, price: Number(p.price), costPrice: Number(p.cost_price),
          stock: Number(p.stock), minStock: Number(p.min_stock || 0),
          unit: p.unit || 'pcs', isHalal: p.is_halal ?? true,
          isPPOB: Boolean(p.is_ppob), image: p.image || '',
          barcode: p.barcode || '', branchId: p.branch_id || '',
          salesCoaCode: p.sales_coa_code || '', cogsCoaCode: p.cogs_coa_code || '',
          wholesalePrice: p.wholesale_price || 0, wholesaleMinQty: p.wholesale_min_qty || 0,
          hasBoxUnit: p.has_box_unit || false, boxBarcode: p.box_barcode || '',
          pcsPerBox: p.pcs_per_box || 0, boxCostPrice: p.box_cost_price || 0,
          isPromoActive: p.is_promo_active || false, promoPrice: p.promo_price || 0,
          expiredDate: p.expired_date || null
        }));
        set({ products: mapped });
        saveStorage('ksa_products', mapped, tenantId);
      }

      // Pull transactions
      const remoteTx = await (supabaseService as any).getTransactions?.();
      if (remoteTx && remoteTx.length > 0) {
        set({ transactions: remoteTx });
        saveStorage('ksa_transactions', remoteTx, tenantId);
      }

      // Pull journal entries
      const remoteJournals = await supabaseService.getJournalEntries?.();
      if (remoteJournals && remoteJournals.length > 0) {
        set({ journalEntries: remoteJournals });
        saveStorage('ksa_journal_entries', remoteJournals, tenantId);
      }

      // Pull expenses
      const remoteExpenses = await supabaseService.getExpenses?.();
      if (remoteExpenses && remoteExpenses.length > 0) {
        set({ expenses: remoteExpenses });
        saveStorage('ksa_expenses', remoteExpenses, tenantId);
      }

      // Pull customers (for kasbon balance)
      const remoteCustomers = await supabaseService.getCustomers?.();
      if (remoteCustomers && remoteCustomers.length > 0) {
        set({ customers: remoteCustomers });
        saveStorage('ksa_customers', remoteCustomers, tenantId);
      }

      // Pull shift closings (rekonsiliasi tutup shift terpisah dari audit_logs)
      const remoteClosings = await supabaseService.getClosings?.();
      if (remoteClosings) {
        set({ shiftClosings: remoteClosings });
        saveStorage('ksa_shift_closings', remoteClosings, tenantId);
      }

      get().addNotification({
        title: '✅ Sinkronisasi Selesai',
        message: `Data terbaru dari Supabase (Produk PPOB, Transaksi, Jurnal, Pengeluaran, Pelanggan) berhasil dimuat!`,
        type: 'SUCCESS'
      });
    } catch (err: any) {
      get().addNotification({ title: 'Sinkronisasi Gagal', message: err.message || 'Terjadi kesalahan saat menarik data dari Supabase.', type: 'ERROR' });
    }
  },

  login: async (username, password) => {
    let { users } = get();
    let foundUser = users.find(u => u.username === username && u.password === password && u.isActive);

    if (!foundUser && isSupabaseConfigured) {
      // Fetch users dynamically for new devices that haven't synced yet
      const remoteUsers = await supabaseService.getUsers();
      if (remoteUsers) {
        const defaultUsers = getSavedUsers();
        const merged = [...remoteUsers];
        defaultUsers.forEach((du: any) => {
          if (!merged.some(ru => ru.username === du.username)) {
            // Prevent deleted dummy users from reappearing, but keep OWNER and SUPERADMIN
            const isDeletedDummy = ['usr_1', 'usr_2', 'usr_4'].includes(du.id) && !du.isActive;
            const isUnwantedDummy = ['usr_1', 'usr_2', 'usr_4'].includes(du.id);
            if (!isUnwantedDummy || du.isActive) {
              merged.push(du);
              supabaseService.saveUser(du);
            }
          }
        });
        set({ users: merged });
        saveStorage('ksa_users', merged);
        foundUser = merged.find(u => u.username === username && u.password === password && u.isActive);
      }
    }

    if (!foundUser) return 'INVALID';
    if (!foundUser.isApproved) return 'PENDING';

    const authUser: CurrentUser = {
      id: foundUser.id,
      name: foundUser.name,
      username: foundUser.username,
      role: foundUser.role,
      branchId: foundUser.branchId,
      tenantId: foundUser.tenantId || 'tenant_default',
      phone: foundUser.phone || ''
    };

    // Set user and CLEAR customerCart so it doesn't leak between sessions
    set({ currentUser: authUser, activeBranchId: foundUser.branchId || '', customerCart: [] });

    // If not SUPERADMIN, load tenant-specific data
    const authTenantId = foundUser.tenantId || 'tenant_default';
    if (foundUser.role !== 'SUPERADMIN') {
      get().loadTenantData(authTenantId);
    }

    const log: AuditLog = {
      id: `log_${Date.now()}`,
      tenantId: authUser.tenantId || 'tenant_default',
      timestamp: new Date().toISOString(),
      user: authUser.name,
      action: 'LOGIN',
      category: 'SYSTEM',
      details: `LOGIN Sukses: ${authUser.name} (${authUser.role})`,
      ipAddress: '192.168.1.15'
    };
    set(state => ({ auditLogs: [log, ...state.auditLogs] }));
    if (isSupabaseConfigured) { supabaseService.saveAuditLog(log); }

    // Save to localStorage for persistence
    localStorage.setItem('ksa_current_user', JSON.stringify(authUser));

    // Jika role akuntansi/owner login setelah sesi kasir, muat data akuntansi penuh di background
    if (['SUPERADMIN', 'OWNER', 'ADMIN', 'MANAGER', 'PENGURUS'].includes(authUser.role) && !get().isFullAccountingLoaded) {
      get().ensureFullAccountingLoaded();
    }

    return 'SUCCESS';
  },

  logout: () => {
    const { currentUser } = get();
    if (currentUser) {
      get().addLog('LOGOUT', 'SYSTEM', `Sesi pengguna diakhiri: ${currentUser.name}`);
    }
    // Set currentUser to null and CLEAR customerCart
    set({ currentUser: null, customerCart: [] });
    localStorage.removeItem('ksa_current_user');
  },

  // Cart implementations (Admin)
  addToCart: (product: Product, isBox: boolean = false, targetNumber?: string) => {
    const { cart } = get();
    // For box, we will check if stock >= pcsPerBox. We assume stock is always in pieces.
    const requiredQty = isBox ? (product.pcsPerBox || 1) : 1;

    // Bypass stock check for PPOB
    if (!product.isPPOB && product.stock < requiredQty) return;

    // We will use a unique key for the cart item: product.id + isBox + targetNumber.
    const existingIndex = cart.findIndex(item => item.product.id === product.id && !!item.isBox === isBox && item.targetNumber === targetNumber);

    if (existingIndex >= 0) {
      const existing = cart[existingIndex];
      const newQuantity = existing.quantity + 1;

      if (!product.isPPOB && (newQuantity * requiredQty) > product.stock) return;

      const newCart = [...cart];
      newCart[existingIndex] = { ...existing, quantity: newQuantity };
      set({ cart: newCart });
      saveStorage('ksa_cart', newCart, get().currentUser?.tenantId);
    } else {
      const newCart = [...cart, { product, quantity: 1, isBox, targetNumber }];
      set({ cart: newCart });
      saveStorage('ksa_cart', newCart, get().currentUser?.tenantId);
    }
  },

  removeFromCart: (productId: string, isBox?: boolean) => {
    let newCart;
    if (isBox === undefined) {
      newCart = get().cart.filter(item => item.product.id !== productId);
    } else {
      newCart = get().cart.filter(item => !(item.product.id === productId && !!item.isBox === isBox));
    }
    set({ cart: newCart });
    saveStorage('ksa_cart', newCart, get().currentUser?.tenantId);
  },

  updateCartQuantity: (productId: string, quantity: number, isBox: boolean = false) => {
    const { cart } = get();
    const itemIndex = cart.findIndex(i => i.product.id === productId && !!i.isBox === isBox);
    if (itemIndex < 0) return;

    if (quantity <= 0) {
      get().removeFromCart(productId, isBox);
      return;
    }

    const item = cart[itemIndex];
    const requiredQty = isBox ? (item.product.pcsPerBox || 1) : 1;

    let newQty = quantity;
    if (!item.product.isPPOB) {
      const maxQty = Math.floor(item.product.stock / requiredQty);
      newQty = Math.min(quantity, maxQty);
    }

    if (newQty <= 0) {
      get().removeFromCart(productId, isBox);
      return;
    }

    const newCart = [...cart];
    newCart[itemIndex] = { ...item, quantity: newQty };
    set({ cart: newCart });
    saveStorage('ksa_cart', newCart, get().currentUser?.tenantId);
  },

  clearCart: () => {
    set({ cart: [] });
    saveStorage('ksa_cart', [], get().currentUser?.tenantId);
  },

  // Customer Portal Actions
  addToCustomerCart: (product: Product) => {
    const { customerCart } = get();
    if (product.stock <= 0) return;

    const existing = customerCart.find(item => item.product.id === product.id);
    if (existing) {
      if (existing.quantity >= product.stock) return;
      set({
        customerCart: customerCart.map(item =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        )
      });
    } else {
      set({ customerCart: [...customerCart, { product, quantity: 1 }] });
    }
  },

  removeFromCustomerCart: (productId: string) => {
    set({ customerCart: get().customerCart.filter(item => item.product.id !== productId) });
  },

  updateCustomerCartQuantity: (productId: string, quantity: number) => {
    const { customerCart } = get();
    const item = customerCart.find(i => i.product.id === productId);
    if (!item) return;

    if (quantity <= 0) {
      get().removeFromCustomerCart(productId);
      return;
    }

    const newQty = Math.min(quantity, item.product.stock);
    set({
      customerCart: customerCart.map(i =>
        i.product.id === productId ? { ...i, quantity: newQty } : i
      )
    });
  },

  clearCustomerCart: () => set({ customerCart: [] }),

  submitOnlineOrder: (customerId, customerName, customerPhone, notes, customerAddress, paymentCode, distanceKm, branchId) => {
    const { customerCart } = get();
    if (customerCart.length === 0) return;

    const baseTotal = customerCart.reduce((sum, item) => sum + (item.product.price * item.quantity), 0);
    const orderNo = `ORD-${Date.now()}`;
    const newOrder: OnlineOrder = {
      id: `oo_${Date.now()}`,
      tenantId: get().currentUser?.tenantId || 'tenant_default',
      orderNo,
      customerId,
      customerName,
      customerPhone,
      customerAddress,
      distanceKm,
      branchId,
      items: customerCart.map(i => ({
        productId: i.product.id,
        productName: i.product.name,
        quantity: i.quantity,
        price: i.product.price
      })),
      totalAmount: baseTotal,
      shippingFee: 0,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      notes,
      paymentCode
    };

    const updatedOrders = [newOrder, ...get().onlineOrders];
    set({ onlineOrders: updatedOrders, customerCart: [] });
    saveStorage('ksa_online_orders', updatedOrders, get().currentUser?.tenantId);

    if (isSupabaseConfigured) {
      supabaseService.saveOnlineOrder(newOrder);
    }

    // Mock Whatsapp Notification
    console.log(`SEND WA TO 082210027952: Ada Pesanan Baru ${orderNo} dari ${customerName} sebesar Rp ${baseTotal.toLocaleString('id-ID')}`);
  },

  updateOrderStatus: (orderId, status) => {
    const updatedOrders = get().onlineOrders.map(o =>
      o.id === orderId ? { ...o, status, updatedAt: new Date().toISOString() } : o
    );
    set({ onlineOrders: updatedOrders });
    saveStorage('ksa_online_orders', updatedOrders, get().currentUser?.tenantId);

    if (isSupabaseConfigured) {
      const updatedOrder = updatedOrders.find(o => o.id === orderId);
      if (updatedOrder) supabaseService.saveOnlineOrder(updatedOrder);
    }
  },

  processOnlineOrderPayment: (orderId, paymentMethod) => {
    const { onlineOrders, currentUser, products, journalEntries, transactions } = get();
    if (!currentUser) return;

    const order = onlineOrders.find(o => o.id === orderId);
    if (!order || order.status === 'COMPLETED') return;

    // Build Transaction
    const invoiceNo = `INV-OL-${Date.now()}`;
    const totalAmount = order.totalAmount;

    let totalCost = 0;

    // Decrease Stock & Calc Cost
    let updatedProducts = [...products];
    order.items.forEach(item => {
      const prodIndex = updatedProducts.findIndex(p => p.id === item.productId);
      if (prodIndex !== -1) {
        const prod = updatedProducts[prodIndex];
        const itemCost = prod.costPrice || 0;
        totalCost += (itemCost * item.quantity);
        if (!prod.isPPOB) {
          prod.stock -= item.quantity;
          get().addStockMovement({
            tenantId: currentUser.tenantId || 'tenant_default',
            productId: item.productId,
            type: 'OUT',
            qty: item.quantity,
            reason: `Pesanan Online ${order.orderNo}`,
            branchId: order.branchId
          });
        }
      }
    });

    const marginContribution = totalAmount - totalCost;
    const zakatContribution = marginContribution > 0 ? Math.round(marginContribution * 0.025) : 0;

    const newTx: Transaction = {
      id: `tx_${Date.now()}`,
      tenantId: currentUser.tenantId || 'tenant_default',
      invoiceNo,
      timestamp: new Date().toISOString(),
      cashierName: currentUser.name,
      items: order.items.map(i => ({
        productId: i.productId,
        productName: i.productName,
        quantity: i.quantity,
        price: i.price,
        costPrice: 0
      })),
      totalAmount,
      shippingFee: order.shippingFee,
      paymentMethod,
      amountPaid: totalAmount,
      changeAmount: 0,
      zakatContribution,
      marginContribution,
      customerId: order.customerId,
      customerName: order.customerName,
      branchId: order.branchId
    };

    // Journal Entry
    const now = new Date().toISOString();
    const resolveCoa = (keyword: string, fallback: string) => {
      const coas = get().coaList;
      const exact = coas.find(c => c.code === fallback || c.code.includes(fallback.split(' ')[0]));
      if (exact) return exact.code;
      const fuzzy = coas.find(c => c.name.toLowerCase().includes(keyword.toLowerCase()));
      return fuzzy ? fuzzy.code : fallback;
    };

    const kasCode = paymentMethod === 'TRANSFER_BSI'
      ? resolveCoa('bank', '1103 Bank Syariah Indonesia')
      : paymentMethod === 'QRIS_SHARIAH'
        ? resolveCoa('qris', '1-1020 QRIS Syariah Dana')
        : resolveCoa('kas', '1101 Kas');

    const newJournals: JournalEntry[] = [
      {
        id: `je_1_${Date.now()}`,
        tenantId: currentUser.tenantId || 'tenant_default',
        date: now,
        account: kasCode,
        description: `Penerimaan Online ${invoiceNo}`,
        debit: totalAmount,
        credit: 0,
        referenceId: newTx.id,
        referenceType: 'AUTO_TRANSAKSI',
        createdBy: currentUser.name,
        branchId: order.branchId
      },
    ];

    const revenueGroups: Record<string, number> = {};
    const cogsGroups: Record<string, number> = {};

    order.items.forEach(item => {
      const prod = products.find(p => p.id === item.productId);
      const sCoa = prod?.salesCoaCode || resolveCoa('pendapatan online', resolveCoa('pendapatan', '4-1001 Pendapatan Penjualan'));
      const cCoa = prod?.cogsCoaCode || resolveCoa('hpp online', resolveCoa('hpp', '5-1000 Beban Pokok Penjualan (HPP)'));

      const rev = item.price * item.quantity;
      const cogs = (prod?.costPrice || 0) * item.quantity;

      revenueGroups[sCoa] = (revenueGroups[sCoa] || 0) + rev;

      const isDukodu = prod?.name.toLowerCase().includes('dukodu') || prod?.category.toLowerCase().includes('internet');
      const invCoa = prod?.isPPOB
        ? isDukodu ? resolveCoa('dana', '1-1054 Saldo Dana') : resolveCoa('radar', '1-1050 Saldo Radar Pulsa')
        : resolveCoa('persediaan', '1110 Persediaan Unit Toko');

      const key = `${cCoa}|${invCoa}`;
      cogsGroups[key] = (cogsGroups[key] || 0) + cogs;
    });

    Object.entries(revenueGroups).forEach(([coa, amount], index) => {
      if (amount > 0) {
        newJournals.push({
          id: `je_rev_${Date.now()}_${index}`,
          tenantId: currentUser.tenantId || 'tenant_default',
          date: now,
          account: coa,
          description: `Penjualan Online ${invoiceNo}`,
          debit: 0,
          credit: amount,
          referenceId: newTx.id,
          referenceType: 'AUTO_TRANSAKSI',
          createdBy: currentUser.name,
          branchId: order.branchId
        });
      }
    });

    Object.entries(cogsGroups).forEach(([key, amount], index) => {
      if (amount > 0) {
        const [cogsCoa, inventoryCoa] = key.split('|');
        newJournals.push({
          id: `je_cogs_${Date.now()}_${index}`,
          tenantId: currentUser.tenantId || 'tenant_default',
          date: now,
          account: cogsCoa,
          description: `HPP Online ${invoiceNo}`,
          debit: amount,
          credit: 0,
          referenceId: newTx.id,
          referenceType: 'AUTO_TRANSAKSI',
          createdBy: currentUser.name,
          branchId: order.branchId
        });
        newJournals.push({
          id: `je_inv_${Date.now()}_${index}`,
          tenantId: currentUser.tenantId || 'tenant_default',
          date: now,
          account: inventoryCoa,
          description: `Keluar Persediaan/Radar ${invoiceNo}`,
          debit: 0,
          credit: amount,
          referenceId: newTx.id,
          referenceType: 'AUTO_TRANSAKSI',
          createdBy: currentUser.name,
          branchId: order.branchId
        });
      }
    });

    const updatedTxs = [newTx, ...transactions];
    const updatedJournals = [...newJournals, ...journalEntries];

    // Handle Customer Points for Online Orders
    if (order.customerId) {
      const currentCustomer = get().customers.find(c => c.id === order.customerId);
      if (currentCustomer) {
        const earnedPoints = Math.floor(totalAmount / 1000);
        get().updateCustomer(order.customerId, {
          points: (currentCustomer.points || 0) + earnedPoints,
          totalPointsEarned: (currentCustomer.totalPointsEarned || 0) + earnedPoints,
          lastPointsUpdate: new Date().toISOString().split('T')[0]
        });
      }
    }

    set({
      products: updatedProducts,
      transactions: updatedTxs,
      journalEntries: updatedJournals
    });

    saveStorage('ksa_products', updatedProducts, get().currentUser?.tenantId);
    saveStorage('ksa_transactions', updatedTxs, get().currentUser?.tenantId);
    saveStorage('ksa_journal_entries', updatedJournals, get().currentUser?.tenantId);

    if (isSupabaseConfigured) {
      supabaseService.saveTransaction(newTx);
      (supabaseService as any).saveJournalEntriesBulk(newJournals);
      order.items.forEach(item => {
        const prod = updatedProducts.find(p => p.id === item.productId);
        if (prod) supabaseService.saveProduct(prod);
      });
    }

    get().addLog('ONLINE_ORDER_COMPLETE', 'FINANCE', `Pesanan Online ${order.orderNo} diselesaikan dan dibayar via ${paymentMethod}`);
    get().updateOrderStatus(orderId, 'COMPLETED');
  },

  sendChatMessage: (orderId, senderId, senderName, text) => {
    const newMessage: ChatMessage = {
      id: `msg_${Date.now()}`,
      tenantId: get().currentUser?.tenantId || 'tenant_default',
      orderId,
      senderId,
      senderName,
      text,
      timestamp: new Date().toISOString()
    };
    const updatedMsgs = [...get().chatMessages, newMessage];
    set({ chatMessages: updatedMsgs });
    saveStorage('ksa_chat_messages', updatedMsgs, get().currentUser?.tenantId);
  },

  // Checkout Implementation
  checkout: (options) => {
    const { paymentMethod, amountPaid, shippingFee = 0, customerId, promoId, pointsToRedeem, splitPayments, infaqContribution = 0 } = options;
    const { cart, currentUser, products, customers, promos, settings, addStockMovement } = get();
    if (cart.length === 0 || !currentUser) return null;

    // Dynamic pricing for wholesale
    const getDynamicPrice = (item: CartItem) => {
      if (item.isBox && item.product.hasBoxUnit) {
        return item.product.boxPrice || item.product.price;
      }
      if (item.product.isPromoActive && item.product.promoPrice) {
        return item.product.promoPrice;
      }
      if (item.product.wholesalePrice && item.product.wholesaleMinQty && item.quantity >= item.product.wholesaleMinQty) {
        return item.product.wholesalePrice;
      }
      return item.product.price;
    };

    const baseTotal = cart.reduce((sum, item) => sum + (getDynamicPrice(item) * item.quantity), 0);
    const totalCost = cart.reduce((sum, item) => sum + (item.product.costPrice * item.quantity), 0);

    // Apply promo
    const selectedPromo = promos.find(p => p.id === promoId);
    let discountAmount = 0;
    if (selectedPromo && selectedPromo.isActive && baseTotal >= selectedPromo.minPurchase) {
      if (selectedPromo.type === 'PERCENTAGE') {
        discountAmount = baseTotal * (selectedPromo.value / 100);
      } else {
        discountAmount = selectedPromo.value;
      }
    }

    const redeemed = pointsToRedeem || 0;
    const currentCustomer = customers.find(c => c.id === customerId);
    if (currentCustomer && redeemed > (currentCustomer.points || 0)) {
      return null;
    }
    const pointsDiscount = (settings.enablePoints !== false) ? (redeemed * (settings.pointRedemptionValue || 10)) : 0;
    let baseBill = Math.max(0, baseTotal - discountAmount - pointsDiscount) + shippingFee;
    let taxAmount = 0;
    if (settings.isTaxEnabled) {
      taxAmount = baseBill * (settings.taxRate / 100);
      baseBill += taxAmount;
    }
    
    // totalAmount represents the final bill to be paid including infaq
    let totalAmount = baseBill + infaqContribution;

    const marginContribution = baseBill - taxAmount - totalCost; // Tax and infaq are not profit

    let zakatContribution = 0;
    if (settings.enableCharityZakat !== false) {
      const zakatPct = (settings.charityZakatPercentage ?? 2.5) / 100;
      zakatContribution = marginContribution > 0 ? Math.round(marginContribution * zakatPct) : 0;
    }

    let actualPaid = splitPayments ? splitPayments.reduce((s, p) => s + p.amount, 0) : amountPaid;
    if (paymentMethod === 'KASBON') {
      actualPaid = 0;
    }
    const changeAmount = actualPaid > totalAmount ? actualPaid - totalAmount : 0;

    if (paymentMethod !== 'KASBON' && actualPaid < totalAmount) return null;

    const invDate = new Date();
    const yyyy = invDate.getFullYear();
    const mm = String(invDate.getMonth() + 1).padStart(2, '0');
    const dd = String(invDate.getDate()).padStart(2, '0');
    const invoiceNo = `INV-${yyyy}${mm}${dd}-${Math.floor(100 + Math.random() * 900)}`;
    const newTx: Transaction = {
      id: `tx_${Date.now()}`,
      tenantId: currentUser.tenantId || 'tenant_default',
      invoiceNo,
      timestamp: new Date().toISOString(),
      cashierName: currentUser.name,
      items: cart.map(item => ({
        productId: item.product.id,
        productName: item.isBox ? `${item.product.name} (Box)` : item.product.name,
        quantity: item.quantity,
        price: getDynamicPrice(item),
        costPrice: item.isBox ? (item.product.boxCostPrice || 0) : item.product.costPrice,
        targetNumber: item.targetNumber
      })),
      totalAmount,
      shippingFee,
      paymentMethod,
      amountPaid: actualPaid,
      changeAmount,
      zakatContribution,
      marginContribution,
      customerId,
      customerName: currentCustomer?.name,
      promoId,
      discountAmount,
      taxAmount,
      splitPayments,
      branchId: currentUser.branchId,
      pointsEarned: (paymentMethod !== 'KASBON' && settings.enablePoints !== false) ? Math.floor(baseBill / (settings.pointEarningRate || 1000)) : 0,
      pointsRedeemed: redeemed,
      pointsDiscount: pointsDiscount,
      infaqContribution: infaqContribution
    };

    // Deduct stocks
    const updatedProducts = products.map(prod => {
      // PPOB does not use stock
      if (prod.isPPOB) return prod;

      const relatedCartItems = cart.filter(c => c.product.id === prod.id);
      if (relatedCartItems.length > 0) {
        let totalDeductQty = 0;
        relatedCartItems.forEach(cartItem => {
          totalDeductQty += cartItem.isBox ? (cartItem.quantity * (prod.pcsPerBox || 1)) : cartItem.quantity;
        });
        const remainingStock = Math.max(0, prod.stock - totalDeductQty);
        const updated = { ...prod, stock: remainingStock };
        if (isSupabaseConfigured) { supabaseService.saveProduct(updated); }
        return updated;
      }
      return prod;
    });

    const updatedTxs = [newTx, ...get().transactions];
    set({
      products: updatedProducts,
      transactions: updatedTxs,
      cart: [],
      lastTransactionId: newTx.id
    });

    // Save to localStorage immediately
    saveStorage('ksa_products', updatedProducts, get().currentUser?.tenantId);
    saveStorage('ksa_transactions', updatedTxs, get().currentUser?.tenantId);
    saveStorage('ksa_cart', [], get().currentUser?.tenantId);
    saveStorage('ksa_last_transaction', newTx.id, get().currentUser?.tenantId);

    // Handle KASBON customer debt logic
    if (paymentMethod === 'KASBON' && customerId) {
      get().updateCustomer(customerId, { debtAmount: (currentCustomer?.debtAmount || 0) + totalAmount });
    }
    // Handle Customer Points
    if (customerId) {
      const earnedPoints = (paymentMethod !== 'KASBON' && settings.enablePoints !== false) ? Math.floor(baseBill / (settings.pointEarningRate || 1000)) : 0;
      get().updateCustomer(customerId, {
        points: Math.max(0, (currentCustomer?.points || 0) - redeemed + earnedPoints),
        totalPointsEarned: (currentCustomer?.totalPointsEarned || 0) + earnedPoints,
        totalPointsRedeemed: (currentCustomer?.totalPointsRedeemed || 0) + redeemed,
        lastPointsUpdate: new Date().toISOString().split('T')[0]
      });
    }

    // === JURNAL OTOMATIS dari Transaksi POS ===
    const now = new Date().toISOString();
    const jId = `je_${Date.now()}`;
    const journalEntries = get().journalEntries;

    let autoJournals: JournalEntry[] = [];

    const resolveCoa = (keyword: string, fallback: string) => {
      const coas = get().coaList;
      const exact = coas.find(c => c.code === fallback || c.code === fallback.split(' ')[0]);
      if (exact) return exact.code;
      const fuzzyName = coas.find(c => c.name.toLowerCase() === keyword.toLowerCase());
      if (fuzzyName) return fuzzyName.code;
      const partialName = coas.find(c => c.name.toLowerCase().includes(keyword.toLowerCase()));
      return partialName ? partialName.code : fallback;
    };

    const getPrimaryCashCoa = () => {
      const kasKecilCoa = get().coaList.find(c => c.code === '1102') || 
                          get().coaList.find(c => c.name.toLowerCase().includes('kas kecil')) ||
                          get().coaList.find(c => c.code === '1101');
      return kasKecilCoa ? kasKecilCoa.code : '1102';
    };

    const getPaymentCoa = (method: string) => {
      if (method === 'CASH') return getPrimaryCashCoa();
      if (method === 'QRIS_SHARIAH' || method === 'QRIS') return resolveCoa('qris', '1020');
      if (method === 'KASBON') return resolveCoa('piutang', '1030');
      if (method === 'EWALLET') return resolveCoa('dana', '1117');
      if (method === 'BANK_LAIN') return resolveCoa('bank', '1104');
      return resolveCoa('bank', '1103');
    };

    if (splitPayments && splitPayments.length > 0) {
      splitPayments.forEach((sp, i) => {
        const akunKas = getPaymentCoa(sp.method);
        autoJournals.push({
          id: `${jId}_${i + 1}`,
          tenantId: currentUser.tenantId || 'tenant_default',
          date: now,
          account: akunKas,
          description: `[Auto] Penjualan SPLIT (${sp.method}) dari ${invoiceNo}`,
          debit: sp.amount - (i === 0 ? changeAmount : 0),
          credit: 0,
          referenceId: newTx.id,
          referenceType: 'AUTO_TRANSAKSI' as JournalSourceType,
          createdBy: currentUser.name,
          branchId: currentUser.branchId
        });
      });
    } else {
      const akunKas = getPaymentCoa(paymentMethod);
      autoJournals.push({
        id: `${jId}_1`,
        tenantId: currentUser.tenantId || 'tenant_default',
        date: now,
        account: akunKas,
        description: `[Auto] Penjualan ${paymentMethod} dari ${invoiceNo}`,
        debit: totalAmount,
        credit: 0,
        referenceId: newTx.id,
        referenceType: 'AUTO_TRANSAKSI' as JournalSourceType,
        createdBy: currentUser.name,
        branchId: currentUser.branchId
      });
    }

    const revenueGroups: Record<string, number> = {};
    const cogsGroups: Record<string, number> = {};
    const productList = get().products;

    cart.forEach(item => {
      const prod = productList.find(p => p.id === item.product.id) || item.product;
      const sCoa = prod.salesCoaCode || (prod.isPPOB 
        ? (resolveCoa('ppob', '4105 Pendapatan Administrasi') || resolveCoa('administrasi', '4204 Pendapatan Layanan PPOB'))
        : (resolveCoa('penjualan', '4101 Margin Murabahah') || resolveCoa('pendapatan', '4200 Pendapatan Unit Usaha'))
      );
      const cCoa = prod.cogsCoaCode || resolveCoa('hpp', '5-1000 Beban Pokok Penjualan (HPP)');

      const rev = getDynamicPrice(item) * item.quantity;
      const cogs = (item.isBox ? (prod.boxCostPrice || 0) : prod.costPrice) * item.quantity;

      revenueGroups[sCoa] = (revenueGroups[sCoa] || 0) + rev;
      const isDukodu = prod.name.toLowerCase().includes('dukodu') || prod.category.toLowerCase().includes('internet');
      const invCoa = prod.isPPOB
        ? isDukodu ? resolveCoa('dana', '1-1054 Saldo Dana') : resolveCoa('radar', '1-1050 Saldo Radar Pulsa')
        : resolveCoa('persediaan', '1110 Persediaan Unit Toko');
      const key = `${cCoa}|${invCoa}`;
      cogsGroups[key] = (cogsGroups[key] || 0) + cogs;
    });

    const discountTotal = discountAmount + pointsDiscount;
    const discountFactor = baseTotal > 0 ? (baseTotal - discountTotal) / baseTotal : 1;

    let totalRevenueJournaled = 0;
    Object.entries(revenueGroups).forEach(([coa, amount], index, array) => {
      let netRev = Math.round(amount * discountFactor);
      if (index === array.length - 1) {
        netRev = (totalAmount - taxAmount) - totalRevenueJournaled;
      }
      totalRevenueJournaled += netRev;

      if (netRev > 0) {
        autoJournals.push({
          id: `${jId}_rev_${index}`,
          tenantId: currentUser.tenantId || 'tenant_default',
          date: now,
          account: coa,
          description: `[Auto] Pendapatan penjualan ${invoiceNo}`,
          debit: 0,
          credit: netRev,
          referenceId: newTx.id,
          referenceType: 'AUTO_TRANSAKSI' as JournalSourceType,
          createdBy: currentUser.name,
          branchId: currentUser.branchId
        });
      }
    });

    Object.entries(cogsGroups).forEach(([key, amount], index) => {
      const [cCoa, invCoa] = key.split('|');
      if (amount > 0) {
        autoJournals.push({
          id: `${jId}_cogs_${index}`,
          tenantId: currentUser.tenantId || 'tenant_default',
          date: now,
          account: cCoa,
          description: `[Auto] HPP ${invoiceNo}`,
          debit: amount,
          credit: 0,
          referenceId: newTx.id,
          referenceType: 'AUTO_TRANSAKSI' as JournalSourceType,
          createdBy: currentUser.name,
          branchId: currentUser.branchId
        });
        autoJournals.push({
          id: `${jId}_inv_${index}`,
          tenantId: currentUser.tenantId || 'tenant_default',
          date: now,
          account: invCoa,
          description: `[Auto] Keluar Saldo/Persediaan ${invoiceNo}`,
          debit: 0,
          credit: amount,
          referenceId: newTx.id,
          referenceType: 'AUTO_TRANSAKSI' as JournalSourceType,
          createdBy: currentUser.name,
          branchId: currentUser.branchId
        });
      }
    });

    if (taxAmount > 0) {
      autoJournals.push({
        id: `${jId}_tax`,
        tenantId: currentUser.tenantId || 'tenant_default',
        date: now,
        account: resolveCoa('pajak', 'HUTANG_PAJAK'),
        description: `[Auto] Pajak dari ${invoiceNo}`,
        debit: 0,
        credit: taxAmount,
        referenceId: newTx.id,
        referenceType: 'AUTO_TRANSAKSI' as JournalSourceType,
        createdBy: currentUser.name,
        branchId: currentUser.branchId
      });
    }

    const updatedJournals = [...autoJournals, ...journalEntries];
    set({ journalEntries: updatedJournals });
    saveStorage('ksa_journal_entries', updatedJournals, get().currentUser?.tenantId);
    // === END JURNAL OTOMATIS ===

    get().addLog(
      'POS_TRANSACTION',
      'POS',
      `Penjualan sukses ${invoiceNo} senilai Rp ${totalAmount.toLocaleString('id-ID')} via ${paymentMethod} oleh ${currentUser.name}`
    );

    if (isSupabaseConfigured) {
      supabaseService.saveTransaction(newTx);
      (supabaseService as any).saveJournalEntriesBulk(autoJournals);
    }
    return newTx;
  },

  // CRUD Products/Stock
  addProduct: (newProd) => {
    const id = `prod_${Date.now()}`;
    const product: Product = { ...newProd, id };
    const updated = [...get().products, product];
    set({ products: updated });
    saveStorage('ksa_products', updated, get().currentUser?.tenantId);
    get().addLog('PRODUCT_ADD', 'INVENTORY', `Menambah produk baru: ${product.name} [SKU: ${product.sku}]`);

    if (isSupabaseConfigured) {
      supabaseService.saveProduct(product);
    }
    // Background: generate image for product if not provided
    (async () => {
      try {
        const { generateProductImage } = await import('../lib/ai');
        if (!product.image) {
          const img = await generateProductImage(product.name);
          const updatedProd = { ...product, image: img };
          // update store & persistence
          const after = get().products.map(p => p.id === updatedProd.id ? updatedProd : p);
          set({ products: after });
          saveStorage('ksa_products', after, get().currentUser?.tenantId);
          get().addLog('PRODUCT_IMAGE_GENERATED', 'INVENTORY', `Gambar di-generate otomatis untuk produk: ${product.name}`);
          if (isSupabaseConfigured) supabaseService.saveProduct(updatedProd);
        }
      } catch (e) {
        // ignore image generation errors
      }
    })();
  },

  addProductsBulk: (newProds) => {
    const startId = Date.now();
    const products: Product[] = newProds.map((p, idx) => ({
      ...p,
      id: `prod_${startId}_${idx}`
    }));
    const updated = [...get().products, ...products];
    set({ products: updated });
    saveStorage('ksa_products', updated, get().currentUser?.tenantId);
    get().addLog('PRODUCT_BULK_ADD', 'INVENTORY', `Mengimpor ${products.length} produk secara massal`);

    if (isSupabaseConfigured) {
      supabaseService.saveProductsBulk(products);
    }

    // Enqueue image generation for products without images and start background processor.
    try {
      const tenant = get().currentUser?.tenantId;
      const queueKey = tenant ? 'ksa_image_queue' : 'ksa_image_queue';
      const existingQueue = (getStorage(queueKey, tenant) as string[]) || [];
      const idsToEnqueue = products.filter(p => !p.image).map(p => p.id);
      const newQueue = Array.from(new Set([...existingQueue, ...idsToEnqueue]));
      saveStorage(queueKey, newQueue, tenant);
      // schedule processor shortly
      setTimeout(() => {
        try { get().processImageQueue(); } catch (e) { }
      }, 200);
    } catch (e) { }
  },

  updateProduct: (updatedProd) => {
    const oldProd = get().products.find(p => p.id === updatedProd.id);
    const updated = get().products.map(p => p.id === updatedProd.id ? updatedProd : p);
    set({
      products: updated
    });
    saveStorage('ksa_products', updated, get().currentUser?.tenantId);
    get().addLog('PRODUCT_UPDATE', 'INVENTORY', `Ubah informasi produk: ${updatedProd.name}`);

    // Check for Restock Notification
    if (oldProd && oldProd.stock <= 0 && updatedProd.stock > 0) {
      get().addNotification({
        title: 'Barang Berhasil Di-restock',
        message: `Stok untuk ${updatedProd.name} (SKU: ${updatedProd.sku}) telah diperbarui dari Habis menjadi ${updatedProd.stock} pcs.`,
        type: 'INFO',
        link: '/inventory'
      });
    }

    if (isSupabaseConfigured) {
      supabaseService.saveProduct(updatedProd);
    }
  },

  // Image generation queue stored per-tenant to allow gradual background processing
  imageQueue: getStorage('ksa_image_queue', undefined) || [],
  enqueueImageGeneration: (productId: string) => {
    try {
      const tenant = get().currentUser?.tenantId;
      const qKey = 'ksa_image_queue';
      const q = (getStorage(qKey, tenant) as string[]) || [];
      if (!q.includes(productId)) {
        const updatedQ = [...q, productId];
        saveStorage(qKey, updatedQ, tenant);
        set({ imageQueue: updatedQ });
        setTimeout(() => { try { get().processImageQueue(); } catch (e) { } }, 200);
      }
    } catch (e) { }
  },

  processImageQueue: async () => {
    if (imageWorkerRunning) return;
    imageWorkerRunning = true;
    try {
      const tenant = get().currentUser?.tenantId;
      const qKey = 'ksa_image_queue';
      let queue = (getStorage(qKey, tenant) as string[]) || [];
      set({ imageQueue: queue });

      const { generateProductImage } = await import('../lib/ai');

      const concurrency = 2;
      const delayMs = 400;

      while (queue.length > 0) {
        // take a small batch
        const batch = queue.slice(0, concurrency);
        const promises = batch.map(async (prodId) => {
          try {
            const prod = get().products.find(p => p.id === prodId);
            if (!prod) return;
            const img = await generateProductImage(prod.name);

            let finalImg = img;
            if (finalImg && finalImg.startsWith('data:') && isSupabaseConfigured) {
              // upload data URL to storage to get URL
              try {
                const file = dataUrlToFile(finalImg, `${prodId}.jpg`);
                const uploadPath = `products/${prodId}_${Date.now()}.jpg`;
                const url = await uploadImageToStorage(file, 'product-images', uploadPath, finalImg as any);
                if (url) finalImg = url;
              } catch (err) {
                // fallback keep dataUrl
              }
            }

            const updatedProd = { ...prod, image: finalImg };
            const after = get().products.map(pp => pp.id === updatedProd.id ? updatedProd : pp);
            set({ products: after });
            saveStorage('ksa_products', after, tenant);
            get().addLog('PRODUCT_IMAGE_GENERATED', 'INVENTORY', `Gambar di-generate otomatis (queue) untuk produk: ${prod.name}`);
            if (isSupabaseConfigured) supabaseService.saveProduct(updatedProd);
          } catch (err) {
            // ignore per-item errors
          }
        });

        await Promise.all(promises);

        // remove processed ids from queue and persist
        queue = queue.slice(batch.length);
        saveStorage(qKey, queue, tenant);
        set({ imageQueue: queue });

        // small delay to yield to main thread and network
        await new Promise(res => setTimeout(res, delayMs));
      }
    } catch (err) {
      // ignore
    } finally {
      imageWorkerRunning = false;
    }
  },

  deleteProduct: (id) => {
    const prod = get().products.find(p => p.id === id);
    const updated = get().products.filter(p => p.id !== id);
    set({ products: updated });
    saveStorage('ksa_products', updated, get().currentUser?.tenantId);
    if (prod) {
      get().addLog('PRODUCT_DELETE', 'INVENTORY', `Menghapus produk: ${prod.name}`);
    }

    if (isSupabaseConfigured) {
      supabaseService.deleteProduct(id);
    }
  },

  clearProducts: () => {
    const tenantId = get().currentUser?.tenantId || 'tenant_default';
    set({ products: [] });
    saveStorage('ksa_products', [], tenantId);
    localStorage.removeItem('ksa_products');
    localStorage.removeItem(`ksa_products__${tenantId}`);
    get().addLog('PRODUCTS_CLEAR', 'INVENTORY', 'Menghapus semua produk inventori untuk tenant ' + tenantId);

    if (isSupabaseConfigured) {
      supabaseService.deleteProductsByTenant(tenantId);
    }
  },

  adjustStock: (productId, amount) => {
    const prod = get().products.find(p => p.id === productId);
    if (!prod) return;

    const updated = { ...prod, stock: Math.max(0, prod.stock + amount) };
    const updatedList = get().products.map(p => p.id === productId ? updated : p);
    set({
      products: updatedList
    });
    saveStorage('ksa_products', updatedList, get().currentUser?.tenantId);

    // Check for Restock Notification
    if (prod.stock <= 0 && updated.stock > 0) {
      get().addNotification({
        title: 'Barang Berhasil Di-restock',
        message: `Stok untuk ${prod.name} (SKU: ${prod.sku}) telah diperbarui dari Habis menjadi ${updated.stock} pcs.`,
        type: 'INFO',
        link: '/inventory'
      });
    }

    // Log stock movement
    get().addStockMovement({
      tenantId: get().currentUser?.tenantId || 'tenant_default',
      productId,
      type: amount > 0 ? 'IN' : 'OUT',
      qty: Math.abs(amount),
      reason: 'Penyesuaian Manual / Opname',
      branchId: prod.branchId
    });

    get().addLog('STOCK_ADJUST', 'INVENTORY', `Penyesuaian stok ${prod.name} sejumlah ${amount > 0 ? '+' : ''}${amount}`);

    // Generate Journal Entries for Financial Report
    const totalValue = Math.abs(amount) * (prod.costPrice || 0);
    if (totalValue > 0) {
      const now = new Date().toISOString();
      const currentUser = get().currentUser;
      const refId = `opname_${Date.now()}`;

      const tenantId = prod.tenantId || currentUser?.tenantId || 'tenant_default';
      if (amount < 0) {
        // Stock reduced (loss/shrinkage)
        get().addJournalEntry({
          tenantId,
          date: now,
          account: '5-1000',
          description: `[Auto] Selisih kurang stok opname: ${prod.name} (${Math.abs(amount)} pcs)`,
          debit: totalValue,
          credit: 0,
          referenceId: refId,
          referenceType: 'MANUAL',
          createdBy: currentUser?.name || 'System'
        });
        get().addJournalEntry({
          tenantId,
          date: now,
          account: '1110',
          description: `[Auto] Selisih kurang stok opname: ${prod.name} (${Math.abs(amount)} pcs)`,
          debit: 0,
          credit: totalValue,
          referenceId: refId,
          referenceType: 'MANUAL',
          createdBy: currentUser?.name || 'System'
        });
      } else {
        // Stock increased (gain)
        get().addJournalEntry({
          tenantId,
          date: now,
          account: '1110',
          description: `[Auto] Selisih lebih stok opname: ${prod.name} (${Math.abs(amount)} pcs)`,
          debit: totalValue,
          credit: 0,
          referenceId: refId,
          referenceType: 'MANUAL',
          createdBy: currentUser?.name || 'System'
        });
        get().addJournalEntry({
          tenantId,
          date: now,
          account: '4-1000',
          description: `[Auto] Selisih lebih stok opname: ${prod.name} (${Math.abs(amount)} pcs)`,
          debit: 0,
          credit: totalValue,
          referenceId: refId,
          referenceType: 'MANUAL',
          createdBy: currentUser?.name || 'System'
        });
      }
    }

    if (isSupabaseConfigured) {
      supabaseService.saveProduct(updated);
    }
  },

  // Zakat Calculator Records
  addZakatRecord: (record) => {
    const newRecord: ZakatCalculation = {
      ...record,
      id: `zk_${Date.now()}`,
      timestamp: new Date().toISOString()
    };
    const updated = [newRecord, ...get().zakatRecords];
    set({ zakatRecords: updated });
    saveStorage('ksa_zakat_records', updated, get().currentUser?.tenantId);
    get().addLog(
      'ZAKAT_CALCULATION',
      'ZAKAT',
      `Menyimpan kalkulasi zakat perdagangan dengan nilai harta bersih Rp ${record.netWealth.toLocaleString('id-ID')}`
    );

    if (isSupabaseConfigured) {
      supabaseService.saveZakatRecord(newRecord);
    }
  },

  // Zakat Distributions
  addZakatDistribution: (dist) => {
    const newDist: ZakatDistribution = {
      ...dist,
      id: `zkd_${Date.now()}`,
      timestamp: new Date().toISOString()
    };
    const updated = [newDist, ...get().zakatDistributions];
    set({ zakatDistributions: updated });
    saveStorage('ksa_zakat_distributions', updated, get().currentUser?.tenantId);
    get().addLog(
      'ZAKAT_DISTRIBUTION',
      'ZAKAT',
      `Penyaluran Zakat & ESG: Rp ${dist.amount.toLocaleString('id-ID')} disalurkan kepada ${dist.recipient} (${dist.esgCategory})`
    );

    if (isSupabaseConfigured) {
      supabaseService.saveZakatDistribution(newDist);
    }
  },

  registerUser: (userData) => {
    const { users } = get();
    if (users.find(u => u.username === userData.username)) {
      return false; // username sudah dipakai
    }
    const isPelanggan = userData.role === 'PELANGGAN';
    const newUser: UserAccount = {
      ...userData,
      id: `usr_${Date.now()}`,
      createdAt: new Date().toISOString(),
      isActive: true,
      isApproved: isPelanggan ? true : false,
      role: userData.role || 'CASHIER'
    };
    const updated = [...users, newUser];
    set({ users: updated });
    saveStorage('ksa_users', updated);

    const statusText = isPelanggan ? 'AKTIF' : 'PENDING';
    get().addLog('USER_REGISTER', 'SYSTEM', `Pendaftaran akun baru (${statusText}): ${newUser.name} (@${newUser.username})`);

    // Create Customer profile dynamically for PELANGGAN
    if (isPelanggan) {
      const customerExists = get().customers.some(c => c.name === newUser.name || c.phone === newUser.phone);
      if (!customerExists) {
        const newCustomer: Customer = {
          id: `cust_${Date.now()}`,
          tenantId: newUser.tenantId || 'tenant_default',
          name: newUser.name,
          phone: newUser.phone || '',
          points: 0,
          debtAmount: 0,
          createdAt: new Date().toISOString(),
          branchId: get().currentUser?.branchId,
          isKoperasiMember: newUser.isKoperasiMember
        };
        const updatedCustomers = [...get().customers, newCustomer];
        set({ customers: updatedCustomers });
        saveStorage('ksa_customers', updatedCustomers, get().currentUser?.tenantId);
        if (isSupabaseConfigured) {
          supabaseService.saveCustomer(newCustomer);
        }
      }
    }

    if (isSupabaseConfigured) {
      supabaseService.saveUser(newUser);
    }
    return true;
  },

  approveUser: (id, approverName) => {
    const { users } = get();
    const updated = users.map(u => u.id === id ? {
      ...u,
      isApproved: true,
      approvedBy: approverName,
      approvedAt: new Date().toISOString()
    } : u);
    set({ users: updated });
    saveStorage('ksa_users', updated);
    const approvedUser = updated.find(u => u.id === id);
    get().addLog('USER_APPROVE', 'SYSTEM', `Akun disetujui: ${approvedUser?.name} (@${approvedUser?.username}) oleh ${approverName}`);

    if (isSupabaseConfigured && approvedUser) {
      supabaseService.saveUser(approvedUser);
    }
  },

  rejectUser: (id) => {
    const { users } = get();
    const rejected = users.find(u => u.id === id);
    const updated = users.filter(u => u.id !== id);
    set({ users: updated });
    saveStorage('ksa_users', updated);
    get().addLog('USER_REJECT', 'SYSTEM', `Pendaftaran ditolak: ${rejected?.name} (@${rejected?.username})`);

    if (isSupabaseConfigured) {
      supabaseService.deleteUser(id);
    }
  },

  updateUser: (id, updates) => {
    const { users, currentUser } = get();
    const updated = users.map(u => u.id === id ? { ...u, ...updates } : u);
    set({ users: updated });
    saveStorage('ksa_users', updated);
    get().addLog('USER_UPDATE', 'SYSTEM', `Update data akun ID: ${id}`);

    const modifiedUser = updated.find(u => u.id === id);
    if (currentUser && modifiedUser && currentUser.username === modifiedUser.username) {
      const newCurrentUser = { name: modifiedUser.name, username: modifiedUser.username, role: modifiedUser.role, branchId: modifiedUser.branchId, tenantId: modifiedUser.tenantId };
      set({ currentUser: newCurrentUser });
      localStorage.setItem('ksa_current_user', JSON.stringify(newCurrentUser));
    }

    if (isSupabaseConfigured && modifiedUser) {
      supabaseService.saveUser(modifiedUser);
    }
  },

  deleteUser: (id) => {
    const { users } = get();
    const updated = users.map(u => u.id === id ? { ...u, isActive: false, isApproved: false } : u);
    set({ users: updated });
    saveStorage('ksa_users', updated);
    get().addLog('USER_DELETE', 'SYSTEM', `Penghapusan (Nonaktif) akun ID: ${id}`);

    if (isSupabaseConfigured) {
      const user = updated.find(u => u.id === id);
      if (user) supabaseService.saveUser(user);
    }
  },

  addPurchaseOrder: (poData) => {
    const { currentUser } = get();
    const newPo: PurchaseOrder = {
      tenantId: currentUser?.tenantId || 'tenant_default',
      ...poData,
      id: `po_${Date.now()}`
    };
    const updated = [newPo, ...get().purchaseOrders];
    set({ purchaseOrders: updated });
    saveStorage('ksa_purchase_orders', updated, get().currentUser?.tenantId);
    get().addLog('PO_CREATE', 'INVENTORY', `Membuat PO baru: ${newPo.poNumber} ke ${newPo.supplier} senilai Rp ${newPo.totalAmount.toLocaleString('id-ID')}`);

    if (isSupabaseConfigured) {
      (supabaseService as any).savePurchaseOrder(newPo);
    }

    // === JURNAL OTOMATIS dari Purchase Order ===
    const now = new Date().toISOString();
    const poJournals: JournalEntry[] = [
      {
        id: `je_${Date.now()}_po1`,
        tenantId: currentUser?.tenantId || 'tenant_default',
        date: now,
        account: 'PERSEDIAAN',
        description: `[Auto] PO Pembelian ${newPo.poNumber} dari ${newPo.supplier}`,
        debit: newPo.totalAmount,
        credit: 0,
        referenceId: newPo.id,
        referenceType: 'AUTO_PO' as JournalSourceType,
        createdBy: currentUser?.name || 'System'
      },
      {
        id: `je_${Date.now()}_po2`,
        tenantId: currentUser?.tenantId || 'tenant_default',
        date: now,
        account: 'HUTANG',
        description: `[Auto] Hutang usaha ke ${newPo.supplier} (${newPo.poNumber})`,
        debit: 0,
        credit: newPo.totalAmount,
        referenceId: newPo.id,
        referenceType: 'AUTO_PO' as JournalSourceType,
        createdBy: currentUser?.name || 'System'
      }
    ];
    const updatedJournals = [...poJournals, ...get().journalEntries];
    set({ journalEntries: updatedJournals });
    saveStorage('ksa_journal_entries', updatedJournals, get().currentUser?.tenantId);

    if (isSupabaseConfigured) {
      poJournals.forEach(j => (supabaseService as any).saveJournalEntry(j));
    }
    // === END JURNAL OTOMATIS ===
  },

  updatePurchaseOrder: (id, updates) => {
    const updated = get().purchaseOrders.map(p => p.id === id ? { ...p, ...updates } : p);
    set({ purchaseOrders: updated });
    saveStorage('ksa_purchase_orders', updated, get().currentUser?.tenantId);
    get().addLog('PO_UPDATE', 'INVENTORY', `Update PO ID: ${id}`);

    if (isSupabaseConfigured) {
      const updatedPo = updated.find(p => p.id === id);
      if (updatedPo) (supabaseService as any).savePurchaseOrder(updatedPo);
    }
  },

  addJournalEntry: (entryData) => {
    const newEntry: JournalEntry = {
      tenantId: get().currentUser?.tenantId || 'tenant_default',
      ...entryData,
      id: `je_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`
    };
    const updated = [newEntry, ...get().journalEntries];
    const currentSnapshot = get().pettyCashSnapshot;
    const is1102 = (acc?: string) => {
      if (!acc) return false;
      const rawAcc = String(acc).trim();
      const match = rawAcc.match(/^(\d+[\d-]*)/);
      const code = match ? match[1] : (rawAcc.includes(' - ') ? rawAcc.split(' - ')[0].trim() : rawAcc);
      return code === '1102' || rawAcc.toLowerCase().includes('kas kecil');
    };
    const nextSnapshot = currentSnapshot !== null && is1102(newEntry.account)
      ? currentSnapshot + (Number(newEntry.debit) || 0) - (Number(newEntry.credit) || 0)
      : currentSnapshot;
    set({ journalEntries: updated, pettyCashSnapshot: nextSnapshot });
    saveStorage('ksa_journal_entries', updated, get().currentUser?.tenantId);
    get().addLog('JOURNAL_ENTRY', 'FINANCE', `Mencatat Jurnal: ${newEntry.description}`);

    if (isSupabaseConfigured) {
      supabaseService.saveJournalEntry(newEntry);
    }
  },

  addJournalEntries: (entriesData) => {
    if (!entriesData || entriesData.length === 0) return;

    const tenantId = get().currentUser?.tenantId || 'tenant_default';
    const newEntries: JournalEntry[] = entriesData.map((data, idx) => ({
      ...data,
      tenantId,
      id: `je_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 8)}`
    }));

    const updated = [...newEntries, ...get().journalEntries];
    const currentSnapshot = get().pettyCashSnapshot;
    let nextSnapshot = currentSnapshot;
    if (currentSnapshot !== null) {
      for (const e of newEntries) {
        const rawAcc = String(e.account || '').trim();
        const match = rawAcc.match(/^(\d+[\d-]*)/);
        const code = match ? match[1] : (rawAcc.includes(' - ') ? rawAcc.split(' - ')[0].trim() : rawAcc);
        if (code === '1102' || rawAcc.toLowerCase().includes('kas kecil')) {
          nextSnapshot = (nextSnapshot ?? 0) + (Number(e.debit) || 0) - (Number(e.credit) || 0);
        }
      }
    }
    set({ journalEntries: updated, pettyCashSnapshot: nextSnapshot });
    saveStorage('ksa_journal_entries', updated, tenantId);
    get().addLog('JOURNAL_ENTRY', 'FINANCE', `Mencatat ${newEntries.length} Jurnal secara massal`);

    if (isSupabaseConfigured) {
      (supabaseService as any).saveJournalEntriesBulk(newEntries);
    }
  },

  deleteJournalEntryByRef: (refId) => {
    const { journalEntries, currentUser, addLog, pettyCashSnapshot } = get();
    const removed = journalEntries.filter(j => j.referenceId === refId);
    const updated = journalEntries.filter(j => j.referenceId !== refId);
    let nextSnapshot = pettyCashSnapshot;
    if (pettyCashSnapshot !== null) {
      for (const r of removed) {
        const rawAcc = String(r.account || '').trim();
        const match = rawAcc.match(/^(\d+[\d-]*)/);
        const code = match ? match[1] : (rawAcc.includes(' - ') ? rawAcc.split(' - ')[0].trim() : rawAcc);
        if (code === '1102' || rawAcc.toLowerCase().includes('kas kecil')) {
          nextSnapshot = (nextSnapshot ?? 0) - ((Number(r.debit) || 0) - (Number(r.credit) || 0));
        }
      }
    }
    set({ journalEntries: updated, pettyCashSnapshot: nextSnapshot });
    saveStorage('ksa_journal_entries', updated, currentUser?.tenantId);
    addLog('JOURNAL_ENTRY', 'FINANCE', `Menghapus Group Jurnal: ${refId}`);

    if (isSupabaseConfigured) {
      supabaseService.deleteJournalEntryByRef(refId);
    }
  },

  addExpense: (expenseData) => {
    const { currentUser, expenses, coaList } = get();
    const newExpense: Expense = {
      tenantId: currentUser?.tenantId || 'tenant_default',
      ...expenseData,
      id: `exp_${Date.now()}`,
      createdBy: currentUser ? currentUser.name : 'System'
    };
    const updated = [newExpense, ...expenses];
    set({ expenses: updated });
    saveStorage('ksa_expenses', updated, get().currentUser?.tenantId);
    get().addLog('EXPENSE_ADD', 'FINANCE', `Mencatat pengeluaran: ${newExpense.description} Rp ${newExpense.amount.toLocaleString('id-ID')} oleh ${newExpense.createdBy}`);

    // === JURNAL OTOMATIS dari Pengeluaran ===
    const now = new Date().toISOString();
    const kasKecilCoa = coaList.find(c => c.name.toLowerCase().includes('kas kecil') || c.code === '1102') || coaList.find(c => c.code === '1101');
    const kasAccount = expenseData.kasAccountId || (kasKecilCoa ? kasKecilCoa.code : '1101');
    const bebanAccount = (expenseData as any).coaId || '5400';

    const isIncome = newExpense.amount < 0;
    const absAmount = Math.abs(newExpense.amount);

    const expJournals: JournalEntry[] = [
      {
        id: `je_${Date.now()}_exp1_${Math.random().toString(36).substring(2, 8)}`,
        tenantId: currentUser?.tenantId || 'tenant_default',
        date: now,
        account: bebanAccount,
        description: `[Auto] Beban ${newExpense.category}: ${newExpense.description}`,
        debit: isIncome ? 0 : absAmount,
        credit: isIncome ? absAmount : 0,
        referenceId: newExpense.id,
        referenceType: 'AUTO_BEBAN' as JournalSourceType,
        createdBy: newExpense.createdBy
      },
      {
        id: `je_${Date.now()}_exp2_${Math.random().toString(36).substring(2, 8)}`,
        tenantId: currentUser?.tenantId || 'tenant_default',
        date: now,
        account: kasAccount,
        description: `[Auto] Kas ${isIncome ? 'masuk dari' : 'keluar untuk'} ${newExpense.description}`,
        debit: isIncome ? absAmount : 0,
        credit: isIncome ? 0 : absAmount,
        referenceId: newExpense.id,
        referenceType: 'AUTO_BEBAN' as JournalSourceType,
        createdBy: newExpense.createdBy
      }
    ];
    const updatedJournals = [...expJournals, ...get().journalEntries];
    set({ journalEntries: updatedJournals });
    saveStorage('ksa_journal_entries', updatedJournals, get().currentUser?.tenantId);

    if (isSupabaseConfigured) {
      supabaseService.saveExpense(newExpense);
      expJournals.forEach(j => supabaseService.saveJournalEntry(j));
    }
    // === END JURNAL OTOMATIS ===
  },

  updateExpense: (id, updates) => {
    const { currentUser, expenses, journalEntries, coaList } = get();
    const existingExpense = expenses.find(e => e.id === id);
    if (!existingExpense) return;

    const updatedExpense = { ...existingExpense, ...updates };
    const updatedExpenses = expenses.map(e => e.id === id ? updatedExpense : e);
    
    // Delete old journal entries
    const updatedJournalsRaw = journalEntries.filter(j => j.referenceId !== id);
    
    // Create new journal entries
    const kasAccount = updatedExpense.kasAccountId || '1101';
    const bebanAccount = updatedExpense.coaId || '5400';

    const isIncome = updatedExpense.amount < 0;
    const absAmount = Math.abs(updatedExpense.amount);

    const expJournals: import('../types').JournalEntry[] = [
      {
        id: `je_${Date.now()}_exp1_${Math.random().toString(36).substring(2, 8)}`,
        tenantId: currentUser?.tenantId || 'tenant_default',
        date: updatedExpense.date,
        account: bebanAccount,
        description: `[Auto] Beban ${updatedExpense.category}: ${updatedExpense.description}`,
        debit: isIncome ? 0 : absAmount,
        credit: isIncome ? absAmount : 0,
        referenceId: updatedExpense.id,
        referenceType: 'AUTO_BEBAN' as import('../types').JournalSourceType,
        createdBy: updatedExpense.createdBy,
        branchId: updatedExpense.branchId
      },
      {
        id: `je_${Date.now()}_exp2_${Math.random().toString(36).substring(2, 8)}`,
        tenantId: currentUser?.tenantId || 'tenant_default',
        date: updatedExpense.date,
        account: kasAccount,
        description: `[Auto] Kas ${isIncome ? 'masuk dari' : 'keluar untuk'} ${updatedExpense.description}`,
        debit: isIncome ? absAmount : 0,
        credit: isIncome ? 0 : absAmount,
        referenceId: updatedExpense.id,
        referenceType: 'AUTO_BEBAN' as import('../types').JournalSourceType,
        createdBy: updatedExpense.createdBy,
        branchId: updatedExpense.branchId
      }
    ];

    const finalJournals = [...expJournals, ...updatedJournalsRaw];

    set({ expenses: updatedExpenses, journalEntries: finalJournals });
    saveStorage('ksa_expenses', updatedExpenses, currentUser?.tenantId);
    saveStorage('ksa_journal_entries', finalJournals, currentUser?.tenantId);

    get().addLog('EXPENSE_UPDATE', 'FINANCE', `Mengupdate pengeluaran: ${updatedExpense.description}`);

    if (typeof isSupabaseConfigured !== 'undefined' && isSupabaseConfigured) {
      (supabaseService as any).saveExpense(updatedExpense);
      (supabaseService as any).deleteJournalEntryByRef(id);
      expJournals.forEach(j => (supabaseService as any).saveJournalEntry(j));
    }
  },

  deleteExpense: (id) => {
    const { expenses } = get();
    const exp = expenses.find(e => e.id === id);
    const updated = expenses.filter(e => e.id !== id);
    set({ expenses: updated });
    saveStorage('ksa_expenses', updated, get().currentUser?.tenantId);
    if (isSupabaseConfigured) {
      supabaseService.deleteExpense(id);
    }
    if (exp) {
      get().addLog('EXPENSE_DELETE', 'FINANCE', `Menghapus pengeluaran: ${exp.description}`);
    }
  },

  getCalculatedPettyCash: () => {
    const { journalEntries, coaList, isFullAccountingLoaded, pettyCashSnapshot } = get();
    if (!isFullAccountingLoaded && pettyCashSnapshot !== null) {
      return pettyCashSnapshot;
    }
    // Estimasi Tunai di Laci is now Kas Kecil (1102) per user request
    const kasKecilCoa = coaList.find(c => c.code === '1102') || 
                        coaList.find(c => c.name.toLowerCase().includes('kas kecil'));
    const kasAccount = kasKecilCoa ? kasKecilCoa.code : '1102';

    return (journalEntries || []).reduce((sum, j) => {
      if (!j.account) return sum;
      const rawAcc = String(j.account).trim();
      const match = rawAcc.match(/^(\d+[\d-]*)/);
      const entryAccCode = match ? match[1] : (rawAcc.includes(' - ') ? rawAcc.split(' - ')[0].trim() : rawAcc);
      
      if (entryAccCode === kasAccount || entryAccCode === '1102' || rawAcc.toLowerCase().includes('kas kecil') ) {
        return sum + (Number(j.debit) || 0) - (Number(j.credit) || 0);
      }
      return sum;
    }, 0);
  },

  addPettyCashDeposit: (amount, description) => {
    const { currentUser, addLog, addJournalEntry } = get();
    const refId = `TOPUP_${Date.now()}`;
    const isoDate = new Date().toISOString();

    addJournalEntry({
      tenantId: currentUser?.tenantId || 'tenant_default',
      date: isoDate,
      account: '1102 - Kas Kecil',
      description: `[Top Up] ${description}`,
      debit: amount,
      credit: 0,
      referenceId: refId,
      referenceType: 'MANUAL',
      createdBy: currentUser?.name || 'System'
    });

    addJournalEntry({
      tenantId: currentUser?.tenantId || 'tenant_default',
      date: isoDate,
      account: '3100 - Modal Anggota',
      description: `[Top Up] ${description}`,
      debit: 0,
      credit: amount,
      referenceId: refId,
      referenceType: 'MANUAL',
      createdBy: currentUser?.name || 'System'
    });

    addLog('PETTY_CASH_TOPUP', 'FINANCE', `Top Up Kas Kecil: ${description} (Rp ${amount.toLocaleString('id-ID')}) oleh ${currentUser?.name || 'System'}`);
  },

  addClosing: (closing) => {
    const { currentUser } = get();
    if (!currentUser) return;
    const newClosing: ClosingRecord = {
      tenantId: currentUser.tenantId || 'tenant_default',
      ...closing,
      id: `cls_${Date.now()}`,
      timestamp: new Date().toISOString(),
      createdBy: currentUser.name
    };
    const updated = [newClosing, ...get().closings];
    set({ closings: updated });
    saveStorage('ksa_closings', updated, get().currentUser?.tenantId);
    get().addLog('CLOSING_PERFORMED', 'FINANCE', `Melakukan penutupan buku (${newClosing.type}) pada ${newClosing.date}. Laba Bersih: Rp ${newClosing.netProfit.toLocaleString('id-ID')}`);
  },

  addShiftClosing: async (closing) => {
    const { currentUser } = get();
    if (!currentUser) return null;
    const nowIso = new Date().toISOString();
    const newShiftClosing: ShiftClosingRecord = {
      ...closing,
      id: `cls_shift_${Date.now()}`,
      tenantId: currentUser.tenantId || 'tenant_default',
      createdAt: nowIso
    };
    const updated = [newShiftClosing, ...(get().shiftClosings || [])];
    set({ shiftClosings: updated });
    saveStorage('ksa_shift_closings', updated, currentUser.tenantId);

    if (isSupabaseConfigured) {
      await supabaseService.saveClosing(newShiftClosing);
    }
    return newShiftClosing;
  },

  clearAllData: () => {
    const tenantId = get().currentUser?.tenantId;

    // Clear only transactional and product data
    const emptyState = {
      products: [],
      transactions: [],
      onlineOrders: [],
      chatMessages: [],
      auditLogs: [],
      zakatRecords: [],
      zakatDistributions: [],
      expenses: [],
      closings: [],
      shiftClosings: [],
      purchaseOrders: [],
      journalEntries: [],
      customers: [],
      suppliers: [],
      promos: [],
      banners: [],
      attendances: [],
      stockMovements: []
    };

    set(emptyState);

    // Update local storage
    const keysToClear = [
      'ksa_products', 'ksa_transactions', 'ksa_online_orders', 'ksa_chat_messages',
      'ksa_audit_logs', 'ksa_zakat_records', 'ksa_zakat_distributions', 'ksa_expenses',
      'ksa_closings', 'ksa_shift_closings', 'ksa_purchase_orders', 'ksa_journal_entries', 'ksa_customers',
      'ksa_suppliers', 'ksa_promos', 'ksa_banners', 'ksa_attendances', 'ksa_stock_movements'
    ];

    keysToClear.forEach(key => {
      saveStorage(key, [], tenantId);
    });

    get().addLog('SYSTEM_RESET', 'SYSTEM', 'Seluruh data uji coba telah dihapus');

    if (isSupabaseConfigured && tenantId) {
      supabaseService.clearAllDatabase(tenantId);
    }
  },

  // Add Log implementation
  addLog: (action, category, details) => {
    const { currentUser } = get();
    const log: AuditLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      tenantId: currentUser?.tenantId || 'tenant_default',
      timestamp: new Date().toISOString(),
      user: currentUser ? currentUser.name : 'System (Anonym)',
      action,
      category,
      details,
      ipAddress: '192.168.1.15'
    };
    const updated = [log, ...get().auditLogs];
    set({ auditLogs: updated });
    saveStorage('ksa_audit_logs', updated, get().currentUser?.tenantId);

    if (isSupabaseConfigured) {
      supabaseService.saveAuditLog(log);
    }
  },

  deleteAuditLogs: async (startDateStr: string, endDateStr: string) => {
    // 1. Delete from local state & storage
    const currentLogs = get().auditLogs;
    const updatedLogs = currentLogs.filter(log => {
      // Keep logs that are OUTSIDE the date range
      return log.timestamp < startDateStr || log.timestamp > endDateStr;
    });

    set({ auditLogs: updatedLogs });
    saveStorage('ksa_audit_logs', updatedLogs, get().currentUser?.tenantId);

    // 2. Delete from Supabase cloud
    if (isSupabaseConfigured && (supabaseService as any).deleteAuditLogs) {
      await (supabaseService as any).deleteAuditLogs(startDateStr, endDateStr);
    }
  },

  // Supabase Syncing on startup
  initializeStore: async (options?: { showLoading?: boolean; catalogOnly?: boolean }) => {
    const shouldShowLoading = options?.showLoading ?? true;
    const isCatalogOnly = options?.catalogOnly ?? false;
    if (!isSupabaseConfigured) {
      if (shouldShowLoading) {
        set({ isLoading: false });
      }
      return;
    }

    if (shouldShowLoading) {
      set({ isLoading: true });
    }

    const tenantId = get().currentUser?.tenantId || supabaseService.getTenantId();
    const resolvedRole = get().currentUser?.role || (() => {
      try {
        const raw = localStorage.getItem('ksa_current_user');
        return raw ? JSON.parse(raw)?.role : undefined;
      } catch (e) {
        return undefined;
      }
    })();
    const isAccountingUser = Boolean(resolvedRole && ['SUPERADMIN', 'OWNER', 'ADMIN', 'MANAGER', 'PENGURUS'].includes(resolvedRole));
    const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    try {
      const tasks: Promise<void>[] = [];

      if (!isCatalogOnly) {
        tasks.push(runSupabaseTask('getCustomers', async () => {
          return await supabaseService.getCustomers();
        }, (remoteCustomers) => {
          if (remoteCustomers && remoteCustomers.length > 0) {
            const mapped = remoteCustomers.map(c => ({
              id: c.id,
              tenantId: c.tenant_id,
              name: c.name,
              phone: c.phone,
              points: Number(c.points || 0),
              debtAmount: Number(c.debt_amount || 0),
              branchId: c.branch_id,
              isKoperasiMember: Boolean(c.is_koperasi_member),
              createdAt: c.created_at || new Date().toISOString()
            }));
            const remoteIds = new Set(mapped.map((c) => c.id));
            const localOnly = (get().customers || []).filter((lc) => !remoteIds.has(lc.id));
            const merged = [...mapped, ...localOnly];
            set({ customers: merged });
            if (localOnly.length > 0) {
              localOnly.forEach((lc) => {
                try { supabaseService.saveCustomer(lc); } catch (e) {}
              });
            }
          }
        }));

        tasks.push(runSupabaseTask('getBranches', async () => {
          return await (supabaseService as any).getBranches();
        }, (remoteBranches) => {
          if (remoteBranches && remoteBranches.length > 0) {
            const mapped = remoteBranches.map(b => ({
              id: b.id,
              tenantId: b.tenant_id,
              name: b.name,
              address: b.address,
              phone: b.phone,
              whatsapp: b.whatsapp || '',
              isActive: b.is_active,
              qrisImageUrl: b.qris_image_url || '',
              createdAt: b.created_at || new Date().toISOString()
            }));
            set({ branches: mapped });
            saveStorage('ksa_branches', mapped, tenantId);
          }
        }));

        tasks.push(runSupabaseTask('getAttendances', async () => {
          return await supabaseService.getAttendances();
        }, (remoteAttendances) => {
          if (remoteAttendances && remoteAttendances.length > 0) {
            const mapped = remoteAttendances.map(a => ({
              id: a.id,
              tenantId: a.tenant_id,
              userId: a.user_id,
              userName: a.user_name,
              date: a.date,
              clockIn: a.clock_in,
              clockOut: a.clock_out,
              status: a.status,
              photoUrl: a.photo_url,
              clockOutPhotoUrl: a.clock_out_photo_url,
              latitude: a.latitude,
              longitude: a.longitude,
              clockOutLatitude: a.clock_out_latitude,
              clockOutLongitude: a.clock_out_longitude,
              correctionStatus: a.correction_status,
              correctionReason: a.correction_reason,
              correctionType: a.correction_type,
              requestedClockIn: a.requested_clock_in,
              requestedClockOut: a.requested_clock_out,
              isRevised: a.is_revised
            }));
            const remoteIds = new Set(mapped.map((a) => a.id));
            const localOnly = (get().attendances || []).filter((la) => !remoteIds.has(la.id));
            const merged = [...mapped, ...localOnly];
            set({ attendances: merged });
            if (localOnly.length > 0) {
              localOnly.forEach((la) => {
                try { supabaseService.saveAttendance(la); } catch (e) {}
              });
            }
          }
        }));
      }

      tasks.push(runSupabaseTask('fetchProducts', async () => {
        await get().fetchProducts();
      }, () => { }));

      tasks.push(runSupabaseTask('fetchBanners', async () => {
        await get().fetchBanners();
      }, () => { }));

      if (!isCatalogOnly) {
        tasks.push(runSupabaseTask('getUsers', async () => {
          return await supabaseService.getUsers();
        }, (remoteUsers) => {
          if (remoteUsers) {
            const defaultUsers = getSavedUsers();
            const merged = [...remoteUsers];
            defaultUsers.forEach(du => {
              if (!merged.some(ru => ru.username === du.username)) {
                const isUnwantedDummy = ['usr_1', 'usr_2', 'usr_4'].includes(du.id);
                if (!isUnwantedDummy || du.isActive) {
                  merged.push(du);
                }
              }
            });
            set({ users: merged });
          }
        }));

        tasks.push(runSupabaseTask('getExpenses', async () => {
          return await supabaseService.getExpenses();
        }, (remoteExpenses) => {
          if (remoteExpenses && remoteExpenses.length > 0) {
            const mapped = remoteExpenses.map(e => ({
              id: e.id,
              tenantId: e.tenant_id || get().currentUser?.tenantId || 'tenant_default',
              date: e.date,
              category: e.category,
              amount: Number(e.amount),
              description: e.description,
              createdBy: e.created_by,
              branchId: e.branch_id,
              coaId: e.coa_id,
              kasAccountId: e.kas_account_id || undefined
            }));
            const remoteIds = new Set(mapped.map((e) => e.id));
            const localOnly = (get().expenses || []).filter((le) => !remoteIds.has(le.id));
            const merged = [...mapped, ...localOnly];
            set({ expenses: merged });
            if (localOnly.length > 0) {
              localOnly.forEach((le) => {
                try { supabaseService.saveExpense(le); } catch (e) {}
              });
            }
          }
        }));

        tasks.push(runSupabaseTask('getTransactions', async () => {
          return isAccountingUser
            ? await supabaseService.getTransactions()
            : await supabaseService.getTransactions({ sinceIso: sevenDaysAgoIso });
        }, (remoteTxs) => {
          if (remoteTxs && remoteTxs.length > 0) {
            const transactionsMap = remoteTxs.map(t => {
              const ts = t.timestamp || t.created_at || new Date().toISOString();
              let invNo = t.invoice_no;
              if (invNo && invNo.startsWith('INV-20260607-')) {
                const txDate = new Date(ts);
                const yyyy = txDate.getFullYear();
                const mm = String(txDate.getMonth() + 1).padStart(2, '0');
                const dd = String(txDate.getDate()).padStart(2, '0');
                const correctDateStr = `${yyyy}${mm}${dd}`;
                if (correctDateStr !== '20260607') {
                  const suffix = invNo.split('-')[2];
                  invNo = `INV-${correctDateStr}-${suffix}`;
                }
              }
              return {
                id: t.id,
                tenantId: t.tenant_id || get().currentUser?.tenantId || 'tenant_default',
                invoiceNo: invNo,
                timestamp: ts,
              cashierName: t.cashier_name,
              items: t.items,
              totalAmount: Number(t.total_amount),
              shippingFee: Number(t.shipping_fee || 0),
              paymentMethod: t.payment_method === 'TEMPO' ? 'KASBON' : t.payment_method === 'QRIS' ? 'QRIS_SHARIAH' : t.payment_method === 'TRANSFER' ? 'TRANSFER_BSI' : t.payment_method,
              amountPaid: Number(t.amount_paid),
              changeAmount: Number(t.change_amount),
              zakatContribution: Number(t.zakat_contribution),
              marginContribution: Number(t.margin_contribution),
              infaqContribution: Number(t.infaq_contribution || 0),
              customerId: t.customer_id,
              customerName: t.customer_id ? (get().customers.find(c => c.id === t.customer_id)?.name) : undefined,
              branchId: t.branch_id,
              pointsEarned: Number(t.points_earned || 0),
              pointsRedeemed: Number(t.points_redeemed || 0),
              pointsDiscount: Number(t.points_discount || 0),
              isVoided: t.is_voided,
              voidStatus: t.void_status,
              voidReason: t.void_reason,
              taxAmount: Number(t.tax_amount || 0)
            }; });
            // BUGFIX: Merge data Supabase dengan data lokal - jangan overwrite.
            // Transaksi baru yang belum ter-sync ke Supabase (delay jaringan) tetap dipertahankan.
            // Versi Supabase diprioritaskan untuk ID yang sama.
            const remoteIds = new Set(transactionsMap.map((t) => t.id));
            if (isAccountingUser) {
              const localOnlyTxs = (get().transactions || []).filter((lt) => !remoteIds.has(lt.id));
              const merged = [...transactionsMap, ...localOnlyTxs];
              merged.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
              set({ transactions: merged }); saveStorage('ksa_transactions', merged, tenantId);
              // Upload balik transaksi lokal yang belum ada di Supabase
              if (localOnlyTxs.length > 0) {
                localOnlyTxs.forEach((lt) => {
                  try { supabaseService.saveTransaction(lt); } catch (e) {}
                });
              }
            } else {
              // Mode hemat egress untuk kasir: simpan hanya 7 hari terakhir dari cloud (jangan push ulang cache lama)
              transactionsMap.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
              set({ transactions: transactionsMap });
              saveStorage('ksa_transactions', transactionsMap, tenantId);
            }
          }
        }));

        // Audit logs tidak lagi ditarik saat startup untuk menghemat egress.
        // Audit logs dimuat on-demand saat halaman Audit Log dibuka (fetchAuditLogs).

        tasks.push(runSupabaseTask('getZakatRecords', async () => {
          return await supabaseService.getZakatRecords();
        }, (remoteZk) => {
          if (remoteZk && remoteZk.length > 0) {
            const zkMap = remoteZk.map(zk => ({
              id: zk.id,
              tenantId: zk.tenant_id || get().currentUser?.tenantId || 'tenant_default',
              timestamp: zk.timestamp || zk.created_at || new Date().toISOString(),
              goldPricePerGram: Number(zk.gold_price),
              nisabValue: Number(zk.nisab_value),
              liquidAssets: Number(zk.liquid_assets),
              inventoryValue: Number(zk.inventory_value),
              receivables: Number(zk.receivables),
              liabilities: Number(zk.liabilities),
              netWealth: Number(zk.net_wealth),
              isZakatRequired: zk.is_eligible,
              zakatDue: Number(zk.zakat_due),
              notes: zk.notes
            }));
            const remoteIds = new Set(zkMap.map((zk) => zk.id));
            const localOnly = (get().zakatRecords || []).filter((lz) => !remoteIds.has(lz.id));
            const merged = [...zkMap, ...localOnly];
            set({ zakatRecords: merged });
            if (localOnly.length > 0) {
              localOnly.forEach((lz) => {
                try { supabaseService.saveZakatRecord(lz); } catch (e) {}
              });
            }
          }
        }));

        tasks.push(runSupabaseTask('getZakatDistributions', async () => {
          return await supabaseService.getZakatDistributions();
        }, (remoteZkd) => {
          if (remoteZkd && remoteZkd.length > 0) {
            const zkdMap = remoteZkd.map(zkd => ({
              id: zkd.id,
              tenantId: zkd.tenant_id || get().currentUser?.tenantId || 'tenant_default',
              timestamp: zkd.timestamp || zkd.created_at || new Date().toISOString(),
              amount: Number(zkd.amount),
              recipient: zkd.recipient,
              esgCategory: zkd.esg_category,
              description: zkd.description
            }));
            const remoteIds = new Set(zkdMap.map((zkd) => zkd.id));
            const localOnly = (get().zakatDistributions || []).filter((lz) => !remoteIds.has(lz.id));
            const merged = [...zkdMap, ...localOnly];
            set({ zakatDistributions: merged });
            if (localOnly.length > 0) {
              localOnly.forEach((lz) => {
                try { supabaseService.saveZakatDistribution(lz); } catch (e) {}
              });
            }
          }
        }));

        tasks.push(runSupabaseTask('getCoaAccounts', async () => {
          return await supabaseService.getCoaAccounts();
        }, (remoteCoa) => {
          let mapped: CoaAccount[] = [];
          if (remoteCoa && remoteCoa.length > 0) {
            mapped = remoteCoa.map(c => ({
              id: c.id,
              tenantId: c.tenant_id,
              code: c.code,
              name: c.name,
              category: c.category as any,
              normalBalance: c.normal_balance as any,
              isActive: c.is_active
            }));
          }
          
          // Always ensure all DEFAULT_COA accounts exist
          DEFAULT_COA.forEach(defaultAcc => {
            if (!mapped.some(c => c.code === defaultAcc.code)) {
              mapped.push(defaultAcc);
            }
          });

          set({ coaList: mapped });
          saveStorage('ksa_coa_list', mapped);
        }));
      }

      tasks.push(runSupabaseTask('fetchStoreSettings', async () => {
        await get().fetchStoreSettings();
      }, () => { }));

      if (!isCatalogOnly) {
        tasks.push(runSupabaseTask('getClosings', async () => {
          return await supabaseService.getClosings();
        }, (remoteClosings) => {
          if (remoteClosings && remoteClosings.length > 0) {
            const remoteIds = new Set(remoteClosings.map((c: any) => c.id));
            const localOnly = (get().shiftClosings || []).filter((lc) => !remoteIds.has(lc.id));
            const merged = [...remoteClosings, ...localOnly];
            merged.sort((a, b) => new Date(b.createdAt || b.date).getTime() - new Date(a.createdAt || a.date).getTime());
            set({ shiftClosings: merged });
            saveStorage('ksa_shift_closings', merged, tenantId);
            if (localOnly.length > 0) {
              localOnly.forEach((lc) => {
                try { supabaseService.saveClosing(lc); } catch (e) {}
              });
            }
          }
        }));

        if (isAccountingUser) {
          tasks.push(runSupabaseTask('getJournalEntries', async () => {
            return await supabaseService.getJournalEntries();
          }, (remoteJournals) => {
            if (remoteJournals && remoteJournals.length > 0) {
              const mapped = remoteJournals.map(j => ({
                id: j.id,
                tenantId: j.tenant_id,
                date: j.date,
                account: j.account,
                description: j.description,
                debit: Number(j.debit),
                credit: Number(j.credit),
                referenceId: j.reference_id,
                referenceType: j.reference_type,
                createdBy: j.created_by,
                branchId: j.branch_id
              }));
              const remoteIds = new Set(mapped.map((j) => j.id));
              const localOnly = (get().journalEntries || []).filter((lj) => !remoteIds.has(lj.id));
              const merged = [...mapped, ...localOnly];
              set({ journalEntries: merged, isFullAccountingLoaded: true, pettyCashSnapshot: null });
              if (localOnly.length > 0) {
                localOnly.forEach((lj) => {
                  try { (supabaseService as any).saveJournalEntry(lj); } catch (e) {}
                });
              }
            } else {
              set({ isFullAccountingLoaded: true, pettyCashSnapshot: null });
            }
          }));
        } else {
          // Mode hemat egress untuk kasir: hanya ambil jurnal MANUAL 30 hari terakhir + saldo Kas Kecil (1102)
          tasks.push(runSupabaseTask('getManualJournalEntriesLight', async () => {
            return await supabaseService.getJournalEntries({ sinceIso: thirtyDaysAgoIso, referenceType: 'MANUAL' });
          }, (remoteJournals) => {
            const mapped = (remoteJournals || []).map(j => ({
              id: j.id,
              tenantId: j.tenant_id,
              date: j.date,
              account: j.account,
              description: j.description,
              debit: Number(j.debit),
              credit: Number(j.credit),
              referenceId: j.reference_id,
              referenceType: j.reference_type,
              createdBy: j.created_by,
              branchId: j.branch_id
            }));
            set({ journalEntries: mapped, isFullAccountingLoaded: false });
          }));

          tasks.push(runSupabaseTask('getPettyCashBalance', async () => {
            return await supabaseService.getAccountBalance('1102');
          }, (balance) => {
            if (typeof balance === 'number' && !Number.isNaN(balance)) {
              set({ pettyCashSnapshot: balance });
            }
          }));
        }

        tasks.push(runSupabaseTask('getSuppliers', async () => {
          return await (supabaseService as any).getSuppliers();
        }, (remoteSuppliers) => {
          if (remoteSuppliers && remoteSuppliers.length > 0) {
            const mapped = remoteSuppliers.map(s => ({
              id: s.id,
              tenantId: s.tenant_id,
              name: s.name,
              contactPerson: s.contact_person || '',
              phone: s.phone || '',
              address: s.address || '',
              debtAmount: Number(s.debt_amount || 0),
              branchId: s.branch_id,
              createdAt: s.created_at || new Date().toISOString()
            }));
            const remoteIds = new Set(mapped.map((s) => s.id));
            const localOnly = (get().suppliers || []).filter((ls) => !remoteIds.has(ls.id));
            const merged = [...mapped, ...localOnly];
            set({ suppliers: merged });
            if (localOnly.length > 0) {
              localOnly.forEach((ls) => {
                try { (supabaseService as any).saveSupplier(ls); } catch (e) {}
              });
            }
          }
        }));

        tasks.push(runSupabaseTask('getPurchaseOrders', async () => {
          return await (supabaseService as any).getPurchaseOrders();
        }, (remotePOs) => {
          if (remotePOs && remotePOs.length > 0) {
            const mapped = remotePOs.map(po => ({
              id: po.id,
              tenantId: po.tenant_id,
              poNumber: po.po_number,
              date: po.date,
              supplier: po.supplier,
              items: po.items || [],
              totalAmount: Number(po.total_amount || 0),
              status: po.status,
              createdBy: po.created_by,
              notes: po.notes || '',
              branchId: po.branch_id,
              invoiceSupplier: po.invoice_supplier
            }));
            const remoteIds = new Set(mapped.map((po) => po.id));
            const localOnly = (get().purchaseOrders || []).filter((lpo) => !remoteIds.has(lpo.id));
            const merged = [...mapped, ...localOnly];
            set({ purchaseOrders: merged });
            if (localOnly.length > 0) {
              localOnly.forEach((lpo) => {
                try { (supabaseService as any).savePurchaseOrder(lpo); } catch (e) {}
              });
            }
          }
        }));

        tasks.push(runSupabaseTask('fetchOnlineOrders', async () => {
          await get().fetchOnlineOrders();
        }, () => { }));

        // Fetch kasbon payments dari Supabase dan merge dengan lokal
        tasks.push(runSupabaseTask('getKasbonPayments', async () => {
          return await (supabaseService as any).getKasbonPayments();
        }, (remoteKp) => {
          if (remoteKp && remoteKp.length > 0) {
            const remoteKpIds = new Set(remoteKp.map((kp: any) => kp.id));
            const localOnlyKp = (get().kasbonPayments || []).filter((lkp: any) => !remoteKpIds.has(lkp.id));
            const mergedKp = [...remoteKp, ...localOnlyKp];
            mergedKp.sort((a: any, b: any) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime());
            set({ kasbonPayments: mergedKp });
            saveStorage('ksa_kasbon_payments', mergedKp, get().currentUser?.tenantId);
            // Upload kasbon lokal yang belum ada di Supabase
            if (localOnlyKp.length > 0) {
              localOnlyKp.forEach((lkp: any) => {
                try { (supabaseService as any).saveKasbonPayment(lkp); } catch (e) {}
              });
            }
          }
        }));
      }

      // Execute tasks in background without blocking the UI
      Promise.allSettled(tasks).then(() => {
        if (!isAccountingUser) return;
        // MIGRATION & AUTO-CORRECT KAS (1101 to 1102) & FIX BALANCE
        let allJournals = get().journalEntries || [];
        
        // 1. Remove ANY previous dynamic auto-corrects to prevent locking
        allJournals = allJournals.filter(j => j.referenceId !== 'AUTO_CORRECT' && j.referenceId !== 'AUTO_CORRECT_LAWAN' && j.referenceId !== 'FIXED_KAS_KOREKSI' && j.referenceId !== 'FIXED_KAS_KOREKSI_LAWAN');

        let hasChanges = false;
        // 2. Merge 1101 to 1102
        allJournals = allJournals.map(j => {
          if (j.account && (j.account.startsWith('1101') || j.account === '1101 - Kas')) {
            hasChanges = true;
            return { ...j, account: '1102 - Kas Kecil' };
          }
          return j;
        });

        // 3. Inject ONE-TIME FIXED correction of exactly Rp 3.695.500
        const correctionEntry: JournalEntry = {
          id: `je_correct_fixed`,
          tenantId: get().currentUser?.tenantId || 'tenant_default',
          date: '2026-08-12T00:00:00.000Z',
          account: '1102 - Kas Kecil',
          description: `[Auto] Koreksi Sistem Saldo Kas Kecil (Final)`,
          debit: 0,
          credit: 3695500,
          referenceId: 'FIXED_KAS_KOREKSI',
          referenceType: 'MANUAL',
          createdBy: 'Sistem',
          branchId: get().currentUser?.branchId
        };

        const lawanEntry: JournalEntry = {
          id: `je_correct_lawan_fixed`,
          tenantId: get().currentUser?.tenantId || 'tenant_default',
          date: '2026-08-12T00:00:00.000Z',
          account: '5400 - Beban Operasional Lain',
          description: `[Auto] Koreksi Sistem Saldo Kas Kecil (Lawan Jurnal Final)`,
          debit: 3695500,
          credit: 0,
          referenceId: 'FIXED_KAS_KOREKSI_LAWAN',
          referenceType: 'MANUAL',
          createdBy: 'Sistem',
          branchId: get().currentUser?.branchId
        };

        allJournals = [...allJournals, correctionEntry, lawanEntry];
        hasChanges = true;

        if (hasChanges) {
          set({ journalEntries: allJournals });
          saveStorage('ksa_journal_entries', allJournals, get().currentUser?.tenantId);
          console.log('✅ Migrasi 1101 ke 1102 dan Injeksi Fixed Koreksi Kas berhasil.');
        } 
      }).catch(e => {
        console.warn('Supabase initialization encountered an unexpected error. Proceeding in offline-first mode.', e);
      });

      // Release UI immediately (max 1.5s delay to allow fast queries to complete and prevent flicker)
      if (shouldShowLoading) {
        setTimeout(() => set({ isLoading: false }), 1500);
      }
    } catch (e) {
      console.warn('Initialization error:', e);
      if (shouldShowLoading) {
        set({ isLoading: false });
      }
    }
  },

  ensureFullAccountingLoaded: async () => {
    if (!isSupabaseConfigured || get().isFullAccountingLoaded) return;
    const tenantId = get().currentUser?.tenantId || supabaseService.getTenantId();
    try {
      const [remoteTxs, remoteJournals] = await Promise.all([
        supabaseService.getTransactions(),
        supabaseService.getJournalEntries()
      ]);

      if (remoteTxs && remoteTxs.length > 0) {
        const transactionsMap = remoteTxs.map(t => {
          const ts = t.timestamp || t.created_at || new Date().toISOString();
          let invNo = t.invoice_no;
          if (invNo && invNo.startsWith('INV-20260607-')) {
            const txDate = new Date(ts);
            const yyyy = txDate.getFullYear();
            const mm = String(txDate.getMonth() + 1).padStart(2, '0');
            const dd = String(txDate.getDate()).padStart(2, '0');
            const correctDateStr = `${yyyy}${mm}${dd}`;
            if (correctDateStr !== '20260607') {
              const suffix = invNo.split('-')[2];
              invNo = `INV-${correctDateStr}-${suffix}`;
            }
          }
          return {
            id: t.id,
            tenantId: t.tenant_id || tenantId,
            invoiceNo: invNo,
            timestamp: ts,
            cashierName: t.cashier_name,
            items: t.items,
            totalAmount: Number(t.total_amount),
            shippingFee: Number(t.shipping_fee || 0),
            paymentMethod: t.payment_method === 'TEMPO' ? 'KASBON' : t.payment_method === 'QRIS' ? 'QRIS_SHARIAH' : t.payment_method === 'TRANSFER' ? 'TRANSFER_BSI' : t.payment_method,
            amountPaid: Number(t.amount_paid),
            changeAmount: Number(t.change_amount),
            zakatContribution: Number(t.zakat_contribution),
            marginContribution: Number(t.margin_contribution),
            infaqContribution: Number(t.infaq_contribution || 0),
            customerId: t.customer_id,
            customerName: t.customer_id ? (get().customers.find(c => c.id === t.customer_id)?.name) : undefined,
            branchId: t.branch_id,
            pointsEarned: Number(t.points_earned || 0),
            pointsRedeemed: Number(t.points_redeemed || 0),
            pointsDiscount: Number(t.points_discount || 0),
            isVoided: t.is_voided,
            voidStatus: t.void_status,
            voidReason: t.void_reason,
            taxAmount: Number(t.tax_amount || 0)
          };
        });
        transactionsMap.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        set({ transactions: transactionsMap });
        saveStorage('ksa_transactions', transactionsMap, tenantId);
      }

      if (remoteJournals && remoteJournals.length > 0) {
        const mapped = remoteJournals.map(j => ({
          id: j.id,
          tenantId: j.tenant_id,
          date: j.date,
          account: j.account,
          description: j.description,
          debit: Number(j.debit),
          credit: Number(j.credit),
          referenceId: j.reference_id,
          referenceType: j.reference_type,
          createdBy: j.created_by,
          branchId: j.branch_id
        }));
        set({ journalEntries: mapped, isFullAccountingLoaded: true, pettyCashSnapshot: null });
        saveStorage('ksa_journal_entries', mapped, tenantId);
      } else {
        set({ isFullAccountingLoaded: true, pettyCashSnapshot: null });
      }
    } catch (err) {
      console.warn('ensureFullAccountingLoaded failed:', err);
    }
  },

  fetchBanners: async () => {
    if (!isSupabaseConfigured) return;
    try {
      const remoteBanners = await supabaseService.getBanners();
      if (remoteBanners) {
        const tenantId = get().currentUser?.tenantId || supabaseService.getTenantId();
        const sorted = remoteBanners.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
        set({ banners: sorted });
        saveStorage('ksa_banners', sorted, tenantId);
      }
    } catch (e) {
      console.warn('[Supabase] fetchBanners error:', e);
    }
  },

  fetchPromos: async () => {
    if (!isSupabaseConfigured) return;
    try {
      const remotePromos = await supabaseService.getPromos();
      if (remotePromos) {
        const tenantId = get().currentUser?.tenantId || supabaseService.getTenantId();
        const mapped = remotePromos.map(p => ({
          id: p.id,
          tenantId: p.tenant_id,
          name: p.name,
          type: p.type as any,
          value: Number(p.value),
          minPurchase: Number(p.min_purchase),
          isActive: p.is_active,
          branchId: p.branch_id || undefined,
          createdAt: p.created_at
        }));
        set({ promos: mapped });
        saveStorage('ksa_promos', mapped, tenantId);
      }
    } catch (e) {
      console.warn('[Supabase] fetchPromos error:', e);
    }
  },

  fetchProducts: async () => {
    if (!isSupabaseConfigured) return;
    const doFetch = async (): Promise<void> => {
      const tenantId = get().currentUser?.tenantId || supabaseService.getTenantId();
      const remoteProducts = await supabaseService.getProducts();
      if (remoteProducts && remoteProducts.length > 0) {
        const localProducts = JSON.parse(localStorage.getItem('ksa_products') || '[]');
        const productsMap = remoteProducts.map(p => {
          const localP = localProducts.find((lp: any) => lp.id === p.id);
          return {
            id: p.id,
            tenantId: p.tenant_id || get().currentUser?.tenantId || 'tenant_default',
            sku: p.sku,
            name: p.name,
            category: p.category,
            price: Number(p.price),
            costPrice: Number(p.cost_price),
            stock: Number(p.stock),
            minStock: Number(p.min_stock),
            unit: p.unit,
            barcode: p.barcode || undefined,
            isHalal: p.is_halal,
            isPPOB: Boolean(p.is_ppob),
            image: p.image || localP?.image || undefined,
            expiryDate: p.expiry_date || localP?.expiryDate || undefined,
            isPromoActive: p.is_promo_active || false,
            promoPrice: Number(p.promo_price || 0)
          };
        });
        set({ products: productsMap });
        saveStorage('ksa_products', productsMap, tenantId);

        // Expiry Date Check Notification (Once per day)
        const todayStr = new Date().toISOString().split('T')[0];
        const lastCheck = localStorage.getItem('ksa_last_expiry_check');
        if (lastCheck !== todayStr) {
          const nearExpired = productsMap.filter((prod: any) => {
            if (prod.isPPOB || !prod.expiryDate) return false;
            const daysToExpiry = (new Date(prod.expiryDate).getTime() - new Date().getTime()) / (1000 * 3600 * 24);
            return daysToExpiry >= 0 && daysToExpiry <= 30;
          });

          if (nearExpired.length > 0) {
            get().addNotification({
              title: 'Peringatan Stok Mendekati Expired',
              message: `Terdapat ${nearExpired.length} produk yang mendekati masa kadaluarsa (<= 30 hari). Silakan periksa inventaris Anda.`,
              type: 'WARNING',
              link: '/inventory'
            });
            localStorage.setItem('ksa_last_expiry_check', todayStr);
          }
        }
      }
      return;
    };
    try {
      await doFetch();
      // If products still empty after first fetch, auto-retry after 5 seconds
      // This handles slow network conditions on mobile/external devices
      if (get().products.length === 0) {
        setTimeout(async () => {
          try {
            await doFetch();
            console.log('[Supabase] fetchProducts retry completed, total:', get().products.length);
          } catch (e) {
            console.warn('[Supabase] fetchProducts retry failed:', e);
          }
        }, 5000);
      }
    } catch (e) {
      console.warn('Failed to fetch products from Supabase:', e);
    }
  },

  fetchStoreSettings: async () => {
    if (!isSupabaseConfigured) return;
    try {
      const remoteSettings = await supabaseService.getStoreSettings();
      if (remoteSettings) {
        set({
          settings: {
            tenantId: remoteSettings.tenant_id,
            storeName: remoteSettings.store_name,
            storeAddress: remoteSettings.store_address,
            storePhone: remoteSettings.store_phone,
            businessType: remoteSettings.business_type,
            ownerWhatsapp: remoteSettings.owner_whatsapp,
            isTaxEnabled: Boolean(remoteSettings.is_tax_enabled),
            taxRate: Number(remoteSettings.tax_rate),
            paymentTimeoutMinutes: Number(remoteSettings.payment_timeout_minutes),
            storeLocationLat: remoteSettings.store_location_lat ? Number(remoteSettings.store_location_lat) : get().settings.storeLocationLat,
            storeLocationLng: remoteSettings.store_location_lng ? Number(remoteSettings.store_location_lng) : get().settings.storeLocationLng,
            maxDeliveryRadiusKm: remoteSettings.max_delivery_radius_km ? Number(remoteSettings.max_delivery_radius_km) : (get().settings.maxDeliveryRadiusKm || 5),
            attendanceRadiusMeters: remoteSettings.attendance_radius_meters ? Number(remoteSettings.attendance_radius_meters) : (get().settings.attendanceRadiusMeters || 50),
            qrisEnabled: remoteSettings.qris_enabled !== undefined ? Boolean(remoteSettings.qris_enabled) : (get().settings.qrisEnabled ?? true),
            qrisImageUrl: remoteSettings.qris_image_url !== undefined ? remoteSettings.qris_image_url : (get().settings.qrisImageUrl || ''),
            maintenanceMode: remoteSettings.maintenance_mode !== undefined ? Boolean(remoteSettings.maintenance_mode) : (get().settings.maintenanceMode ?? false),
            minimumCashBalance: remoteSettings.minimum_cash_balance !== undefined ? Number(remoteSettings.minimum_cash_balance) : (get().settings.minimumCashBalance || 1000000),
            pettyCashBalance: remoteSettings.petty_cash_balance !== undefined ? Number(remoteSettings.petty_cash_balance) : (get().settings.pettyCashBalance || 0),
            zakatRate: remoteSettings.zakat_rate !== undefined ? Number(remoteSettings.zakat_rate) : (get().settings.zakatRate || 2.5),
            autoApproveTransactions: remoteSettings.auto_approve_transactions !== undefined ? Boolean(remoteSettings.auto_approve_transactions) : (get().settings.autoApproveTransactions ?? false),
            ownerBankName: remoteSettings.owner_bank_name !== undefined ? remoteSettings.owner_bank_name : (get().settings.ownerBankName || ''),
            ownerBankAccount: remoteSettings.owner_bank_account !== undefined ? remoteSettings.owner_bank_account : (get().settings.ownerBankAccount || ''),
            paymentMethods: remoteSettings.payment_methods !== undefined ? remoteSettings.payment_methods : (get().settings.paymentMethods || { bankTransfer: [], ewallet: [] }),
            operationalHours: remoteSettings.operational_hours !== undefined ? remoteSettings.operational_hours : (get().settings.operationalHours || {
              isOpen: true,
              openTime: '07:00',
              closeTime: '21:00',
              closedMessage: 'Maaf, toko sedang tutup.'
            }),
            enableCharityZakat: remoteSettings.enable_charity_zakat !== undefined ? Boolean(remoteSettings.enable_charity_zakat) : (get().settings.enableCharityZakat ?? false),
            charityZakatPercentage: remoteSettings.charity_zakat_percentage !== undefined ? Number(remoteSettings.charity_zakat_percentage) : (get().settings.charityZakatPercentage || 2.5),
            charityTitle: remoteSettings.charity_title !== undefined ? remoteSettings.charity_title : (get().settings.charityTitle || 'Kewajiban Zakat Niaga'),
            charityDescription: remoteSettings.charity_description !== undefined ? remoteSettings.charity_description : (get().settings.charityDescription || 'Zakat Kontribusi Sebesar Rp {amount} dari transaksi ini dicadangkan untuk kaum Dhuafa.'),
            enablePoints: remoteSettings.enable_points !== undefined ? Boolean(remoteSettings.enable_points) : (get().settings.enablePoints ?? true),
            pointEarningRate: remoteSettings.point_earning_rate != null ? Number(remoteSettings.point_earning_rate) : (get().settings.pointEarningRate || 1000),
            pointRedemptionValue: remoteSettings.point_redemption_value != null ? Number(remoteSettings.point_redemption_value) : (get().settings.pointRedemptionValue || 10),
            enablePpobIntegration: remoteSettings.enable_ppob_integration !== undefined ? Boolean(remoteSettings.enable_ppob_integration) : (get().settings.enablePpobIntegration ?? false),
            ppobProviderUrl: remoteSettings.ppob_provider_url !== undefined ? remoteSettings.ppob_provider_url : (get().settings.ppobProviderUrl || ''),
            ppobApiKey: remoteSettings.ppob_api_key !== undefined ? remoteSettings.ppob_api_key : (get().settings.ppobApiKey || ''),
            defaultPpobAdminFee: remoteSettings.default_ppob_admin_fee !== undefined ? Number(remoteSettings.default_ppob_admin_fee) : (get().settings.defaultPpobAdminFee || 0),
            landingPageConfig: remoteSettings.landing_page_config || undefined,
            uploadPassword: remoteSettings.upload_password || undefined,
            uploadPasswordRoles: remoteSettings.upload_password_roles || undefined
          }
        });
      }
    } catch (e) {
      console.warn('Failed to fetch settings from Supabase:', e);
    }

  },

  fetchOnlineOrders: async () => {
    if (!isSupabaseConfigured) return;
    try {
      const remoteOrders = await supabaseService.getOnlineOrders();
      if (remoteOrders && remoteOrders.length > 0) {
        const mapped = remoteOrders.map(o => ({
          id: o.id,
          orderNo: o.order_no,
          tenantId: o.tenant_id,
          customerId: o.customer_id,
          customerName: o.customer_name,
          customerPhone: o.customer_phone,
          customerAddress: o.customer_address,
          items: o.items,
          totalAmount: Number(o.total_amount),
          shippingFee: Number(o.shipping_fee || 0),
          status: o.status,
          notes: o.notes,
          createdAt: o.created_at,
          updatedAt: o.updated_at,
          paymentMethod: o.payment_method,
          paymentCode: o.payment_code,
          branchId: o.branch_id
        }));
        set({ onlineOrders: mapped });
      }
    } catch (e) {
      console.warn('Failed to fetch online orders from Supabase:', e);
    }
  },

  fetchAuditLogs: async () => {
    if (!isSupabaseConfigured) return;
    try {
      const remoteLogs = await supabaseService.getAuditLogs(500);
      if (remoteLogs && remoteLogs.length > 0) {
        const logsMap = remoteLogs.map(l => ({
          id: l.id,
          tenantId: l.tenant_id || get().currentUser?.tenantId || 'tenant_default',
          timestamp: l.timestamp || l.created_at || new Date().toISOString(),
          user: l.username,
          action: l.action,
          category: l.category || 'SYSTEM',
          details: l.details,
          ipAddress: l.ip_address
        }));
        set({ auditLogs: logsMap });
        saveStorage('ksa_audit_logs', logsMap, get().currentUser?.tenantId);
      }
    } catch (e) {
      console.warn('Failed to fetch audit logs:', e);
    }
  },

  applyRealtimeEvent: (table: string, payload: any) => {
    if (!payload) return;
    const eventType: string = payload.eventType;
    const row = payload.new;
    const oldRow = payload.old;
    const tenantId = get().currentUser?.tenantId || 'tenant_default';

    // Abaikan baris milik tenant lain
    const rowTenant = row?.tenant_id ?? oldRow?.tenant_id;
    if (rowTenant && tenantId !== 'tenant_default' && rowTenant !== tenantId) return;

    const upsertById = <T extends { id: string }>(list: T[], item: T, sortFn?: (a: T, b: T) => number): T[] => {
      const idx = list.findIndex(x => x.id === item.id);
      const next = idx >= 0 ? list.map((x, i) => (i === idx ? { ...x, ...item } : x)) : [item, ...list];
      if (sortFn) next.sort(sortFn);
      return next;
    };

    const removeById = <T extends { id: string }>(list: T[], id: string): T[] => list.filter(x => x.id !== id);

    if (eventType === 'DELETE') {
      const delId = oldRow?.id;
      if (!delId) return;
      switch (table) {
        case 'products': {
          const next = removeById(get().products, delId);
          set({ products: next });
          saveStorage('ksa_products', next, tenantId);
          return;
        }
        case 'transactions': {
          const next = removeById(get().transactions, delId);
          set({ transactions: next });
          saveStorage('ksa_transactions', next, tenantId);
          return;
        }
        case 'journal_entries': {
          const prev = (get().journalEntries || []).find(j => j.id === delId);
          const next = removeById(get().journalEntries, delId);
          let nextSnapshot = get().pettyCashSnapshot;
          if (nextSnapshot !== null && prev) {
            const rawAcc = String(prev.account || '').trim();
            const match = rawAcc.match(/^(\d+[\d-]*)/);
            const code = match ? match[1] : (rawAcc.includes(' - ') ? rawAcc.split(' - ')[0].trim() : rawAcc);
            if (code === '1102' || rawAcc.toLowerCase().includes('kas kecil')) {
              nextSnapshot -= (Number(prev.debit) || 0) - (Number(prev.credit) || 0);
            }
          }
          set({ journalEntries: next, pettyCashSnapshot: nextSnapshot });
          saveStorage('ksa_journal_entries', next, tenantId);
          return;
        }
        case 'expenses': {
          const next = removeById(get().expenses, delId);
          set({ expenses: next });
          saveStorage('ksa_expenses', next, tenantId);
          return;
        }
        case 'customers': {
          const next = removeById(get().customers, delId);
          set({ customers: next });
          saveStorage('ksa_customers', next, tenantId);
          return;
        }
        case 'closings': {
          const next = removeById(get().shiftClosings || [], delId);
          set({ shiftClosings: next });
          saveStorage('ksa_shift_closings', next, tenantId);
          return;
        }
        case 'online_orders': {
          const next = removeById(get().onlineOrders, delId);
          set({ onlineOrders: next });
          saveStorage('ksa_online_orders', next, tenantId);
          return;
        }
        case 'suppliers': {
          const next = removeById(get().suppliers, delId);
          set({ suppliers: next });
          saveStorage('ksa_suppliers', next, tenantId);
          return;
        }
        case 'purchase_orders': {
          const next = removeById(get().purchaseOrders, delId);
          set({ purchaseOrders: next });
          saveStorage('ksa_purchase_orders', next, tenantId);
          return;
        }
        case 'ksa_users': {
          const next = removeById(get().users, delId);
          set({ users: next });
          saveStorage('ksa_users', next);
          return;
        }
        case 'ksa_branches': {
          const next = removeById(get().branches, delId);
          set({ branches: next });
          saveStorage('ksa_branches', next, tenantId);
          return;
        }
        default:
          return;
      }
    }

    if (!row || !row.id) return;

    switch (table) {
      case 'products': {
        const mapped: Product = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          sku: row.sku,
          name: row.name,
          category: row.category,
          price: Number(row.price || 0),
          costPrice: Number(row.cost_price || 0),
          stock: Number(row.stock || 0),
          minStock: Number(row.min_stock || 0),
          unit: row.unit || 'pcs',
          isHalal: row.is_halal ?? true,
          isPPOB: Boolean(row.is_ppob),
          image: row.image || '',
          barcode: row.barcode || '',
          branchId: row.branch_id || undefined,
          salesCoaCode: row.sales_coa_code || undefined,
          cogsCoaCode: row.cogs_coa_code || undefined,
          wholesalePrice: row.wholesale_price ? Number(row.wholesale_price) : undefined,
          wholesaleMinQty: row.wholesale_min_qty ? Number(row.wholesale_min_qty) : undefined,
          hasBoxUnit: Boolean(row.has_box_unit),
          boxBarcode: row.box_barcode || undefined,
          pcsPerBox: row.pcs_per_box ? Number(row.pcs_per_box) : undefined,
          boxPrice: row.box_price ? Number(row.box_price) : undefined,
          boxCostPrice: row.box_cost_price ? Number(row.box_cost_price) : undefined,
          isPromoActive: Boolean(row.is_promo_active),
          promoPrice: Number(row.promo_price || 0),
          expiryDate: row.expiry_date || row.expired_date || undefined
        };
        const next = upsertById(get().products || [], mapped);
        set({ products: next });
        saveStorage('ksa_products', next, tenantId);
        return;
      }
      case 'transactions': {
        const ts = row.timestamp || row.created_at || new Date().toISOString();
        const pm = row.payment_method === 'TEMPO' ? 'KASBON' : row.payment_method === 'QRIS' ? 'QRIS_SHARIAH' : row.payment_method === 'TRANSFER' ? 'TRANSFER_BSI' : row.payment_method;
        const mapped: Transaction = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          invoiceNo: row.invoice_no,
          timestamp: ts,
          cashierName: row.cashier_name,
          items: row.items || [],
          totalAmount: Number(row.total_amount || 0),
          shippingFee: Number(row.shipping_fee || 0),
          paymentMethod: pm,
          amountPaid: Number(row.amount_paid || 0),
          changeAmount: Number(row.change_amount || 0),
          zakatContribution: Number(row.zakat_contribution || 0),
          marginContribution: Number(row.margin_contribution || 0),
          infaqContribution: Number(row.infaq_contribution || 0),
          customerId: row.customer_id || undefined,
          customerName: row.customer_name || (row.customer_id ? get().customers.find(c => c.id === row.customer_id)?.name : undefined),
          branchId: row.branch_id || undefined,
          pointsEarned: Number(row.points_earned || 0),
          pointsRedeemed: Number(row.points_redeemed || 0),
          pointsDiscount: Number(row.points_discount || 0),
          isVoided: Boolean(row.is_voided),
          voidStatus: row.void_status || undefined,
          voidReason: row.void_reason || undefined,
          taxAmount: Number(row.tax_amount || 0),
          splitPayments: row.split_payments || undefined
        };
        const next = upsertById(get().transactions || [], mapped, (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        set({ transactions: next });
        saveStorage('ksa_transactions', next, tenantId);
        return;
      }
      case 'journal_entries': {
        const mapped: JournalEntry = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          date: row.date,
          account: row.account,
          description: row.description,
          debit: Number(row.debit || 0),
          credit: Number(row.credit || 0),
          referenceId: row.reference_id,
          referenceType: row.reference_type,
          createdBy: row.created_by,
          branchId: row.branch_id || undefined
        };
        const prev = (get().journalEntries || []).find(j => j.id === mapped.id);
        let nextSnapshot = get().pettyCashSnapshot;
        if (nextSnapshot !== null) {
          const is1102Acc = (acc?: string) => {
            if (!acc) return false;
            const rawAcc = String(acc).trim();
            const match = rawAcc.match(/^(\d+[\d-]*)/);
            const code = match ? match[1] : (rawAcc.includes(' - ') ? rawAcc.split(' - ')[0].trim() : rawAcc);
            return code === '1102' || rawAcc.toLowerCase().includes('kas kecil');
          };
          if (prev && is1102Acc(prev.account)) {
            nextSnapshot -= (Number(prev.debit) || 0) - (Number(prev.credit) || 0);
          }
          if (is1102Acc(mapped.account)) {
            nextSnapshot += (Number(mapped.debit) || 0) - (Number(mapped.credit) || 0);
          }
        }
        const next = upsertById(get().journalEntries || [], mapped);
        set({ journalEntries: next, pettyCashSnapshot: nextSnapshot });
        saveStorage('ksa_journal_entries', next, tenantId);
        return;
      }
      case 'expenses': {
        const mapped: Expense = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          date: row.date,
          category: row.category,
          amount: Number(row.amount || 0),
          description: row.description,
          createdBy: row.created_by,
          branchId: row.branch_id || undefined,
          coaId: row.coa_id || undefined,
          kasAccountId: row.kas_account_id || undefined
        };
        const next = upsertById(get().expenses || [], mapped);
        set({ expenses: next });
        saveStorage('ksa_expenses', next, tenantId);
        return;
      }
      case 'customers': {
        const mapped: Customer = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          name: row.name,
          phone: row.phone || '',
          points: Number(row.points || 0),
          debtAmount: Number(row.debt_amount || 0),
          branchId: row.branch_id || undefined,
          isKoperasiMember: Boolean(row.is_koperasi_member),
          createdAt: row.created_at || new Date().toISOString()
        };
        const next = upsertById(get().customers || [], mapped);
        set({ customers: next });
        saveStorage('ksa_customers', next, tenantId);
        return;
      }
      case 'closings': {
        const mapped: ShiftClosingRecord = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          date: row.date,
          shiftName: row.shift_name,
          cashierName: row.cashier_name,
          totalExpected: Number(row.total_expected || 0),
          totalActual: Number(row.total_actual || 0),
          difference: Number(row.difference || 0),
          transactionsCount: Number(row.transactions_count || 0),
          expensesTotal: Number(row.expenses_total || 0),
          notes: row.notes || '',
          branchId: row.branch_id || undefined,
          createdAt: row.created_at || row.date || new Date().toISOString()
        };
        const next = upsertById(get().shiftClosings || [], mapped, (a, b) => new Date(b.createdAt || b.date).getTime() - new Date(a.createdAt || a.date).getTime());
        set({ shiftClosings: next });
        saveStorage('ksa_shift_closings', next, tenantId);
        return;
      }
      case 'online_orders': {
        const mapped: OnlineOrder = {
          id: row.id,
          orderNo: row.order_no,
          tenantId: row.tenant_id || tenantId,
          customerId: row.customer_id,
          customerName: row.customer_name,
          customerPhone: row.customer_phone,
          customerAddress: row.customer_address,
          distanceKm: row.distance_km ? Number(row.distance_km) : undefined,
          totalAmount: Number(row.total_amount || 0),
          status: row.status,
          paymentCode: row.payment_code,
          notes: row.notes,
          items: row.items || [],
          createdAt: row.created_at || new Date().toISOString(),
          updatedAt: row.updated_at || new Date().toISOString()
        };
        const next = upsertById(get().onlineOrders || [], mapped);
        set({ onlineOrders: next });
        saveStorage('ksa_online_orders', next, tenantId);
        return;
      }
      case 'ksa_users': {
        const mapped: UserAccount = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          name: row.name,
          username: row.username,
          password: row.password,
          role: row.role,
          createdAt: row.created_at || new Date().toISOString(),
          isActive: Boolean(row.is_active),
          isApproved: Boolean(row.is_approved),
          phone: row.phone || undefined,
          branchId: row.branch_id || undefined,
          debtAmount: Number(row.debt_amount || 0),
          employeeId: row.employee_id || undefined
        };
        const next = upsertById(get().users || [], mapped);
        set({ users: next });
        saveStorage('ksa_users', next);
        return;
      }
      case 'ksa_branches': {
        const mapped: Branch = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          name: row.name,
          address: row.address || '',
          phone: row.phone || '',
          whatsapp: row.whatsapp || '',
          isActive: Boolean(row.is_active),
          qrisImageUrl: row.qris_image_url || '',
          createdAt: row.created_at || new Date().toISOString()
        };
        const next = upsertById(get().branches || [], mapped);
        set({ branches: next });
        saveStorage('ksa_branches', next, tenantId);
        return;
      }
      case 'suppliers': {
        const mapped: Supplier = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          name: row.name,
          contactPerson: row.contact_person || '',
          phone: row.phone || '',
          address: row.address || '',
          debtAmount: Number(row.debt_amount || 0),
          branchId: row.branch_id || undefined,
          createdAt: row.created_at || new Date().toISOString()
        };
        const next = upsertById(get().suppliers || [], mapped);
        set({ suppliers: next });
        saveStorage('ksa_suppliers', next, tenantId);
        return;
      }
      case 'purchase_orders': {
        const mapped: PurchaseOrder = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          poNumber: row.po_number,
          date: row.date,
          supplier: row.supplier,
          items: row.items || [],
          totalAmount: Number(row.total_amount || 0),
          status: row.status,
          createdBy: row.created_by,
          notes: row.notes || undefined,
          branchId: row.branch_id || undefined,
          invoiceSupplier: row.invoice_supplier || undefined
        };
        const next = upsertById(get().purchaseOrders || [], mapped);
        set({ purchaseOrders: next });
        saveStorage('ksa_purchase_orders', next, tenantId);
        return;
      }
      case 'zakat_records': {
        const mapped: ZakatCalculation = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          timestamp: row.timestamp || row.created_at || new Date().toISOString(),
          goldPricePerGram: Number(row.gold_price || 0),
          nisabValue: Number(row.nisab_value || 0),
          liquidAssets: Number(row.liquid_assets || 0),
          inventoryValue: Number(row.inventory_value || 0),
          receivables: Number(row.receivables || 0),
          liabilities: Number(row.liabilities || 0),
          netWealth: Number(row.net_wealth || 0),
          isZakatRequired: Boolean(row.is_eligible),
          zakatDue: Number(row.zakat_due || 0),
          notes: row.notes || ''
        };
        const next = upsertById(get().zakatRecords || [], mapped);
        set({ zakatRecords: next });
        return;
      }
      case 'zakat_distributions': {
        const mapped: ZakatDistribution = {
          id: row.id,
          tenantId: row.tenant_id || tenantId,
          timestamp: row.timestamp || row.created_at || new Date().toISOString(),
          amount: Number(row.amount || 0),
          recipient: row.recipient,
          esgCategory: row.esg_category,
          description: row.description
        };
        const next = upsertById(get().zakatDistributions || [], mapped);
        set({ zakatDistributions: next });
        return;
      }
      case 'product_categories': {
        if (row.name && !get().categories.includes(row.name)) {
          const next = [...get().categories, row.name];
          set({ categories: next });
          saveStorage('ksa_product_categories', next, tenantId);
        }
        return;
      }
      default:
        return;
    }
  },

  forceSyncAllToCloud: async () => {
    if (!isSupabaseConfigured) return;

    const state = get();
    const tenantId = state.currentUser?.tenantId || 'tenant_default';

    console.log('[Force Sync] Starting cloud sync for tenant:', tenantId);

    const syncTask = async (name: string, items: any[], callback: (item: any) => Promise<void>) => {
      if (!items || items.length === 0) {
        console.log(`[Force Sync] No ${name} to sync.`);
        return;
      }

      console.log(`[Force Sync] Syncing ${items.length} ${name}...`);
      // Process in batches of 20 to prevent browser request timeout
      const batchSize = 20;
      for (let i = 0; i < items.length; i += batchSize) {
        const batch = items.slice(i, i + batchSize);
        await Promise.allSettled(batch.map(item => callback(item)));
      }
    };

    try {
      // Products can be bulk upserted in a single request for speed
      try {
        console.log(`[Force Sync] Bulk syncing ${state.products.length} products...`);
        await supabaseService.saveProductsBulk(state.products);
      } catch (err) {
        console.warn('Failed to bulk sync products, falling back to batch sync:', err);
        await syncTask('products', state.products, async (product) => {
          await supabaseService.saveProduct(product);
        });
      }

      await Promise.allSettled([
        syncTask('customers', state.customers, async (customer) => {
          await supabaseService.saveCustomer(customer);
        }),
        (async () => {
          try {
            console.log(`[Force Sync] Bulk syncing ${state.transactions.length} transactions...`);
            const chunkSize = 1000;
            for (let i = 0; i < state.transactions.length; i += chunkSize) {
              const chunk = state.transactions.slice(i, i + chunkSize);
              await (supabaseService as any).saveTransactionsBulk(chunk);
            }
          } catch (err) {
            console.warn('Failed to bulk sync transactions:', err);
          }
        })(),
        syncTask('online orders', state.onlineOrders, async (order) => {
          await supabaseService.saveOnlineOrder(order);
        }),
        syncTask('coa accounts', state.coaList, async (coa) => {
          await (supabaseService as any).saveCoaAccount(coa);
        }),
        syncTask('suppliers', state.suppliers, async (supplier) => {
          await (supabaseService as any).saveSupplier(supplier);
        }),
        syncTask('purchase orders', state.purchaseOrders, async (po) => {
          await (supabaseService as any).savePurchaseOrder(po);
        }),
        // Journal Entries are synced in bulk chunks to prevent 400 timeout and NaN errors
        (async () => {
          try {
            console.log(`[Force Sync] Bulk syncing ${state.journalEntries.length} journals...`);
            const sanitized = state.journalEntries.map(j => ({
              ...j,
              debit: Number(j.debit) || 0,
              credit: Number(j.credit) || 0
            }));
            const chunkSize = 1000;
            for (let i = 0; i < sanitized.length; i += chunkSize) {
              const chunk = sanitized.slice(i, i + chunkSize);
              await (supabaseService as any).saveJournalEntriesBulk(chunk);
            }
          } catch (err) {
            console.warn('Failed to bulk sync journals:', err);
          }
        })(),
        syncTask('ksa users', state.users, async (user) => {
          await (supabaseService as any).saveUser(user);
        }),
        syncTask('zakat records', state.zakatRecords, async (record) => {
          await (supabaseService as any).saveZakatRecord(record);
        }),
        syncTask('zakat distributions', state.zakatDistributions, async (dist) => {
          await (supabaseService as any).saveZakatDistribution(dist);
        }),
        syncTask('kasbon payments', state.kasbonPayments, async (payment) => {
          await supabaseService.saveKasbonPayment(payment);
        }),
        syncTask('expenses', state.expenses, async (expense) => {
          await supabaseService.saveExpense(expense);
        }),
        syncTask('branches', state.branches, async (branch) => {
          await supabaseService.saveBranch(branch);
        }),
        syncTask('shift closings', state.shiftClosings || [], async (sc) => {
          await supabaseService.saveClosing(sc);
        }),
      ]);

      try {
        console.log('[Force Sync] Syncing settings...');
        await supabaseService.saveStoreSettings(state.settings);
      } catch (e) {
        console.warn('Failed to sync settings:', e);
      }

      const recentLogs = state.auditLogs.slice(0, 100);
      await syncTask('audit logs', recentLogs, async (log) => {
        await supabaseService.saveAuditLog(log);
      });

      console.log('[Force Sync] Cloud sync completed successfully.');
    } catch (e) {
      console.error('[Force Sync] Error:', e);
    }
  }
}));


if (typeof window !== 'undefined') {
  setTimeout(() => {
    const store = useAppStore.getState();
    const { expenses, journalEntries, coaList, currentUser } = store;
    
    let expensesChanged = false;
    let journalsChanged = false;

    const getAutoCoaId = (desc: string) => {
      const d = desc.toLowerCase();
      if (d.includes('belanja') || d.includes('stok') || d.includes('kulakan') || d.includes('telur') || d.includes('persediaan') || d.includes('roti') || d.includes('cimory') || d.includes('sosis') || d.includes('minuman') || d.includes('basreng') || d.includes('snack') || d.includes('indomaret') || d.includes('alfagift')) {
        if (d.includes('bensin') || d.includes('listrik') || d.includes('air')) return undefined;
        return '1110';
      }
      if (d.includes('honor') || d.includes('gaji') || d.includes('tunjangan') || d.includes('bonus')) return '5101'; // Default ke Beban Gaji
      if (d.includes('bensin') || d.includes('transport') || d.includes('parkir') || d.includes('bengkel')) return '5400';
      if (d.includes('tarik tunai') || d.includes('kembalian transfer') || d.includes('nominal transfer') || d.includes('transfer bank')) return '1103';
      
      const findCoa = (nameQuery: string) => coaList.find(c => c.name.toLowerCase().includes(nameQuery))?.code;
      
      if (d.includes('talangan') || d.includes('cod')) return findCoa('qardh') || findCoa('piutang') || '1107'; // Piutang Qardh
      if (d.includes('ipl')) return findCoa('ipl') || '2106'; // Titipan IPL
      if (d.includes('simpanan')) return findCoa('simpanan') || '3103'; // Simpanan Sukarela
      if (d.includes('pemeliharaan') || d.includes('perbaikan')) return findCoa('pemeliharaan') || '5400';
      if (d.includes('jasa transfer')) return findCoa('pendapatan administrasi') || '4-1000';
      
      return undefined;
    };

    const newExpenses = expenses.map(exp => {
      if (!exp.coaId || exp.coaId === '5400' || exp.coaId === '1101') {
        const autoCoa = getAutoCoaId(exp.description);
        if (autoCoa && exp.coaId !== autoCoa) {
          expensesChanged = true;
          return { ...exp, coaId: autoCoa };
        }
      }
      return exp;
    });

    if (expensesChanged) {
      useAppStore.setState({ expenses: newExpenses });
      saveStorage('ksa_expenses', newExpenses, currentUser?.tenantId);
      console.log('Migrated legacy kas kecil expense COAs.');
    }
    
    const newJournals = journalEntries.map(j => {
      if (j.referenceType === 'AUTO_BEBAN' && j.account === '5400') {
        const autoCoa = getAutoCoaId(j.description);
        if (autoCoa && j.account !== autoCoa) {
          journalsChanged = true;
          return { ...j, account: autoCoa };
        }
      }
      return j;
    });

    if (journalsChanged) {
      useAppStore.setState({ journalEntries: newJournals });
      saveStorage('ksa_journal_entries', newJournals, currentUser?.tenantId);
      console.log('Migrated legacy kas kecil journal entries COAs.');
    }
  }, 3000);
}

