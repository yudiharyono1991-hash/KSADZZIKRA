import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAppStore } from '../../store';
import { isSupabaseConfigured } from '../../lib/supabase';
import { 
  Building, 
  Clock, 
  Calendar, 
  AlertTriangle,
  Database,
  User,
  ShieldAlert,
  Menu,
  LogOut,
  ChevronDown,
  KeyRound,
  X,
  Users,
  Bell,
  RefreshCw,
  ShoppingBag,
  Sun,
  Moon
} from 'lucide-react';

interface TopBarProps {
  onToggleSidebar?: () => void;
  onToggleDesktopSidebar?: () => void;
}

const LiveClock = () => {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex items-center space-x-3 text-right">
      <div className="text-[10px] font-bold tracking-wider text-gray-700 dark:text-slate-300">
        <div className="flex items-center space-x-1 justify-end">
          <Calendar className="w-3.5 h-3.5 text-green-700" />
          <span>{time.toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' })}</span>
        </div>
        <div className="flex items-center space-x-1 justify-end text-gray-500 dark:text-slate-400 font-mono mt-0.5 font-semibold text-[9px]">
          <Clock className="w-3 h-3 text-green-600" />
          <span>{time.toLocaleTimeString('id-ID', { hour12: false })} WIB</span>
        </div>
      </div>
    </div>
  );
};

export default function TopBar({ onToggleSidebar, onToggleDesktopSidebar }: TopBarProps) {
  const rawTransactions = useAppStore(s => s.transactions);
  const rawProducts = useAppStore(s => s.products);
  const currentUser = useAppStore(s => s.currentUser);
  const branches = useAppStore(s => s.branches);
  const activeBranchId = useAppStore(s => s.activeBranchId);
  const setActiveBranchId = useAppStore(s => s.setActiveBranchId);
  const logout = useAppStore(s => s.logout);
  const users = useAppStore(s => s.users);
  const updateUser = useAppStore(s => s.updateUser);
  const rawOnlineOrders = useAppStore(s => s.onlineOrders);
  const rawNotifications = useAppStore(s => s.notifications);
  const markNotificationAsRead = useAppStore(s => s.markNotificationAsRead);
  const isDarkMode = useAppStore(s => s.isDarkMode);
  const toggleDarkMode = useAppStore(s => s.toggleDarkMode);
  const syncFromSupabase = useAppStore(s => s.syncFromSupabase);

  const isGlobalAdmin = !currentUser?.branchId || ['OWNER', 'SUPERADMIN', 'PENGURUS'].includes(currentUser?.role || '');
  const userBranchId = currentUser?.branchId;

  const products = useMemo(
    () => (rawProducts || []).filter(p => isGlobalAdmin || p.branchId === userBranchId || !p.branchId),
    [rawProducts, isGlobalAdmin, userBranchId]
  );

  const productMap = useMemo(() => {
    const map = new Map<string, any>();
    (products || []).forEach(p => map.set(p.id, p));
    return map;
  }, [products]);

  const [isSyncing, setIsSyncing] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const handlePasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !newPassword) return;
    const activeUser = users.find(u => u.username === currentUser.username);
    if (activeUser) {
      updateUser(activeUser.id, { password: newPassword });
      alert('Kata sandi berhasil diperbarui!');
    }
    setNewPassword('');
    setIsPasswordModalOpen(false);
    setIsUserMenuOpen(false);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setIsNotifOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const { todaySales, todayPPOBSales, todayMargin, todayPPOBMargin } = useMemo(() => {
    const now = new Date();
    const todayDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    let sales = 0;
    let ppobSales = 0;
    let margin = 0;
    let ppobMargin = 0;

    (rawTransactions || []).forEach(tx => {
      if (!isGlobalAdmin && tx.branchId !== userBranchId) return;
      if (tx.isVoided || !String(tx.timestamp || '').startsWith(todayDateStr)) return;

      let itemPhys = 0;
      let itemPpob = 0;
      let hasPPOB = false;
      let hasPhysical = false;

      tx.items?.forEach((item: any) => {
        const prod = productMap.get(item.productId);
        const line = Number(item.price || 0) * Number(item.quantity || 0);
        if (prod?.isPPOB) {
          itemPpob += line;
          hasPPOB = true;
        } else {
          itemPhys += line;
          hasPhysical = true;
        }
      });

      const itemSum = itemPhys + itemPpob;
      if (itemSum > 0) {
        const physShare = Math.round(tx.totalAmount * (itemPhys / itemSum));
        sales += physShare;
        ppobSales += (tx.totalAmount - physShare);
      } else {
        sales += tx.totalAmount;
      }

      if (hasPPOB && !hasPhysical) {
        ppobMargin += (tx.marginContribution || 0);
      } else if (!hasPPOB && hasPhysical) {
        margin += (tx.marginContribution || 0);
      } else {
        let pMargin = 0;
        let pPpobMargin = 0;
        (tx.items || []).forEach((i: any) => {
          const prod = productMap.get(i.productId);
          const cogs = i.costPrice || prod?.costPrice || 0;
          const m = (i.price - cogs) * i.quantity;
          if (prod?.isPPOB) pPpobMargin += m;
          else pMargin += m;
        });
        const totalCalcM = pMargin + pPpobMargin;
        if (totalCalcM > 0) {
          const ratio = (tx.marginContribution || 0) / totalCalcM;
          margin += pMargin * ratio;
          ppobMargin += pPpobMargin * ratio;
        } else {
          margin += (tx.marginContribution || 0);
        }
      }
    });

    return { todaySales: sales, todayPPOBSales: ppobSales, todayMargin: margin, todayPPOBMargin: ppobMargin };
  }, [rawTransactions, productMap, isGlobalAdmin, userBranchId]);

  const lowStockCount = useMemo(() => products.filter(p => p.stock <= p.minStock).length, [products]);

  const userBranchName = currentUser?.branchId 
    ? branches.find(b => b.id === currentUser?.branchId)?.name || 'Pusat Utama'
    : 'Pusat Utama';

  const pendingUsersCount = useMemo(() => users?.filter(u => !u.isApproved).length || 0, [users]);
  const pendingOnlineOrdersCount = useMemo(
    () => (rawOnlineOrders || []).filter(o => (isGlobalAdmin || o.branchId === userBranchId) && o.status === 'PENDING').length,
    [rawOnlineOrders, isGlobalAdmin, userBranchId]
  );

  const expiringProducts = useMemo(() => {
    const thirtyDaysFromNow = new Date();
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);
    return products.filter(p => {
      if (!p.expiryDate || p.stock <= 0) return false;
      return new Date(p.expiryDate) <= thirtyDaysFromNow;
    });
  }, [products]);
  
  const unreadNotifications = useMemo(() => (rawNotifications || []).filter(n => {
    if (!isGlobalAdmin && n.branchId !== userBranchId) return false;
    if (n.isRead) return false;
    if (n.excludeUsernames && currentUser?.username && n.excludeUsernames.includes(currentUser.username)) return false;
    if (n.targetRole) {
      const roles = Array.isArray(n.targetRole) ? n.targetRole : [n.targetRole];
      if (!roles.includes(currentUser?.role as any)) return false;
    }
    if (n.branchId && currentUser?.branchId && n.branchId !== currentUser.branchId) return false;
    return true;
  }), [rawNotifications, currentUser, isGlobalAdmin, userBranchId]);
  
  const handleRefresh = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      if (typeof syncFromSupabase === 'function') {
        await syncFromSupabase();
      } else {
        window.location.reload();
      }
    } catch (e) {
      window.location.reload();
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <header id="app-topbar" className="h-16 bg-gradient-to-r from-emerald-50 via-white to-green-50 border-b-2 border-green-700 px-4 md:px-6 flex items-center justify-between sticky top-0 z-40 bg-opacity-95 backdrop-blur-md select-none print:hidden">
      
      {/* Brand Context */}
      <div className="flex items-center space-x-1.5 md:space-x-2 text-gray-500 dark:text-slate-400 font-semibold text-xs">
        {/* Mobile Hamburger */}
        {onToggleSidebar && (
          <button 
            onClick={onToggleSidebar}
            className="p-1.5 -ml-1 mr-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-gray-700 dark:text-slate-300 rounded-lg md:hidden transition-colors"
            aria-label="Buka Menu Mobile"
          >
            <Menu className="w-5 h-5 text-green-800" />
          </button>
        )}
        {/* Desktop Hamburger */}
        {onToggleDesktopSidebar && (
          <button 
            onClick={onToggleDesktopSidebar}
            className="p-1.5 -ml-1 mr-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-gray-700 dark:text-slate-300 rounded-lg hidden md:block transition-colors"
            aria-label="Buka/Tutup Menu Desktop"
          >
            <Menu className="w-5 h-5 text-green-800" />
          </button>
        )}
        <Building className="w-4.5 h-4.5 text-green-700 hidden sm:inline" />
        <span className="text-gray-800 dark:text-slate-200 font-extrabold font-sans">KSA Mart</span>
        <span className="text-gray-300 hidden sm:inline">|</span>
        
        {isSupabaseConfigured ? (
          <span className="bg-green-50 text-green-700 text-[10px] uppercase font-black tracking-wider px-2 pl-1.5 py-1 rounded-full border border-green-150 flex items-center">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse mr-1.5"></span>
            <span className="hidden xs:inline">Supabase Aktif</span>
            <span className="xs:hidden">Supabase</span>
          </span>
        ) : (
          <span className="bg-amber-50 text-amber-700 text-[10px] uppercase font-black tracking-wider px-2 pl-1.5 py-1 rounded-full border border-amber-150 flex items-center">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mr-1.5"></span>
            Offline
          </span>
        )}
      </div>

      {/* Real-time stats & Profile context */}
      <div className="flex items-center space-x-4 md:space-x-5">
        
        {/* Refresh Button */}
        <button 
          onClick={handleRefresh}
          disabled={isSyncing}
          className={`p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-green-100 text-gray-500 dark:text-slate-400 hover:text-green-700 rounded-lg transition-colors cursor-pointer ${isSyncing ? 'opacity-60 cursor-not-allowed' : ''}`}
          title={isSyncing ? 'Sedang menarik data dari Supabase...' : 'Tarik Data Terbaru dari Supabase (PPOB, Transaksi, dll)'}
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-green-600' : ''}`} />
        </button>

        {/* Expiring Products Alert */}
        {expiringProducts.length > 0 && (
          <div className="relative group cursor-pointer">
            <div className="flex items-center space-x-1.5 bg-red-50 text-red-800 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border border-red-150">
              <Bell className="w-3.5 h-3.5 text-red-600 animate-pulse" />
              <span className="hidden sm:inline">{expiringProducts.length} Hampir Expired</span>
              <span className="sm:hidden">{expiringProducts.length} Expired</span>
            </div>
            
            {/* Dropdown list of expiring products on hover */}
            <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800 rounded-xl shadow-lg z-50 py-2 hidden group-hover:block">
              <div className="px-3 pb-2 border-b border-gray-100 dark:border-slate-800 mb-1">
                <span className="text-xs font-bold text-gray-800 dark:text-slate-200">Peringatan Kedaluwarsa</span>
              </div>
              <div className="max-h-48 overflow-y-auto">
                {expiringProducts.map(p => (
                  <div key={p.id} className="px-3 py-1.5 hover:bg-slate-50 dark:bg-slate-800 flex justify-between items-center text-xs">
                    <span className="font-semibold text-gray-700 dark:text-slate-300 truncate max-w-[140px]">{p.name}</span>
                    <span className="text-[10px] font-mono text-red-600 font-bold bg-red-50 px-1 rounded border border-red-100">
                      {new Date(p.expiryDate!).toLocaleDateString('id-ID')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
        
        {lowStockCount > 0 && (
          <div className="flex items-center space-x-1.5 bg-amber-50 text-amber-800 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border border-amber-150">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 animate-bounce" />
            <span className="hidden sm:inline">{lowStockCount} Stok Low</span>
            <span className="sm:hidden">{lowStockCount} Low</span>
          </div>
        )}

        {/* Pending Users Warning Header */}
        {pendingUsersCount > 0 && (currentUser?.role === 'OWNER' || currentUser?.role === 'ADMIN') && (
          <div className="flex items-center space-x-1.5 bg-red-50 text-red-800 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border border-red-150 cursor-pointer" onClick={() => window.location.hash = '#/admin-management'}>
            <Users className="w-3.5 h-3.5 text-red-600 animate-pulse" />
            <span className="hidden sm:inline">{pendingUsersCount} Akun Pending</span>
            <span className="sm:hidden">{pendingUsersCount} Akun</span>
          </div>
        )}

        {/* Live Counters */}
        {currentUser && (currentUser.role === 'OWNER' || currentUser.role === 'ADMIN' || currentUser.role === 'CASHIER') && (
          <div className="hidden lg:flex items-center space-x-4 text-[10px] font-bold uppercase tracking-wider border-l border-r border-gray-100 dark:border-slate-800 px-5">
            <div className="flex flex-col">
              <div className="flex justify-between items-center mb-1">
                <span className="text-[9px] text-gray-500">FISIK:</span>
                <span className="font-mono text-[9px]">Rp {todaySales.toLocaleString('id-ID')}</span>
              </div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-[9px] text-gray-500">PPOB:</span>
                <span className="font-mono text-[9px]">Rp {todayPPOBSales.toLocaleString('id-ID')}</span>
              </div>
                <div className="border-t border-gray-200 dark:border-slate-700 mt-0.5 pt-0.5 flex justify-between items-center whitespace-nowrap">
                  <span className="text-gray-400 mr-2">TOTAL OMSET HARI INI</span>
                  <span className="font-extrabold text-gray-900 dark:text-white font-mono">Rp {(todaySales + todayPPOBSales).toLocaleString('id-ID')}</span>
                </div>
            </div>
            
            <div className="flex flex-col ml-4">
              <div className="flex justify-between items-center mb-1">
                <span className="text-[9px] text-gray-500">FISIK:</span>
                <span className="font-mono text-[9px] text-green-600">Rp {todayMargin.toLocaleString('id-ID')}</span>
              </div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-[9px] text-gray-500">PPOB:</span>
                <span className="font-mono text-[9px] text-green-600">Rp {todayPPOBMargin.toLocaleString('id-ID')}</span>
              </div>
                <div className="border-t border-gray-200 dark:border-slate-700 mt-0.5 pt-0.5 flex justify-between items-center whitespace-nowrap">
                  <span className="text-gray-400 mr-2">MARGIN BERKAH</span>
                  <span className="font-extrabold text-green-700 dark:text-green-500 font-mono">Rp {(todayMargin + todayPPOBMargin).toLocaleString('id-ID')}</span>
                </div>
            </div>
          </div>
        )}

        {/* Dark Mode Toggle */}
        <button 
          onClick={() => toggleDarkMode()}
          className="p-2 text-gray-500 dark:text-slate-400 hover:bg-gray-100 dark:bg-slate-800 rounded-full transition cursor-pointer"
          title="Ubah Tema"
        >
          {isDarkMode ? <Sun className="w-5 h-5 text-amber-500" /> : <Moon className="w-5 h-5" />}
        </button>

        {/* Notification Bell */}
        {currentUser && (
          <div className="relative" ref={notifRef}>
            <button 
              onClick={() => {
                setIsNotifOpen(!isNotifOpen);
                setIsUserMenuOpen(false);
              }}
              className="relative p-2 text-gray-500 dark:text-slate-400 hover:bg-gray-100 dark:bg-slate-800 rounded-full transition cursor-pointer"
            >
              <Bell className="w-5 h-5" />
              {(lowStockCount > 0 || pendingUsersCount > 0 || expiringProducts.length > 0 || pendingOnlineOrdersCount > 0 || unreadNotifications.length > 0) && (
                <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white animate-pulse"></span>
              )}
            </button>
            
            {isNotifOpen && (
              <>
                <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800 rounded-xl shadow-lg z-50 py-2 animate-in fade-in slide-in-from-top-2">
                  <div className="px-4 py-2 border-b border-gray-50 flex justify-between items-center">
                    <h3 className="font-bold text-gray-800 dark:text-slate-200 text-sm">Notifikasi</h3>
                    <span className="text-[10px] bg-green-100 text-green-800 px-2 py-0.5 rounded-full font-bold">Baru</span>
                  </div>
                  <div className="max-h-64 overflow-y-auto">
                    {unreadNotifications.map(notif => (
                      <div 
                        key={notif.id} 
                        className="px-4 py-3 hover:bg-slate-50 dark:bg-slate-800 border-b border-gray-50 flex items-start gap-3 cursor-pointer"
                        onClick={() => {
                          markNotificationAsRead(notif.id);
                          setIsNotifOpen(false);
                          if (notif.link) window.location.hash = `#${notif.link}`;
                        }}
                      >
                        <div className="p-1.5 bg-blue-100 text-blue-700 rounded-lg shrink-0"><Bell className="w-4 h-4"/></div>
                        <div>
                          <p className="text-xs font-bold text-gray-800 dark:text-slate-200">{notif.title}</p>
                          <p className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">{notif.message}</p>
                        </div>
                      </div>
                    ))}
                    
                    {pendingUsersCount > 0 && currentUser.role === 'OWNER' && (
                      <div className="px-4 py-3 hover:bg-slate-50 dark:bg-slate-800 border-b border-gray-50 flex items-start gap-3 cursor-pointer">
                        <div className="p-1.5 bg-amber-100 text-amber-700 rounded-lg shrink-0"><Users className="w-4 h-4"/></div>
                        <div>
                          <p className="text-xs font-bold text-gray-800 dark:text-slate-200">Persetujuan Akun</p>
                          <p className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">Ada {pendingUsersCount} staf baru menunggu persetujuan (*Approve*) dari Owner.</p>
                        </div>
                      </div>
                    )}
                    {lowStockCount > 0 && (
                      <div className="px-4 py-3 hover:bg-slate-50 dark:bg-slate-800 border-b border-gray-50 flex items-start gap-3 cursor-pointer">
                        <div className="p-1.5 bg-red-100 text-red-700 rounded-lg shrink-0"><Database className="w-4 h-4"/></div>
                        <div>
                          <p className="text-xs font-bold text-gray-800 dark:text-slate-200">Peringatan Stok Menipis</p>
                          <p className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">{lowStockCount} barang telah mencapai batas minimum stok. Segera *restock*!</p>
                        </div>
                      </div>
                    )}
                    {expiringProducts.length > 0 && (
                      <div className="px-4 py-3 hover:bg-slate-50 dark:bg-slate-800 border-b border-gray-50 flex items-start gap-3 cursor-pointer">
                        <div className="p-1.5 bg-purple-100 text-purple-700 rounded-lg shrink-0"><ShieldAlert className="w-4 h-4"/></div>
                        <div>
                          <p className="text-xs font-bold text-gray-800 dark:text-slate-200">Peringatan Kedaluwarsa</p>
                          <p className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">{expiringProducts.length} barang akan *expired* dalam 30 hari ke depan.</p>
                        </div>
                      </div>
                    )}
                    {pendingOnlineOrdersCount > 0 && (
                      <div className="px-4 py-3 hover:bg-slate-50 dark:bg-slate-800 border-b border-gray-50 flex items-start gap-3 cursor-pointer" onClick={() => { setIsNotifOpen(false); window.location.hash = '#/online-orders'; }}>
                        <div className="p-1.5 bg-blue-100 text-blue-700 rounded-lg shrink-0"><ShoppingBag className="w-4 h-4"/></div>
                        <div>
                          <p className="text-xs font-bold text-gray-800 dark:text-slate-200">Pesanan Online Baru</p>
                          <p className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">Ada {pendingOnlineOrdersCount} pesanan online baru yang menunggu diproses.</p>
                        </div>
                      </div>
                    )}
                    {lowStockCount === 0 && pendingUsersCount === 0 && expiringProducts.length === 0 && pendingOnlineOrdersCount === 0 && unreadNotifications.length === 0 && (
                      <div className="px-4 py-6 text-center">
                        <p className="text-xs text-gray-400">Belum ada notifikasi baru</p>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* User Identity Display */}
        {currentUser && (
          <div className="relative" ref={userMenuRef}>
            <button 
              onClick={() => {
                setIsUserMenuOpen(!isUserMenuOpen);
                setIsNotifOpen(false);
              }}
              className="flex items-center space-x-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-1.5 px-3 rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-green-500/20 cursor-pointer"
            >
              <div className="w-6 h-6 bg-green-100 rounded-full flex items-center justify-center">
                <User className="w-3.5 h-3.5 text-green-800" />
              </div>
              <div className="text-left leading-tight hidden sm:block">
                <p className="text-[10px] font-extrabold text-gray-800 dark:text-slate-200 font-sans tracking-wide uppercase">{currentUser.name}</p>
                <p className="text-[8px] text-gray-500 dark:text-slate-400 font-mono italic">
                  {currentUser.role} • {userBranchName}
                </p>
                {currentUser.phone && (
                  <p className="text-[9px] text-gray-500 dark:text-slate-400 font-bold mt-0.5 tracking-wider">
                    {currentUser.phone}
                  </p>
                )}
              </div>
              <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-200 ${isUserMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Dropdown Menu */}
            {isUserMenuOpen && (
              <>
                <div className="absolute right-0 mt-2 w-48 bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800 rounded-xl shadow-lg z-50 py-1 overflow-hidden animate-in fade-in slide-in-from-top-2">
                  <div className="px-4 py-3 border-b border-gray-50 bg-slate-50 dark:bg-slate-800/50">
                    <p className="text-xs font-bold text-gray-800 dark:text-slate-200 truncate">{currentUser.name}</p>
                    <p className="text-[10px] text-gray-500 dark:text-slate-400 truncate">{currentUser.username}</p>
                    <div className="mt-2 flex items-center space-x-1 text-[10px] text-green-700 font-semibold bg-green-50 px-2 py-1 rounded">
                      <Building className="w-3 h-3" />
                      <span>{userBranchName}</span>
                    </div>
                  </div>
                  <button 
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      setIsPasswordModalOpen(true);
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm text-gray-700 dark:text-slate-300 hover:bg-slate-100 dark:bg-slate-800 flex items-center space-x-2 transition-colors font-medium border-b border-gray-50 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4 text-green-600" />
                    <span>Ubah Kata Sandi</span>
                  </button>
                  <button 
                    onClick={() => {
                      if (window.confirm("Apakah Anda yakin ingin keluar dari sistem? Anda harus login kembali setelah ini.")) {
                        setIsUserMenuOpen(false);
                        logout();
                      }
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 flex items-center space-x-2 transition-colors font-medium cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Keluar</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Branch Selector (OWNER ONLY) */}
        {currentUser?.role === 'OWNER' && (
          <div className="hidden lg:flex items-center space-x-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg px-2 py-1 shadow-sm">
            <Building className="w-3 h-3 text-green-700" />
            <select
              value={activeBranchId}
              onChange={(e) => setActiveBranchId(e.target.value)}
              className="text-[10px] font-bold text-gray-700 dark:text-slate-300 bg-transparent outline-none focus:ring-0 cursor-pointer uppercase w-24"
            >
              <option value="">SEMUA CABANG</option>
              {branches.map(b => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Clock display */}
        <LiveClock />
      </div>

      {/* Change Password Modal */}
      {isPasswordModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in fade-in zoom-in-95">
            <div className="bg-green-700 p-4 flex justify-between items-center text-white">
              <h3 className="font-bold flex items-center gap-2">
                <KeyRound className="w-5 h-5" />
                Ubah Kata Sandi
              </h3>
              <button onClick={() => setIsPasswordModalOpen(false)} className="hover:bg-green-600 p-1 rounded-lg transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handlePasswordChange} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-600 dark:text-slate-400 uppercase mb-1">Kata Sandi Baru</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full border border-gray-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-green-500 outline-none"
                  placeholder="Masukkan sandi baru..."
                  minLength={4}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsPasswordModalOpen(false)}
                  className="px-4 py-2 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 text-gray-700 dark:text-slate-300 text-sm font-bold rounded-lg transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-bold rounded-lg transition-colors"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
}
