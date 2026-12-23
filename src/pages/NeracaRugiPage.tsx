import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../store';
import { useBranchData } from '../hooks/useBranchData';
import * as XLSX from 'xlsx';
import { useReactToPrint } from 'react-to-print';
import PrintHeader from '../components/Print/PrintHeader';
import PrintFooter from '../components/Print/PrintFooter';
import {
  TrendingUp,
  Scale,
  ShieldCheck,
  Lock,
  Unlock,
  Printer,
  FileSpreadsheet,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  RefreshCw,
  Coins,
  ArrowRight
} from 'lucide-react';

const jakartaDateFormatter = new Intl.DateTimeFormat('fr-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Jakarta'
});

const getDateFromTimestamp = (isoString: string | Date | number | undefined) => {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return String(isoString).split('T')[0];
  return jakartaDateFormatter.format(d);
};

const getCachedDate = (raw: string | Date | number | undefined, cache: Map<string, string>): string => {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const cached = cache.get(raw);
    if (cached !== undefined) return cached;
    const formatted = getDateFromTimestamp(raw);
    cache.set(raw, formatted);
    return formatted;
  }
  return getDateFromTimestamp(raw);
};

const getLocalDateString = (offsetDays = 0) => {
  const d = new Date();
  if (offsetDays !== 0) {
    d.setDate(d.getDate() + offsetDays);
  }
  return jakartaDateFormatter.format(d);
};

const roundRp = (val: number) => Math.round(Number(val) || 0);
const formatRp = (val: number) => Math.round(Number(val) || 0).toLocaleString('id-ID');

export default function NeracaRugiPage() {
  const navigate = useNavigate();
  const { transactions, products, expenses, journalEntries, currentUser, activeBranchId, branches, addLog, addNotification, settings, customers } = useBranchData();
  const users = useAppStore(state => state.users);
  const coaList = useAppStore(state => state.coaList);
  const ensureFullAccountingLoaded = useAppStore(state => state.ensureFullAccountingLoaded);
  useEffect(() => { ensureFullAccountingLoaded(); }, [ensureFullAccountingLoaded]);
  const reportRef = useRef<HTMLDivElement>(null);
  const isOwner = currentUser?.role === 'OWNER' || currentUser?.role === 'SUPERADMIN' || currentUser?.role === 'PENGURUS';
  const isReadOnlyRole = !isOwner && currentUser?.role !== 'MANAGER';

  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}-01`; // Start of current month
  });
  const [endDate, setEndDate] = useState(() => getLocalDateString());
  const [showDetailedExpenses, setShowDetailedExpenses] = useState(false);

  // Pagination for Customer Receivables
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const coaMap = useMemo(() => {
    const map = new Map<string, any>();
    (coaList || []).forEach((c: any) => {
      if (c?.code) map.set(c.code, c);
    });
    return map;
  }, [coaList]);

  const productMap = useMemo(() => new Map((products || []).map((p: any) => [p.id, p])), [products]);

  // Calculate historical debt dynamically in O(C + T + J) without nested loops
  const customerData = useMemo(() => {
    const dateCache = new Map<string, string>();
    const txById = new Map<string, any>();
    const txStats = new Map<string, { lastActivityDate: string | null; hadActivityThisMonth: boolean }>();
    const jeStats = new Map<string, { futureDebits: number; futureCredits: number; hadActivityThisMonth: boolean; lastActivityDate: string | null }>();

    (transactions || []).forEach(tx => {
      if (!tx) return;
      txById.set(tx.id, tx);
      if (tx.customerId && tx.paymentMethod === 'KASBON') {
        const entry = txStats.get(tx.customerId) || { lastActivityDate: null, hadActivityThisMonth: false };
        if (!entry.lastActivityDate || tx.timestamp > entry.lastActivityDate) {
          entry.lastActivityDate = tx.timestamp;
        }
        const txDateOnly = getCachedDate(tx.timestamp, dateCache);
        if (txDateOnly >= startDate && txDateOnly <= endDate) {
          entry.hadActivityThisMonth = true;
        }
        txStats.set(tx.customerId, entry);
      }
    });

    (journalEntries || []).forEach(je => {
      if (!je) return;
      const jeDateOnly = getCachedDate(je.date, dateCache);

      if (je.referenceType === 'MANUAL' && je.referenceId) {
        const entry = jeStats.get(je.referenceId) || { futureDebits: 0, futureCredits: 0, hadActivityThisMonth: false, lastActivityDate: null };
        if (!entry.lastActivityDate || je.date > entry.lastActivityDate) {
          entry.lastActivityDate = je.date;
        }
        if (jeDateOnly >= startDate && jeDateOnly <= endDate) {
          entry.hadActivityThisMonth = true;
        }
        jeStats.set(je.referenceId, entry);
      }

      const accLower = je.account ? je.account.toLowerCase() : '';
      const isPiutang = je.account === 'PIUTANG_DAGANG' || accLower.includes('piutang') || je.account === '1-1030';
      if (isPiutang) {
        let relatedCustId: string | undefined;
        if (je.referenceType === 'AUTO_TRANSAKSI') {
          relatedCustId = txById.get(je.referenceId)?.customerId;
        } else if (je.referenceType === 'MANUAL') {
          relatedCustId = je.referenceId;
        }

        if (relatedCustId) {
          const entry = jeStats.get(relatedCustId) || { futureDebits: 0, futureCredits: 0, hadActivityThisMonth: false, lastActivityDate: null };
          if (jeDateOnly > endDate) {
            entry.futureDebits += (Number(je.debit) || 0);
            entry.futureCredits += (Number(je.credit) || 0);
          } else if (jeDateOnly >= startDate && jeDateOnly <= endDate) {
            entry.hadActivityThisMonth = true;
          }
          jeStats.set(relatedCustId, entry);
        }
      }
    });

    return (customers || []).map(c => {
      const tStat = txStats.get(c.id);
      const jStat = jeStats.get(c.id);
      const futureDebits = jStat?.futureDebits || 0;
      const futureCredits = jStat?.futureCredits || 0;
      const hadActivityThisMonth = Boolean(tStat?.hadActivityThisMonth || jStat?.hadActivityThisMonth);
      let lastActivityDate = tStat?.lastActivityDate || null;
      if (jStat?.lastActivityDate && (!lastActivityDate || jStat.lastActivityDate > lastActivityDate)) {
        lastActivityDate = jStat.lastActivityDate;
      }

      const historicalDebt = roundRp((Number(c.debtAmount) || 0) - futureDebits + futureCredits);
      return { ...c, historicalDebt, hadActivityThisMonth, lastActivityDate };
    });
  }, [customers, journalEntries, transactions, startDate, endDate]);

  const kasbonCustomers = useMemo(() => {
    return customerData
      .filter(c => c.historicalDebt > 0 || (c.historicalDebt <= 0 && c.hadActivityThisMonth))
      .sort((a, b) => b.historicalDebt - a.historicalDebt);
  }, [customerData]);

  // Persistent Input values for Balance Sheet (saves to localStorage)
  const autoReceivablesVal = useMemo(() => {
    return kasbonCustomers.reduce((sum, c) => sum + (c.historicalDebt > 0 ? c.historicalDebt : 0), 0);
  }, [kasbonCustomers]);

  const piutangKaryawanVal = useMemo(() => {
    return users.reduce((sum, u) => sum + (u.debtAmount || 0), 0);
  }, [users]);

  const [receivablesVal, setReceivablesVal] = useState(() => {
    const saved = localStorage.getItem('ksa_neraca_receivables');
    return saved ? Number(saved) : 0;
  });

  // Sync auto if it changes (or just use it directly, but we want it to be part of totalAssets)
  const activeReceivablesVal = autoReceivablesVal;

  const [accountsPayables, setAccountsPayables] = useState(() => {
    const saved = localStorage.getItem('ksa_neraca_payables');
    return saved ? Number(saved) : 0;
  });
  const [equityCapitalInput, setEquityCapitalInput] = useState(() => {
    const saved = localStorage.getItem('ksa_neraca_equity');
    return saved ? Number(saved) : 0;
  });
  const [initialStoreCapital, setInitialStoreCapital] = useState(() => {
    const saved = localStorage.getItem('ksa_neraca_initial_capital');
    return saved ? Number(saved) : 0;
  });

  // Balanced Lock state
  const [isAutoBalanced, setIsAutoBalanced] = useState(() => {
    const saved = localStorage.getItem('ksa_neraca_auto_balanced');
    return saved ? saved === 'true' : true;
  });

  // Save editable positions to localStorage when modified
  useEffect(() => {
    localStorage.setItem('ksa_neraca_receivables', String(receivablesVal));
  }, [receivablesVal]);

  useEffect(() => {
    localStorage.setItem('ksa_neraca_payables', String(accountsPayables));
  }, [accountsPayables]);

  useEffect(() => {
    localStorage.setItem('ksa_neraca_equity', String(equityCapitalInput));
  }, [equityCapitalInput]);

  useEffect(() => {
    localStorage.setItem('ksa_neraca_initial_capital', String(initialStoreCapital));
  }, [initialStoreCapital]);

  useEffect(() => {
    localStorage.setItem('ksa_neraca_auto_balanced', String(isAutoBalanced));
  }, [isAutoBalanced]);

  // === MASTER KEYWORD MAP: sesuai arahan Pak Grandis (INPUT JURNAL KAS KECIL.pdf) ===
  const isInventoryExpense = (exp: any) => {
    const acc = (exp.coaId || '').toLowerCase();
    const desc = (exp.description || '').toLowerCase();

    if (acc.includes('1110') || acc.includes('1109') || acc.includes('persediaan')) return true;
    if (desc.includes('persediaan') || desc.includes('kulakan')) return true;
    if (desc.includes('stok') && !desc.includes('stok opname')) return true;
    if ((desc.includes('belanja') || desc.includes('beli ')) && !desc.includes('bensin') && !desc.includes('listrik') && !desc.includes('air')) return true;
    if (desc.includes('telur') || desc.includes('cadar') || desc.includes('roti') || desc.includes('cimory') || desc.includes('sosis') || desc.includes('basreng') || desc.includes('snack') || desc.includes('minuman') || desc.includes('aqua') || desc.includes('indomaret') || desc.includes('alfagift') || desc.includes('sales ') || desc.includes('wings') || desc.includes('pokka') || desc.includes('tango') || desc.includes('permen') || desc.includes('croisant') || desc.includes('crois') || desc.includes('donasin') || desc.includes('kontak') || desc.includes('setor roti') || desc.includes('crystal') || desc.includes('indogrosir') || desc.includes('indomart') || desc.includes('stop kontak') || desc.includes('kopi') || desc.includes('pisang') || desc.includes('plastik')) return true;
    if (desc.includes('tarik tunai') || desc.includes('tarik uang') || desc.includes('kembalian transfer') || desc.includes('nominal transfer') || desc.includes('transfer bank') || desc.includes('setor transfer')) return true;
    if (desc.includes('talang') || desc.includes('paket cod') || desc.includes('cod paket') || desc.includes('paket ksa') || desc.includes('paket cs')) return true;
    if (desc.includes('setor ipl') || desc.includes('bayar ipl') || desc.includes('setoripl')) return true;
    if (desc.includes('simpanan pokok') || desc.includes('simpanan wajib')) return true;
    if (desc.includes('angsuran pembiayaan') || desc.includes('cicilan anggota')) return true;
    if (desc.includes('setor mainan') || desc.includes('mainan')) return true;

    const coa = coaMap.get(exp.coaId);
    if (coa) {
      if (coa.category === 'ASSET') return true;
      if (coa.category === 'LIABILITY') return true;
      if (coa.category === 'EQUITY') return true;
      if (coa.category === 'REVENUE') return false;
      if (coa.category === 'EXPENSE') return false;
    }

    if (exp.kasAccountId && (exp.kasAccountId.startsWith('1110') || exp.kasAccountId.startsWith('1109'))) return true;
    return false;
  };
  
  const isInventoryJournal = (j: any) => {
    const acc = j.account?.toLowerCase() || '';
    const desc = j.description?.toLowerCase() || '';
    if (acc.includes('kas') || acc.includes('1102') || acc.includes('1101') || acc.includes('1103') || acc.includes('1020')) return false;
    if (desc.includes('bayar belanja') || desc.includes('pelunasan') || desc.includes('piutang')) return false;

    return (j.referenceType === 'AUTO_BEBAN' || j.referenceType === 'MANUAL') && Number(j.debit) > 0 && (
      acc.includes('persediaan') ||
      acc.includes('1110') ||
      acc.includes('1109') ||
      desc.includes('persediaan') ||
      desc.includes('stok') ||
      desc.includes('kulakan') ||
      (desc.includes('belanja') && !desc.includes('bensin') && !desc.includes('listrik') && !desc.includes('air') && !desc.includes('operasional')) ||
      desc.includes('paket cod') ||
      desc.includes('cadar') ||
      desc.includes('telur') || desc.includes('roti') || desc.includes('cimory') || desc.includes('sosis') || desc.includes('basreng') || desc.includes('snack') || desc.includes('minuman') || desc.includes('aqua') || desc.includes('indomaret') || desc.includes('alfagift') || desc.includes('sales ') || desc.includes('wings') || desc.includes('pokka') || desc.includes('tango') || desc.includes('permen') || desc.includes('croisant') || desc.includes('crois') || desc.includes('donasin') || desc.includes('kontak') || desc.includes('setor roti') || desc.includes('crystal') || desc.includes('indogrosir') || desc.includes('indomart') || desc.includes('stop kontak') || desc.includes('kopi') || desc.includes('pisang') || desc.includes('plastik')
    );
  };

  const isOtherIncome = (exp: any) => {
    if ((Number(exp.amount) || 0) >= 0) return false;
    const coa = coaMap.get(exp.coaId);
    if (coa) {
      if (coa.category === 'REVENUE' || coa.category === 'EXPENSE') return true;
      if (coa.category === 'ASSET' || coa.category === 'LIABILITY' || coa.category === 'EQUITY') return false;
    }
    const desc = (exp.description || '').toLowerCase();
    if (desc.includes('ipl') || desc.includes('titipan') || desc.includes('simpanan')) return false;
    return true;
  };

  // Single-pass aggregation for Transactions (both Period and All-Time up to endDate)
  const {
    periodPhysicalRevenue,
    periodPpobRevenue,
    periodPhysicalHPP,
    periodPpobHPP,
    allTimeTransactionsRevenue,
    allTimeTransactionsHPP
  } = useMemo(() => {
    const dateCache = new Map<string, string>();
    let pPhysRev = 0;
    let pPpobRev = 0;
    let pPhysHpp = 0;
    let pPpobHpp = 0;
    let allRev = 0;
    let allHpp = 0;

    (transactions || []).forEach(tx => {
      if (!tx || !tx.timestamp || tx.isVoided) return;
      const txDate = getCachedDate(tx.timestamp, dateCache);
      if (txDate > endDate) return;

      const txTotal = Number(tx.totalAmount) || 0;
      allRev += txTotal;

      const inPeriod = txDate >= startDate;
      let itemPhysRev = 0;
      let itemPpobRev = 0;

      (tx.items || []).forEach(it => {
        const qty = Number(it.quantity) || 0;
        let cp = Number(it.costPrice || 0);
        const productData = productMap.get(it.productId);
        const itemHppRaw = cp * qty;
        allHpp += itemHppRaw;

        if (inPeriod) {
          if (!cp && productData) {
            const isBox = it.productName?.toLowerCase().includes('(box)');
            cp = isBox ? Number(productData.boxCostPrice || 0) : Number(productData.costPrice || 0);
          }
          const itemRevenue = (Number(it.price) || 0) * qty;
          const itemHpp = cp * qty;
          if (productData?.isPPOB) {
            itemPpobRev += itemRevenue;
            pPpobHpp += itemHpp;
          } else {
            itemPhysRev += itemRevenue;
            pPhysHpp += itemHpp;
          }
        }
      });

      if (inPeriod) {
        const itemSum = itemPhysRev + itemPpobRev;
        if (itemSum > 0) {
          const physShare = Math.round(txTotal * (itemPhysRev / itemSum));
          pPhysRev += physShare;
          pPpobRev += (txTotal - physShare);
        } else {
          pPhysRev += txTotal;
        }
      }
    });

    return {
      periodPhysicalRevenue: pPhysRev,
      periodPpobRevenue: pPpobRev,
      periodPhysicalHPP: pPhysHpp,
      periodPpobHPP: pPpobHpp,
      allTimeTransactionsRevenue: allRev,
      allTimeTransactionsHPP: allHpp
    };
  }, [transactions, productMap, startDate, endDate]);

  // Single-pass aggregation for Expenses (Period & All-Time up to endDate)
  const {
    filteredExpenses,
    filteredOtherIncome,
    periodTransactionsExpenses,
    periodExpensesOtherIncome,
    allTimeTransactionsExpenses,
    allTimeTransactionsOtherIncome
  } = useMemo(() => {
    const dateCache = new Map<string, string>();
    const fExp: any[] = [];
    const fOthInc: any[] = [];
    let pExpTotal = 0;
    let pOthIncTotal = 0;
    let allExpTotal = 0;
    let allOthIncTotal = 0;

    (expenses || []).forEach(exp => {
      if (!exp || !exp.date) return;
      const expDate = getCachedDate(exp.date, dateCache);
      if (expDate > endDate) return;

      const amt = Number(exp.amount) || 0;
      const isInv = isInventoryExpense(exp);
      const isOth = isOtherIncome(exp);
      const inPeriod = expDate >= startDate;

      if (amt >= 0 && !isInv) {
        allExpTotal += amt;
        if (inPeriod) {
          fExp.push(exp);
          pExpTotal += amt;
        }
      }
      if (isOth) {
        const absAmt = Math.abs(amt);
        allOthIncTotal += absAmt;
        if (inPeriod) {
          fOthInc.push(exp);
          pOthIncTotal += absAmt;
        }
      }
    });

    return {
      filteredExpenses: fExp,
      filteredOtherIncome: fOthInc,
      periodTransactionsExpenses: pExpTotal,
      periodExpensesOtherIncome: pOthIncTotal,
      allTimeTransactionsExpenses: allExpTotal,
      allTimeTransactionsOtherIncome: allOthIncTotal
    };
  }, [expenses, coaMap, startDate, endDate]);

  // Single-pass aggregation for Journal Entries (Manual P&L, Cash Account Balances, & Kas Kecil Inventory)
  const {
    periodManualRevenue,
    periodManualHPP,
    periodManualExpenses,
    manualExpenseItems,
    manualOtherIncomeItems,
    periodManualOtherIncomeAmount,
    allTimeManualRevenue,
    allTimeManualHPP,
    allTimeManualExpenses,
    balanceKasKecilRaw,
    balanceKasUtamaUsangRaw,
    balanceBankRaw,
    balanceQrisRaw,
    balanceRadarRaw,
    balanceDanaRaw,
    kasKecilInventoryEntries,
    kasKecilInventoryRaw
  } = useMemo(() => {
    const dateCache = new Map<string, string>();
    let pManRev = 0;
    let pManHpp = 0;
    let pManExp = 0;
    let pManOthInc = 0;
    const expItems: any[] = [];
    const othIncItems: any[] = [];

    let allManRev = 0;
    let allManHpp = 0;
    let allManExp = 0;

    let bKasKecil = initialStoreCapital;
    let bKasUtamaUsang = 0;
    let bBank = 0;
    let bQris = 0;
    let bRadar = 0;
    let bDana = 0;

    const invEntries: any[] = [];
    let kkInvTotal = 0;

    (journalEntries || []).forEach(j => {
      if (!j) return;
      const isInvJ = isInventoryJournal(j);
      const debit = Number(j.debit) || 0;
      const credit = Number(j.credit) || 0;

      if (isInvJ) {
        invEntries.push(j);
        kkInvTotal += debit - credit;
      }

      const jd = getCachedDate(j.date, dateCache);
      if (!jd || jd > endDate) return;

      const rawAcc = String(j.account || '').trim();
      const acc = rawAcc.toLowerCase();
      const match = rawAcc.match(/^(\d+[\d-]*)/);
      const accCode = match ? match[1] : (rawAcc.includes(' - ') ? rawAcc.split(' - ')[0].trim() : rawAcc);

      if (accCode === '1101' || acc.includes('kas utama') || acc.includes('kas tunai') || acc.startsWith('1-100') || accCode === '1100') {
        bKasUtamaUsang += debit - credit;
      } else if (accCode === '1102' || acc.includes('kas kecil')) {
        bKasKecil += debit - credit;
      } else if (acc.includes('1020') || acc.includes('1-1020') || acc.includes('qris')) {
        bQris += debit - credit;
      } else if (acc.includes('1103') || acc.includes('1104') || acc.includes('bank')) {
        bBank += debit - credit;
      } else if (acc.includes('1050') || acc.includes('1-1050') || acc.includes('radar pulsa')) {
        bRadar += debit - credit;
      } else if (acc.includes('1117') || acc.includes('1054') || acc.includes('1-1054') || acc.includes('dokuku') || acc.includes('saldo dana')) {
        bDana += debit - credit;
      }

      if (j.referenceType === 'MANUAL' && j.account && !isInvJ) {
        const inPeriod = jd >= startDate;
        if (j.account.startsWith('4-') || j.account.startsWith('4') || j.account.startsWith('7-') || j.account.startsWith('7')) {
          allManRev += credit - debit;
        } else if (j.account.startsWith('6-') || j.account.startsWith('6') || j.account.startsWith('54') || acc.includes('beban operasional')) {
          allManExp += debit - credit;
        } else if (j.account.startsWith('5-') || j.account.startsWith('5')) {
          allManHpp += debit - credit;
        }

        if (inPeriod) {
          if (j.account.startsWith('42') || j.account.startsWith('7-') || j.account.startsWith('7')) {
            const amt = credit - debit;
            pManOthInc += amt;
            othIncItems.push({
              id: j.id || Math.random().toString(),
              date: j.date || new Date().toISOString(),
              description: j.description || j.account,
              category: 'JURNAL UMUM',
              amount: amt
            });
          } else if (j.account.startsWith('4-') || j.account.startsWith('4')) {
            pManRev += credit - debit;
          } else if (j.account.startsWith('6-') || j.account.startsWith('6') || j.account.startsWith('54') || acc.includes('beban operasional')) {
            const amt = debit - credit;
            pManExp += amt;
            expItems.push({
              id: j.id || Math.random().toString(),
              date: j.date || new Date().toISOString(),
              description: j.description || j.account,
              category: 'JURNAL UMUM',
              amount: amt
            });
          } else if (j.account.startsWith('5-') || j.account.startsWith('5')) {
            pManHpp += debit - credit;
          }
        }
      }
    });

    invEntries.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

    return {
      periodManualRevenue: pManRev,
      periodManualHPP: pManHpp,
      periodManualExpenses: pManExp,
      manualExpenseItems: expItems,
      manualOtherIncomeItems: othIncItems,
      periodManualOtherIncomeAmount: pManOthInc,
      allTimeManualRevenue: allManRev,
      allTimeManualHPP: allManHpp,
      allTimeManualExpenses: allManExp,
      balanceKasKecilRaw: bKasKecil,
      balanceKasUtamaUsangRaw: bKasUtamaUsang,
      balanceBankRaw: bBank,
      balanceQrisRaw: bQris,
      balanceRadarRaw: bRadar,
      balanceDanaRaw: bDana,
      kasKecilInventoryEntries: invEntries,
      kasKecilInventoryRaw: kkInvTotal
    };
  }, [journalEntries, initialStoreCapital, startDate, endDate]);

  const periodOtherIncome = roundRp(periodExpensesOtherIncome + periodManualOtherIncomeAmount);

  const displayExpenses = useMemo(
    () => [...filteredExpenses, ...manualExpenseItems].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [filteredExpenses, manualExpenseItems]
  );
  const displayOtherIncome = useMemo(
    () => [...filteredOtherIncome, ...manualOtherIncomeItems].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [filteredOtherIncome, manualOtherIncomeItems]
  );

  // Grouping expenses by CoA / Category
  const groupedExpenses = useMemo(() => {
    const groups: Record<string, { total: number; items: any[] }> = {};
    
    displayExpenses.forEach(exp => {
      let groupName = exp.description || "Beban Operasional";
      
      if (exp.coaId) {
         const coa = coaMap.get(exp.coaId);
         if (coa) groupName = coa.name;
      } 
      else if (exp.description) {
         const descLower = exp.description.toLowerCase();
         if (descLower.includes('gaji') || descLower.includes('honor')) groupName = "Beban Gaji & Honor Karyawan";
         else if (descLower.includes('listrik') || descLower.includes('air') || descLower.includes('pdam') || descLower.includes('pln')) groupName = "Beban Listrik & Air";
         else if (descLower.includes('internet') || descLower.includes('wifi') || descLower.includes('indihome')) groupName = "Beban Internet & Komunikasi";
         else if (descLower.includes('kebersihan') || descLower.includes('keamanan') || descLower.includes('sampah')) groupName = "Beban Kebersihan & Keamanan";
         else if (descLower.includes('konsumsi') || descLower.includes('makan') || descLower.includes('snack')) groupName = "Beban Konsumsi";
         else if (descLower.includes('ongkir') || descLower.includes('kurir') || descLower.includes('transport') || descLower.includes('bensin') || descLower.includes('parkir')) groupName = "Beban Transportasi & Ongkir";
         else if (descLower.includes('atk') || descLower.includes('tulis') || descLower.includes('kertas') || descLower.includes('fotocopy') || descLower.includes('print')) groupName = "Beban Perlengkapan (ATK)";
         else if (descLower.includes('plastik') || descLower.includes('kresek') || descLower.includes('solasi') || descLower.includes('lakban')) groupName = "Beban Perlengkapan (Packing)";
         else if (descLower.includes('admin') || descLower.includes('biaya bank') || descLower.includes('transfer')) groupName = "Beban Administrasi Bank";
         else if (descLower.includes('sedekah') || descLower.includes('infaq') || descLower.includes('zakat')) groupName = "Beban Amal & Zakat";
         else if (descLower.includes('perbaikan') || descLower.includes('service') || descLower.includes('maintenance')) groupName = "Beban Pemeliharaan & Perbaikan";
         else if (descLower.includes('marketing') || descLower.includes('iklan') || descLower.includes('promo')) groupName = "Beban Pemasaran & Iklan";
         else if (exp.category === 'JURNAL UMUM') {
           const parts = exp.description.split('-');
           if (parts.length > 1) {
             groupName = parts.slice(1).join('-').trim();
           } else {
             groupName = exp.description;
           }
         }
      }
      
      groupName = groupName.charAt(0).toUpperCase() + groupName.slice(1);
      if (!groups[groupName]) {
        groups[groupName] = { total: 0, items: [] };
      }
      groups[groupName].total += Math.abs(Number(exp.amount) || 0);
      groups[groupName].items.push(exp);
    });

    return Object.entries(groups)
      .map(([name, data]) => ({ name, total: roundRp(data.total), items: data.items }))
      .sort((a, b) => b.total - a.total);
  }, [displayExpenses, coaMap]);

  // Rounded Rupiah totals for Laba Rugi (no excessive trailing decimal digits)
  const totalPhysicalRevenue = roundRp(periodPhysicalRevenue + periodManualRevenue);
  const roundedPpobRevenue = roundRp(periodPpobRevenue);
  const totalRevenue = totalPhysicalRevenue + roundedPpobRevenue;

  const totalPhysicalHPP = roundRp(periodPhysicalHPP + periodManualHPP);
  const roundedPpobHPP = roundRp(periodPpobHPP);
  const totalHPP = totalPhysicalHPP + roundedPpobHPP;

  const grossProfit = totalRevenue - totalHPP;
  const grossProfitPhysical = totalPhysicalRevenue - totalPhysicalHPP;
  const grossProfitPpob = roundedPpobRevenue - roundedPpobHPP;

  const totalExpenses = roundRp(periodTransactionsExpenses + periodManualExpenses);
  const netProfit = grossProfit + periodOtherIncome - totalExpenses;
  const zakatRateDecimal = (settings.charityZakatPercentage || 2.5) / 100;
  const zakatReserve = Math.round(Math.max(0, netProfit) * zakatRateDecimal);

  // Rounded Rupiah balances for Neraca (Aktiva vs Pasiva)
  const balanceKasKecil = roundRp(balanceKasKecilRaw);
  const balanceBank = roundRp(balanceBankRaw);
  const balanceQris = roundRp(balanceQrisRaw);
  const balanceDigital = roundRp(balanceRadarRaw + balanceDanaRaw);
  const cashOnHand = balanceKasKecil + balanceBank + balanceQris + balanceDigital;

  const physicalInventory = useMemo(
    () => (products || []).reduce((sum, p) => p.isPPOB ? sum : sum + ((Number(p.costPrice) || 0) * (Number(p.stock) || 0)), 0),
    [products]
  );
  const kasKecilInventory = roundRp(kasKecilInventoryRaw);
  const valueOfInventory = roundRp(physicalInventory) + kasKecilInventory;

  const allTimeRevenue = allTimeTransactionsRevenue + allTimeManualRevenue;
  const allTimeExpenses = allTimeTransactionsExpenses + allTimeManualExpenses;
  const allTimeHPP = allTimeTransactionsHPP + allTimeManualHPP;
  const allTimeProfit = roundRp(allTimeRevenue - allTimeHPP - allTimeExpenses + allTimeTransactionsOtherIncome - balanceKasUtamaUsangRaw);

  const roundedManualReceivables = roundRp(receivablesVal);
  const roundedEmployeeReceivables = roundRp(piutangKaryawanVal);
  const roundedActiveReceivables = roundRp(autoReceivablesVal);
  const totalAssets = cashOnHand + valueOfInventory + roundedActiveReceivables + roundedManualReceivables + roundedEmployeeReceivables;

  const roundedAccountsPayables = roundRp(accountsPayables);
  const balancedCapitalValue = totalAssets - allTimeProfit - roundedAccountsPayables;
  const activeEquityValue = isAutoBalanced ? balancedCapitalValue : roundRp(equityCapitalInput);
  const totalLiabilitiesAndEquity = roundedAccountsPayables + activeEquityValue + allTimeProfit;

  const netDifference = Math.abs(totalAssets - totalLiabilitiesAndEquity);
  const isBalanced = netDifference < 100;

  // Sync back balanced valuation if locked
  const handleTriggerAutoBalance = () => {
    setIsAutoBalanced(true);
    setEquityCapitalInput(Math.round(balancedCapitalValue));
  };

  const handleExportExcel = () => {
    const ws_data = [
      ["=== LAPORAN NERACA LABA RUGI SYARIAH (Buku Kasir Terkunci) ==="],
      ["Periode:", `${startDate} s/d ${endDate}`],
      ["Dicetak Pada:", `${new Date().toLocaleString('id-ID')} WIB`],
      [],
      ["--- LAPORAN LABA RUGI PERIODIK ---"],
      ["Pendapatan Usaha (Omset Penjualan)", totalRevenue],
      ["Harga Pokok Penjualan (HPP)", -totalHPP],
      ["LABA KOTOR PERNIAGAAN", grossProfit],
      ...groupedExpenses.map(g => [`  - ${g.name}`, -g.total]),
      ["Total Beban Operasional", -totalExpenses],
      ["LABA BERSIH OPERASIONAL", netProfit],
      [`Cadangan ${settings.charityTitle || 'Zakat Usaha'} (${settings.charityZakatPercentage || 2.5}%)`, zakatReserve],
      [],
      ["--- NERACA POSISI KEUANGAN (PSAK 101) ---"],
      ["POS AKTIVA (ASET)", "Jumlah", "POS PASIVA (LIABILITAS / MODAL)", "Jumlah"],
      ["Kas & Setara Kas", cashOnHand, "Utang (Qardh/Kewajiban)", roundedAccountsPayables],
      ["1110 - Persediaan Unit Toko", valueOfInventory, "Dana Syirkah Temporer", activeEquityValue],
      ["Piutang Dagang (Penjualan)", roundedManualReceivables, "Laba Ditahan / Ekuitas", allTimeProfit],
      ["TOTAL AKTIVA", totalAssets, "TOTAL PASIVA", totalLiabilitiesAndEquity],
      [],
      ["Status Audit", isBalanced ? 'SEIMBANG/BALANCE' : 'SELISIH PENYESUAIAN'],
      ["Selisih Deviasi", netDifference]
    ];

    const ws = XLSX.utils.aoa_to_sheet(ws_data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Neraca Laba Rugi");
    XLSX.writeFile(wb, `Neraca_Laba_Rugi_KSAMart_${startDate}_to_${endDate}.xlsx`);
  };

  const handlePrint = useReactToPrint({
    contentRef: reportRef,
    documentTitle: `Neraca_Laba_Rugi_KSAMart_${startDate}_to_${endDate}`,
    onAfterPrint: () => addLog('PRINT_REPORT', 'FINANCE', `Mencetak Laporan Neraca & Laba Rugi periode ${startDate} sd ${endDate}`)
  });

  return (
    <div className="space-y-6">
      
      {/* INTERACTIVE UI (Hidden during print) */}
      <div className="print:hidden space-y-6">

      {/* HEADER CARD */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-gray-200 dark:border-slate-700/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="font-extrabold text-slate-800 dark:text-slate-200 text-sm flex items-center space-x-1.5">
              <Scale className="w-5 h-5 text-[#388e3c]" />
              <span>Neraca Laba Rugi Syariah</span>
            </h2>
            <span className="bg-green-50 text-green-800 text-[10px] uppercase font-mono font-extrabold px-2.5 py-0.5 rounded-full border border-green-200">
              Double-Entry Ledger Verified
            </span>
          </div>
          <p className="text-[11px] text-gray-400 mt-0.5">
            Laporan posisi keuangan (Neraca) komprehensif dan perhitungan laba rugi real-time tanpa selisih deviasi.
          </p>
        </div>

        {/* Filters and Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center space-x-1.5 bg-slate-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg px-2 py-1">
            <Calendar className="w-3.5 h-3.5 text-gray-500 dark:text-slate-400" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="bg-transparent border-none text-xs focus:outline-none text-slate-700 dark:text-slate-300 font-medium"
            />
            <span className="text-gray-455 text-xs">s/d</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="bg-transparent border-none text-xs focus:outline-none text-slate-700 dark:text-slate-300 font-medium"
            />
          </div>

          {isOwner ? (
            <button
              onClick={() => {
                addLog('REPORT_APPROVAL', 'FINANCE', `Owner menyetujui Laporan Neraca & Laba Rugi periode ${startDate} sd ${endDate}.`);
                addNotification({
                  title: 'Laporan Keuangan Disetujui',
                  message: `Owner telah menyetujui Laporan Neraca & Laba Rugi periode ${startDate} sd ${endDate}.`,
                  type: 'INFO',
                  targetRole: ['ADMIN', 'MANAGER'],
                  link: '/laba-rugi'
                });
                alert('Laporan berhasil disetujui!');
              }}
              className="bg-green-600 hover:bg-green-700 text-white font-bold text-xs py-1.5 px-3.5 rounded-lg flex items-center space-x-1 shadow-xs transition-colors"
            >
              <span>Setujui Laporan</span>
            </button>
          ) : (
            <button
              onClick={() => {
                addLog('REPORT_APPROVAL', 'FINANCE', `Mengirim Laporan Neraca & Laba Rugi periode ${startDate} sd ${endDate} untuk persetujuan Owner.`);
                addNotification({
                  title: 'Approval Laporan Keuangan',
                  message: `Laporan Neraca & Laba Rugi periode ${startDate} sd ${endDate} dari Cabang ${activeBranchId || 'Pusat'} menunggu persetujuan.`,
                  type: 'APPROVAL',
                  targetRole: ['OWNER', 'PENGURUS'],
                  excludeUsernames: currentUser?.username ? [currentUser.username] : [],
                  link: '/laba-rugi'
                });
                alert('Laporan berhasil dikirim ke Owner/Pengurus untuk persetujuan!');
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs py-1.5 px-3.5 rounded-lg flex items-center space-x-1 shadow-xs transition-colors"
            >
              <span>Kirim Laporan</span>
            </button>
          )}

          <button
            onClick={handleExportExcel}
            className="bg-white dark:bg-slate-900 hover:bg-slate-50 dark:bg-slate-800 active:scale-95 active:bg-gray-100 text-gray-700 dark:text-slate-300 border border-gray-200 dark:border-slate-700 font-bold text-xs py-1.5 px-3 rounded-lg flex items-center space-x-1 shadow-sm hover:shadow transition-all"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#388e3c]" />
            <span>Unduh Excel</span>
          </button>

          <button
            onClick={handlePrint}
            className="bg-indigo-600 hover:bg-indigo-700 active:scale-95 active:bg-indigo-800 text-white font-bold text-xs py-1.5 px-3.5 rounded-lg flex items-center space-x-1 shadow-sm hover:shadow transition-all"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak PDF/Kertas</span>
          </button>
        </div>
      </div>

      {/* AUTO BACK BALANCE LOCK NOTIFIER CONTAINER - "KUNCI TIDAK ADA SELISIH LAGI" */}
      <div className={`p-4 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all duration-200 ${isAutoBalanced
          ? 'bg-green-50/75 border-green-100 text-green-950'
          : isBalanced
            ? 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white'
            : 'bg-amber-50/75 border-amber-200 text-amber-950'
        }`}>
        <div className="flex items-start md:items-center space-x-3.5">
          <div className={`p-2 rounded-xl flex-shrink-0 ${isAutoBalanced
              ? 'bg-green-100/80 text-green-700'
              : isBalanced
                ? 'bg-slate-150 text-slate-600 dark:text-slate-400'
                : 'bg-amber-105 text-amber-700'
            }`}>
            {isAutoBalanced ? (
              <Lock className="w-5 h-5 text-green-700 animate-pulse" />
            ) : (
              <Unlock className="w-5 h-5 text-amber-600" />
            )}
          </div>
          <div>
            <h4 className="font-extrabold text-xs">
              {isAutoBalanced
                ? '🛡️ Kunci Anti-Selisih Otomatis Aktif (Neraca Terkunci Seimbang)'
                : isBalanced
                  ? '✓ Neraca Seimbang Secara Manual'
                  : '⚠️ PERHATIAN: NERACA MENGALAMI SELISIH BUKU'}
            </h4>
            <div className="text-[11px] opacity-90 mt-1 leading-relaxed">
              {isAutoBalanced
                ? <p>Formula balancing pintar otomatis mengunci nilai Modal Sendiri agar saldo Aktiva (Aset) & Pasiva (Kewajiban) selalu seimbang Rp 0 tanpa selisih deviasi.</p>
                : isBalanced
                  ? <p>Angka saldo seimbang dengan modal manual yang Anda inputkan. Selisih adalah Rp 0.</p>
                  : (
                    <div className="space-y-1 mt-1">
                      <p className="font-semibold text-red-100">Terdapat selisih/ketimpangan buku sebesar Rp {formatRp(netDifference)}. Apa yang harus dilakukan?</p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        <li>Pastikan Anda sudah menginput <strong>Modal Awal / Setoran Kas</strong> melalui menu Arus Kas/Jurnal.</li>
                        <li>Periksa apakah ada Kasbon/Piutang atau Pengeluaran Beban yang salah input/belum tercatat.</li>
                        <li>Jika ini adalah penggunaan pertama aplikasi, klik tombol <strong>"Seimbangkan & Kunci"</strong> di sebelah kanan untuk langsung menyeimbangkan selisih ini secara otomatis ke akun Modal Penyeimbang.</li>
                      </ul>
                    </div>
                  )}
            </div>
          </div>
        </div>

        <div className="flex-shrink-0">
          {isAutoBalanced ? (
            <button
              onClick={() => setIsAutoBalanced(false)}
              className="bg-white dark:bg-slate-900 hover:bg-slate-100 dark:bg-slate-800 text-slate-750 font-bold text-[10px] uppercase tracking-wider px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 transition-all flex items-center space-x-1"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Buka Kunci Manual</span>
            </button>
          ) : (
            <button
              onClick={handleTriggerAutoBalance}
              className="bg-green-700 hover:bg-green-800 text-white font-bold text-[10px] uppercase tracking-wider px-4 py-1.5 rounded-lg transition-all flex items-center space-x-1.5 shadow-sm shadow-green-950/20"
            >
              <Lock className="w-3.5 h-3.5 text-amber-400" />
              <span>Seimbangkan & Kunci</span>
            </button>
          )}
        </div>
      </div>

      {/* CORE SPLIT: LABA RUGI vs NERACA */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* SECTION 1: INCOME STATEMENT (LABA RUGI) */}
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-xs flex flex-col justify-between">
          <div className="space-y-4">
            <div className="border-b border-gray-100 dark:border-slate-800 pb-3.5 flex justify-between items-center">
              <h3 className="font-bold text-slate-800 dark:text-slate-200 text-sm flex items-center space-x-2">
                <TrendingUp className="w-5 h-5 text-[#307c34]" />
                <span>Laporan Laba Rugi Operasional</span>
              </h3>
              <span className="text-[10px] text-gray-400 font-mono">Periode Tersaring</span>
            </div>

            {/* Calculations Fields */}
            <div className="space-y-3.5 text-xs">
              <div className="space-y-1">
                <div className="flex justify-between font-bold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 px-3.5 py-2.5 rounded-lg border">
                  <span>PENDAPATAN PENJUALAN</span>
                  <span className="font-mono">Rp {formatRp(totalRevenue)}</span>
                </div>
                <div className="flex justify-between items-center pl-4 py-1">
                  <span className="text-gray-500 dark:text-slate-400 font-medium">Pendapatan Fisik</span>
                  <span className="text-slate-600 font-medium font-mono">Rp {formatRp(totalPhysicalRevenue)}</span>
                </div>
                <div className="flex justify-between items-center pl-4 py-1">
                  <span className="text-gray-500 dark:text-slate-400 font-medium">Pendapatan PPOB</span>
                  <span className="text-slate-600 font-medium font-mono">Rp {formatRp(roundedPpobRevenue)}</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between items-center px-3.5 py-1.5 border-b border-dashed border-gray-200 dark:border-slate-700 bg-red-50/30">
                  <span className="text-slate-700 font-bold">BEBAN POKOK PENJUALAN (HPP)</span>
                  <span className="text-red-700 font-bold font-mono">- Rp {formatRp(totalHPP)}</span>
                </div>
                <div className="flex justify-between items-center pl-4 py-1">
                  <span className="text-gray-500 dark:text-slate-400 font-medium">HPP Produk Fisik</span>
                  <span className="text-red-700/80 font-semibold font-mono">- Rp {formatRp(totalPhysicalHPP)}</span>
                </div>
                <div className="flex justify-between items-center pl-4 py-1">
                  <span className="text-gray-500 dark:text-slate-400 font-medium">HPP Layanan PPOB</span>
                  <span className="text-red-700/80 font-semibold font-mono">- Rp {formatRp(roundedPpobHPP)}</span>
                </div>
              </div>

              <div className="space-y-1 mt-2">
                <div className="flex justify-between font-bold text-green-800 bg-green-50/40 px-3.5 py-2 rounded-lg border border-green-100/60">
                  <span>LABA KOTOR PENJUALAN (PSAK 102)</span>
                  <span className="font-mono">Rp {formatRp(grossProfit)}</span>
                </div>
                <div className="flex justify-between items-center pl-4 py-1">
                  <span className="text-gray-500 dark:text-slate-400 font-medium">Laba Kotor Fisik</span>
                  <span className="text-green-700 font-medium font-mono">Rp {formatRp(grossProfitPhysical)}</span>
                </div>
                <div className="flex justify-between items-center pl-4 py-1">
                  <span className="text-gray-500 dark:text-slate-400 font-medium">Laba Kotor PPOB</span>
                  <span className="text-green-700 font-medium font-mono">Rp {formatRp(grossProfitPpob)}</span>
                </div>
              </div>

              <div className="pt-2 pb-1">
                <div className="flex justify-between items-center font-bold text-blue-800 border-b pb-1 mb-2">
                  <span>PENDAPATAN LAINNYA (DARI KASIR)</span>
                  <span className="text-[10px] text-gray-400 font-medium">{displayOtherIncome.length} transaksi</span>
                </div>
                <div className="space-y-2 pl-4 max-h-48 overflow-y-auto pr-1">
                  {displayOtherIncome.length === 0 ? (
                    <p className="text-gray-400 text-[11px] italic">Tidak ada pendapatan lainnya terjurnal.</p>
                  ) : (
                    displayOtherIncome.map((exp) => (
                      <div key={exp.id} className="flex justify-between text-[11px] text-gray-600 dark:text-slate-400 hover:text-slate-900 dark:text-white transition-colors py-0.5">
                        <span className="pr-4 flex-1">
                          <span className="text-gray-400 mr-1">[{new Date(exp.date).toLocaleDateString('id-ID')}]</span>
                          • {exp.description} {exp.category !== 'MANUAL' && exp.category !== 'JURNAL UMUM' ? `(${exp.category})` : ''}
                        </span>
                        <span className="text-blue-700 font-mono whitespace-nowrap">
                          {exp.amount >= 0 ? '+ Rp ' : '- Rp '}{formatRp(Math.abs(exp.amount))}
                        </span>
                      </div>
                    ))
                  )}
                </div>
                <div className="flex justify-between font-bold text-blue-700 pl-4 py-1.5 mt-1 border-t border-blue-100/50 text-[11px]">
                  <span>Total Pendapatan Lainnya</span>
                  <span className="font-mono">+ Rp {formatRp(periodOtherIncome)}</span>
                </div>
              </div>

              <div className="pt-2">
                <div className="flex justify-between items-center font-bold text-slate-755 border-b pb-1 mb-2">
                  <span>RINCIAN BEBAN OPERASIONAL (EXPENSES)</span>
                  <div className="flex items-center space-x-2">
                    <button 
                      onClick={() => setShowDetailedExpenses(!showDetailedExpenses)}
                      className="text-[9px] font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 transition-colors"
                    >
                      {showDetailedExpenses ? 'TAMPILKAN RINGKASAN CoA' : 'LIHAT DETAIL TRANSAKSI'}
                    </button>
                    <span className="text-[10px] text-gray-400 font-medium">{displayExpenses.length} transaksi</span>
                  </div>
                </div>

                <div className="space-y-2 pl-4 max-h-96 overflow-y-auto pr-1">
                  {displayExpenses.length === 0 ? (
                    <p className="text-gray-400 text-[11px] italic">Tidak ada pengeluaran terjurnal pada periode ini.</p>
                  ) : showDetailedExpenses ? (
                    displayExpenses.map((exp) => (
                      <div key={exp.id} className="flex justify-between text-[11px] text-gray-600 dark:text-slate-400 hover:text-slate-900 dark:text-white transition-colors py-0.5">
                        <span className="pr-4 flex-1">
                          <span className="text-gray-400 mr-1">[{new Date(exp.date).toLocaleDateString('id-ID')}]</span> 
                          • {exp.description} {exp.category ? `(${exp.category})` : ''}
                        </span>
                        <span className="text-red-700 font-mono whitespace-nowrap">- Rp {formatRp(Math.abs(exp.amount))}</span>
                      </div>
                    ))
                  ) : (
                    groupedExpenses.map((group, idx) => (
                      <div key={idx} className="flex justify-between text-[11px] text-slate-700 dark:text-slate-300 font-medium hover:text-slate-900 dark:text-white py-1.5 border-b border-dashed border-gray-100 dark:border-slate-800 last:border-0">
                        <span className="pr-4 flex-1 text-[12px] font-semibold">
                          • {group.name}
                        </span>
                        <span className="text-red-700 font-mono font-bold whitespace-nowrap">- Rp {formatRp(group.total)}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex justify-between font-bold text-gray-500 dark:text-slate-400 pl-4 py-2 mt-2 border-t border-gray-100 dark:border-slate-800 text-[11px]">
                  <span>Total Kebutuhan Biaya Operasi</span>
                  <span className="font-mono text-red-700">Rp {formatRp(totalExpenses)}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-3 pt-3 border-t border-gray-100 dark:border-slate-800">
            <div className="flex justify-between font-extrabold text-slate-900 dark:text-white text-sm py-3 bg-slate-50 dark:bg-slate-800 px-3.5 rounded-lg border">
              <span>{netProfit >= 0 ? 'LABA BERSIH (SEBELUM DIBAGI HASIL)' : 'RUGI BERSIH BERJALAN'}</span>
              <span className={`${netProfit >= 0 ? 'text-green-800' : 'text-red-600'} font-mono`}>
                {netProfit < 0 ? '-' : ''}Rp {formatRp(Math.abs(netProfit))}
              </span>
            </div>

            <div className="bg-[#e8f5e9]/50 border border-[#c8e6c9]/65 p-3.5 rounded-xl text-[11px] text-[#1b5e20] leading-relaxed">
              <div className="flex justify-between items-center font-bold mb-1">
                <span className="flex items-center space-x-1">
                  <Coins className="w-3.5 h-3.5 text-amber-500" />
                  <span>Informasi Cadangan {settings.charityTitle || 'Amal/Zakat'} ({settings.charityZakatPercentage || 2.5}%)</span>
                </span>
                <span className="font-mono font-black text-amber-700">Rp {formatRp(zakatReserve)}</span>
              </div>
              <p className="text-[10px] text-green-800 font-medium">
                Ini adalah informasi pencadangan dana dari surplus laba. Jika Anda ingin menyalurkan dana ini, silakan input manual di menu <b>Jurnal / Pengeluaran</b> agar mengurangi saldo kas aktual.
              </p>
            </div>
          </div>
        </div>

        {/* SECTION 2: BALANCE SHEET POSITION (NERACA) */}
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-xs space-y-4">
          <div className="border-b border-gray-100 dark:border-slate-800 pb-3.5 flex justify-between items-center">
            <h3 className="font-bold text-slate-800 dark:text-slate-200 text-sm flex items-center space-x-2">
              <ShieldCheck className="w-5 h-5 text-[#307c34]" />
              <span>Neraca Posisi Keuangan (Aktiva vs Pasiva)</span>
            </h3>
            <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${isBalanced
                ? 'bg-green-50 text-green-800 border-green-100'
                : 'bg-amber-50 text-amber-800 border-amber-100'
              }`}>
              {isBalanced ? 'Seimbang audit' : 'Ada Selisih'}
            </span>
          </div>

          <div className="space-y-4 text-xs text-gray-700 dark:text-slate-300">

            {/* AKTIVA */}
            <div className="bg-[#fafafa] p-4 rounded-xl border border-gray-200 dark:border-slate-700/60 space-y-3">
              <p className="font-black text-slate-800 dark:text-slate-200 tracking-wider text-[11px] border-b pb-1 flex justify-between items-center">
                <span>AKTIVA (ASET)</span>
                <span className="text-[10px] text-green-700">Sesuai PSAK 101</span>
              </p>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-600 dark:text-slate-400 font-semibold ml-4">↳ 1102 - Kas (Terintegrasi)</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">Rp {formatRp(balanceKasKecil)}</span>
                </div>

                <div className="flex justify-between">
                  <span className="text-gray-600 dark:text-slate-400 font-semibold ml-4">↳ 1103 - Bank Syariah Indonesia (BSI)</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">Rp {formatRp(balanceBank)}</span>
                </div>

                <div className="flex justify-between">
                  <span className="text-gray-600 dark:text-slate-400 font-semibold ml-4">↳ 1020 - QRIS Syariah Dana</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">Rp {formatRp(balanceQris)}</span>
                </div>

                <div className="flex justify-between">
                  <span className="text-gray-600 dark:text-slate-400 font-semibold ml-4">↳ 1117 - Saldo Dana Dokuku</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">Rp {formatRp(balanceDigital)}</span>
                </div>
                
                <div className="flex justify-between pt-2 border-t border-gray-200 dark:border-slate-700/50">
                  <span className="text-slate-800 dark:text-slate-200 font-bold">Total Kas & Setara Kas</span>
                  <span className="font-mono font-black text-slate-900 dark:text-white">Rp {formatRp(cashOnHand)}</span>
                </div>

                <div className="flex flex-col border-b border-gray-100 dark:border-slate-800 pb-2">
                  <div className="flex justify-between">
                    <span className="text-gray-600 dark:text-slate-400 font-semibold">1110 - Persediaan Unit Toko</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">Rp {formatRp(valueOfInventory)}</span>
                  </div>
                  {(kasKecilInventory > 0 || kasKecilInventory < 0) && (
                    <div className="flex flex-col mt-1.5 space-y-1">
                      <div className="flex justify-between text-[10px] text-gray-500">
                        <span className="ml-4 font-bold">↳ Tambahan dari Pembelian Langsung</span>
                        <span className="font-mono font-bold">Rp {formatRp(kasKecilInventory)}</span>
                      </div>
                      <div className="max-h-96 overflow-y-auto space-y-1 mt-1 pr-1">
                        {kasKecilInventoryEntries.map(entry => {
                          const dateStr = getDateFromTimestamp(entry.date);
                          const desc = entry.description.replace('[Auto] Beban OPERASIONAL: Kas Kecil: ', '');
                          return (
                            <div key={entry.id} className="flex justify-between text-[9px] text-gray-400 ml-6 border-l border-gray-200 dark:border-slate-700 pl-2">
                              <span>{dateStr} • {desc}</span>
                              <span className="font-mono">Rp {formatRp((Number(entry.debit) || 0) - (Number(entry.credit) || 0))}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-2 rounded-lg border border-gray-150 shadow-2xs">
                  <span className="text-gray-650 font-bold">Modal Awal Toko (Seed):</span>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-400 font-mono text-[10px]">Rp</span>
                    <input
                      type="number"
                      value={initialStoreCapital}
                      disabled={isReadOnlyRole}
                      onChange={(e) => setInitialStoreCapital(Number(e.target.value))}
                      className="w-28 text-right bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700 rounded px-1.5 py-1 font-mono text-xs font-bold focus:outline-none focus:ring-1 focus:ring-green-550"
                    />
                  </div>
                </div>

                <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-2 rounded-lg border border-gray-150 shadow-2xs">
                  <div className="flex flex-col">
                    <span className="text-gray-650 font-bold">Piutang Kasbon Pelanggan:</span>
                    <span className="text-[9px] text-green-600 font-bold tracking-wider">OTOMATIS TERSINKRON</span>
                  </div>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-400 font-mono text-[10px]">Rp</span>
                    <input
                      type="text"
                      value={formatRp(roundedActiveReceivables)}
                      disabled={true}
                      className="w-28 text-right bg-slate-100 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 rounded px-1.5 py-1 font-mono text-xs font-bold text-slate-500 cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-2 rounded-lg border border-gray-150 shadow-2xs">
                  <div className="flex flex-col">
                    <span className="text-gray-650 font-bold">Piutang Kasbon Karyawan:</span>
                    <span className="text-[9px] text-green-600 font-bold tracking-wider">OTOMATIS TERSINKRON</span>
                  </div>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-400 font-mono text-[10px]">Rp</span>
                    <input
                      type="text"
                      value={formatRp(roundedEmployeeReceivables)}
                      disabled={true}
                      className="w-28 text-right bg-slate-100 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 rounded px-1.5 py-1 font-mono text-xs font-bold text-slate-500 cursor-not-allowed"
                    />
                  </div>
                </div>


                <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-2 rounded-lg border border-gray-150 shadow-2xs">
                  <div className="flex flex-col">
                    <span className="text-gray-650 font-bold">Piutang Lainnya (Manual):</span>
                  </div>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-400 font-mono text-[10px]">Rp</span>
                    <input
                      type="number"
                      value={receivablesVal}
                      disabled={isReadOnlyRole}
                      onChange={(e) => setReceivablesVal(Number(e.target.value))}
                      className="w-28 text-right bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700 rounded px-1.5 py-1 font-mono text-xs font-bold focus:outline-none focus:ring-1 focus:ring-green-550"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-between font-bold text-green-800 bg-green-50/50 px-3 py-2 rounded-lg border border-green-100/60 mt-3">
                <span>TOTAL AKTIVA</span>
                <span className="font-mono text-xs font-extrabold">Rp {formatRp(totalAssets)}</span>
              </div>
            </div>

            {/* PASIVA */}
            <div className="bg-[#fafafa] p-4 rounded-xl border border-gray-200 dark:border-slate-700/60 space-y-3">
              <p className="font-black text-slate-800 dark:text-slate-200 tracking-wider text-[11px] border-b pb-1 flex justify-between items-center">
                <span>PASIVA (LIABILITAS & DANA SYIRKAH)</span>
                <span className="text-[10px] text-blue-700">Sesuai PSAK 105</span>
              </p>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-2 rounded-lg border border-gray-150 shadow-2xs">
                  <span className="text-gray-600 dark:text-slate-400 font-bold">Utang (Qardh/Kewajiban):</span>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-400 font-mono text-[10px]">Rp</span>
                    <input
                      type="number"
                      value={accountsPayables}
                      disabled={isReadOnlyRole}
                      onChange={(e) => setAccountsPayables(Number(e.target.value))}
                      className="w-28 text-right bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700 rounded px-1.5 py-1 font-mono text-xs font-bold focus:outline-none focus:ring-1 focus:ring-green-550"
                    />
                  </div>
                </div>

                <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-2 rounded-lg border border-gray-150 shadow-2xs">
                  <span className="text-gray-600 dark:text-slate-400 font-bold flex items-center space-x-1">
                    <span>Dana Syirkah Temporer (Modal):</span>
                    {isAutoBalanced && <span className="bg-green-100 text-green-800 text-[8px] font-black uppercase px-1 rounded">Locked</span>}
                  </span>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-2 flex items-center text-gray-400 font-mono text-[10px]">Rp</span>
                    {isReadOnlyRole || isAutoBalanced ? (
                      <input
                        type="text"
                        value={formatRp(activeEquityValue)}
                        disabled={true}
                        className="w-28 text-right border rounded px-1.5 py-1 font-mono text-xs font-bold focus:outline-none bg-green-50/55 border-green-100 text-green-900 cursor-not-allowed font-black"
                      />
                    ) : (
                      <input
                        type="number"
                        value={activeEquityValue}
                        onChange={(e) => setEquityCapitalInput(Number(e.target.value))}
                        className="w-28 text-right border rounded px-1.5 py-1 font-mono text-xs font-bold focus:outline-none bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:bg-slate-800/50 border-gray-200 dark:border-slate-700"
                      />
                    )}
                  </div>
                </div>

                <div className="flex justify-between pt-1">
                  <span className="text-gray-500 dark:text-slate-400 font-medium">Laba Berjalan Ditahan (Sistem)</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {allTimeProfit < 0 ? '-' : ''}Rp {formatRp(Math.abs(allTimeProfit))}
                  </span>
                </div>
              </div>

              <div className="flex justify-between font-bold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-3 py-2 rounded-lg border border-slate-250 mt-3">
                <span>TOTAL PASIVA</span>
                <span className="font-mono text-xs font-extrabold">Rp {formatRp(totalLiabilitiesAndEquity)}</span>
              </div>
            </div>

            {/* Micro visual indicator metrics bar */}
            <div>
              <div className="flex justify-between items-center text-[10px] text-gray-400 font-medium uppercase tracking-wide mb-1.5">
                <span>Visual Posisi Keseimbangan Buku (Balance Ratio)</span>
                <span>{isBalanced ? '100% Balanced' : 'Deviasi Mismatch'}</span>
              </div>
              <div className="w-full h-2.5 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden flex shadow-inner border">
                <div
                  className="h-full bg-green-600 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(10, (totalAssets / (totalAssets + totalLiabilitiesAndEquity || 1)) * 100))}%` }}
                  title="Persentase Aset Aktiva"
                />
                <div
                  className="h-full bg-indigo-500 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(10, (totalLiabilitiesAndEquity / (totalAssets + totalLiabilitiesAndEquity || 1)) * 100))}%` }}
                  title="Persentase Kewajiban Pasiva"
                />
              </div>
              <div className="flex justify-between text-[9px] text-gray-400 mt-1">
                <span>Aktiva (Harta)</span>
                <span>Pasiva (Utang+Modal)</span>
              </div>
            </div>

          </div>
        </div>

      </div>

      {/* Rincian Piutang Kasbon Pelanggan */}
      {(() => {
        if (kasbonCustomers.length === 0) return null;

        const totalPages = Math.ceil(kasbonCustomers.length / itemsPerPage);
        const currentData = kasbonCustomers.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
        const totalKasbon = kasbonCustomers.reduce((sum, c) => sum + (c.historicalDebt > 0 ? c.historicalDebt : 0), 0);

        return (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden mt-6 mb-8">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex justify-between items-center">
<span className="text-xs font-bold text-slate-500 bg-white dark:bg-slate-700 px-2 py-1 rounded border border-slate-200 dark:border-slate-600">
                Total: {kasbonCustomers.length} Orang
              </span>
            </div>
            <div className="overflow-x-auto w-full hide-scrollbar" style={{ WebkitOverflowScrolling: 'touch' }}>
              <table className="w-full text-[10px] sm:text-xs min-w-[700px] text-left">
                <thead className="text-[9px] sm:text-[10px] uppercase bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-3">Akun Pelanggan / No HP</th>
                    <th className="px-3 py-3 text-center">Update Terakhir</th>
                    <th className="px-3 py-3 text-right">Sisa Kasbon (Rp)</th>
                    <th className="px-3 py-3 text-center">Status</th>
                    <th className="px-3 py-3 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {currentData.map(customer => {
                    const isLunas = customer.historicalDebt <= 0;
                    return (
                      <tr key={customer.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-3 py-3">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{customer.name}</div>
                          {customer.phone && <div className="text-[9px] text-slate-500">{customer.phone}</div>}
                        </td>
                        <td className="px-3 py-3 text-center text-[10px] sm:text-xs text-slate-500">
                          {customer.lastActivityDate ? new Date(customer.lastActivityDate).toLocaleDateString('id-ID') : '-'}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-amber-600">
                          Rp {formatRp(Math.max(0, customer.historicalDebt))}
                        </td>
                        <td className="px-3 py-3 text-center">
                          {isLunas ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[9px] font-medium bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" />
                              LUNAS
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[9px] font-medium bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                              BELUM LUNAS
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <button 
                            onClick={() => navigate('/customers', { state: { selectedCustomerId: customer.id } })}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-[9px] sm:text-[10px] font-medium bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition-colors dark:bg-blue-900/30 dark:text-blue-400 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800"
                          >
                            Update Kasbon
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-slate-50 dark:bg-slate-800/80 font-bold">
                    <td colSpan={2} className="px-3 py-3 text-right text-slate-700 dark:text-slate-300">TOTAL KASBON AKTIF:</td>
                    <td className="px-3 py-3 text-right font-mono text-amber-700">
                      Rp {formatRp(totalKasbon)}
                    </td>
                    <td colSpan={2}></td>
                  </tr>
                </tbody>
              </table>
            </div>
            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
                <button
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300"
                >
                  Sebelumnya
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                  Halaman {currentPage} dari {totalPages}
                </span>
                <button
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300"
                >
                  Selanjutnya
                </button>
              </div>
            )}
          </div>
        );
      })()}
      </div> {/* End of Interactive UI */}

      {/* Printable Area - A4 Report */}
      <div className="hidden print:block">
        <div className="printable-area printable-a4 space-y-6 bg-white dark:bg-slate-900 p-8 text-black" ref={reportRef}>
          <PrintHeader title="Laporan Neraca Laba Rugi" period={`${startDate} s/d ${endDate}`} />

        {/* Laba Rugi Print Section */}
        <div className="mb-8">
          <h2 className="font-bold text-sm bg-gray-100 dark:bg-slate-800 p-2 border border-gray-300 dark:border-slate-600">I. LAPORAN LABA RUGI</h2>
          <table className="w-full text-xs text-left border-collapse border border-gray-300 dark:border-slate-600">
            <tbody>
              <tr>
                <td className="p-2 border border-gray-300 dark:border-slate-600 font-semibold">Pendapatan Usaha (Omset)</td>
                <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(totalRevenue)}</td>
              </tr>
              <tr>
                <td className="p-2 border border-gray-300 dark:border-slate-600">Harga Pokok Penjualan (HPP)</td>
                <td className="p-2 border border-gray-300 dark:border-slate-600 text-right text-red-600">(Rp {formatRp(totalHPP)})</td>
              </tr>
              <tr className="bg-gray-50 dark:bg-slate-800 font-bold">
                <td className="p-2 border border-gray-300 dark:border-slate-600">Laba Kotor Perdagangan</td>
                <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(grossProfit)}</td>
              </tr>
              {groupedExpenses.length > 0 ? (
                <>
                  <tr>
                    <td colSpan={2} className="p-2 border border-gray-300 dark:border-slate-600 font-bold bg-gray-50 dark:bg-slate-800/50">Beban Operasional (Berdasarkan CoA):</td>
                  </tr>
                  {groupedExpenses.map((group, idx) => (
                    <tr key={idx}>
                      <td className="p-2 border border-gray-300 dark:border-slate-600 pl-6 text-gray-800 dark:text-gray-200 font-bold">• {group.name}</td>
                      <td className="p-2 border border-gray-300 dark:border-slate-600 text-right text-red-600 font-bold">(Rp {formatRp(group.total)})</td>
                    </tr>
                  ))}
                  <tr className="bg-gray-100 dark:bg-slate-800">
                    <td className="p-2 border border-gray-300 dark:border-slate-600 font-bold text-right text-xs uppercase">Grand Total Beban Operasional</td>
                    <td className="p-2 border border-gray-300 dark:border-slate-600 text-right text-red-600 font-black">(Rp {formatRp(totalExpenses)})</td>
                  </tr>
                </>
              ) : (
                <tr>
                  <td className="p-2 border border-gray-300 dark:border-slate-600">Beban Operasional</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right text-red-600">(Rp {formatRp(totalExpenses)})</td>
                </tr>
              )}
              <tr className="bg-gray-50 dark:bg-slate-800 font-bold">
                <td className="p-2 border border-gray-300 dark:border-slate-600 uppercase">Laba Bersih Operasional</td>
                <td className="p-2 border border-gray-300 dark:border-slate-600 text-right text-green-800">Rp {formatRp(netProfit)}</td>
              </tr>
              <tr>
                <td className="p-2 border border-gray-300 dark:border-slate-600 italic">Cadangan {settings.charityTitle || 'Amal/Zakat'} ({settings.charityZakatPercentage || 2.5}% dari Laba Bersih)</td>
                <td className="p-2 border border-gray-300 dark:border-slate-600 text-right italic text-amber-700">Rp {formatRp(zakatReserve)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Neraca Print Section */}
        <div>
          <h2 className="font-bold text-sm bg-gray-100 dark:bg-slate-800 p-2 border border-gray-300 dark:border-slate-600 flex justify-between">
            <span>II. NERACA KEUANGAN</span>
            <span className={isBalanced ? "text-green-700" : "text-amber-700"}>
              {isBalanced ? "STATUS: SEIMBANG" : "STATUS: SELISIH"}
            </span>
          </h2>
          <div className="grid grid-cols-2 gap-4">
            {/* Aktiva */}
            <table className="w-full text-xs text-left border-collapse border border-gray-300 dark:border-slate-600">
              <thead className="bg-gray-50 dark:bg-slate-800">
                <tr><th colSpan={2} className="p-2 border border-gray-300 dark:border-slate-600 text-center">AKTIVA (ASET)</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td className="p-2 border border-gray-300 dark:border-slate-600">Kas & Setara Kas</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(cashOnHand)}</td>
                </tr>
                <tr>
                  <td className="p-2 border border-gray-300 dark:border-slate-600">1110 - Persediaan Unit Toko</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(valueOfInventory)}</td>
                </tr>
                <tr>
                  <td className="p-2 border border-gray-300 dark:border-slate-600">Piutang Kasbon Pelanggan (Otomatis)</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(roundedActiveReceivables)}</td>
                </tr>
                <tr>
                  <td className="p-2 border border-gray-300 dark:border-slate-600">Piutang Kasbon Karyawan (Otomatis)</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(roundedEmployeeReceivables)}</td>
                </tr>
                <tr>
                  <td className="p-2 border border-gray-300 dark:border-slate-600">Piutang Dagang Lainnya (Manual)</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(roundedManualReceivables)}</td>
                </tr>
                <tr className="font-bold bg-gray-50 dark:bg-slate-800">
                  <td className="p-2 border border-gray-300 dark:border-slate-600">TOTAL AKTIVA</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(totalAssets)}</td>
                </tr>
              </tbody>
            </table>

            {/* Pasiva */}
            <table className="w-full text-xs text-left border-collapse border border-gray-300 dark:border-slate-600">
              <thead className="bg-gray-50 dark:bg-slate-800">
                <tr><th colSpan={2} className="p-2 border border-gray-300 dark:border-slate-600 text-center">PASIVA (KEWAJIBAN & MODAL)</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td className="p-2 border border-gray-300 dark:border-slate-600">Utang (Qardh)</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(roundedAccountsPayables)}</td>
                </tr>
                <tr>
                  <td className="p-2 border border-gray-300 dark:border-slate-600">Dana Syirkah Temporer</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(activeEquityValue)}</td>
                </tr>
                <tr>
                  <td className="p-2 border border-gray-300 dark:border-slate-600">Ekuitas Laba Ditahan</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(allTimeProfit)}</td>
                </tr>
                <tr className="font-bold bg-gray-50 dark:bg-slate-800">
                  <td className="p-2 border border-gray-300 dark:border-slate-600">TOTAL PASIVA</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(totalLiabilitiesAndEquity)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Kasbon Details Print Section */}
        {kasbonCustomers.length > 0 && (
          <div className="mt-8" style={{ pageBreakBefore: 'always' }}>
            <h2 className="font-bold text-sm bg-gray-100 dark:bg-slate-800 p-2 border border-gray-300 dark:border-slate-600">
              III. DAFTAR PIUTANG KASBON PELANGGAN
            </h2>
            <table className="w-full text-xs text-left border-collapse border border-gray-300 dark:border-slate-600 mt-4">
              <thead className="bg-gray-50 dark:bg-slate-800">
                <tr>
                  <th className="p-2 border border-gray-300 dark:border-slate-600">No</th>
                  <th className="p-2 border border-gray-300 dark:border-slate-600">Nama Pelanggan</th>
                  <th className="p-2 border border-gray-300 dark:border-slate-600">No. HP</th>
                  <th className="p-2 border border-gray-300 dark:border-slate-600 text-right">Sisa Kasbon (Rp)</th>
                  <th className="p-2 border border-gray-300 dark:border-slate-600 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {kasbonCustomers.map((customer, idx) => (
                  <tr key={customer.id}>
                    <td className="p-2 border border-gray-300 dark:border-slate-600 w-10 text-center">{idx + 1}</td>
                    <td className="p-2 border border-gray-300 dark:border-slate-600 font-medium">{customer.name}</td>
                    <td className="p-2 border border-gray-300 dark:border-slate-600">{customer.phone || '-'}</td>
                    <td className="p-2 border border-gray-300 dark:border-slate-600 text-right">Rp {formatRp(Math.max(0, customer.historicalDebt))}</td>
                    <td className="p-2 border border-gray-300 dark:border-slate-600 text-center font-bold">
                      {customer.historicalDebt <= 0 ? 'LUNAS' : 'BELUM LUNAS'}
                    </td>
                  </tr>
                ))}
                <tr className="font-bold bg-gray-50 dark:bg-slate-800">
                  <td colSpan={3} className="p-2 border border-gray-300 dark:border-slate-600 text-right">TOTAL PIUTANG KASBON (AKTIF)</td>
                  <td className="p-2 border border-gray-300 dark:border-slate-600 text-right text-amber-700">Rp {formatRp(kasbonCustomers.reduce((sum, c) => sum + Math.max(0, c.historicalDebt), 0))}</td>
                  <td className="border border-gray-300 dark:border-slate-600"></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

          <PrintFooter />
        </div>
      </div>

    </div>
  );
}
