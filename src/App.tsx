import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Database,
  FileText,
  QrCode,
  ScanLine,
  Smartphone,
} from 'lucide-react';
import type { AppTab, DamageLog, Product, Workspace } from './types';
import {
  fetchDailyDamageLogs,
  fetchProducts,
  fetchWorkspace,
  subscribeWorkspaceStream,
} from './services/warehouseService';
import { getBangkokDateString } from './utils/date';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ScanEntryView } from './components/ScanEntryView';
import { DailyReportView } from './components/DailyReportView';
import { CatalogImportView } from './components/CatalogImportView';
import { ScanLinkView } from './components/ScanLinkView';

function parseUrlParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    mode: params.get('mode'),
    ws: params.get('ws') || 'default',
  };
}

function WarehouseApp() {
  const [urlParams] = useState(parseUrlParams);
  const workspaceId = urlParams.ws;

  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [reportDate, setReportDate] = useState<string>(getBangkokDateString());
  const [dailyLogs, setDailyLogs] = useState<DamageLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [logsLoading, setLogsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [operatorName, setOperatorName] = useState<string>(() => {
    try {
      return localStorage.getItem('scandamage_operator_name') || 'ผู้ปฏิบัติงาน';
    } catch {
      return 'ผู้ปฏิบัติงาน';
    }
  });

  const [activeTab, setActiveTab] = useState<AppTab>('scan');
  const [mobileScanMode, setMobileScanMode] = useState<boolean>(urlParams.mode === 'scan');

  const effectiveDate = useMemo(
    () => (activeTab === 'report' ? reportDate : getBangkokDateString()),
    [activeTab, reportDate],
  );

  const loadWorkspace = useCallback(async () => {
    const ws = await fetchWorkspace(workspaceId);
    setWorkspace(ws);
  }, [workspaceId]);

  const loadProducts = useCallback(async () => {
    const list = await fetchProducts(workspaceId);
    setProducts(list);
  }, [workspaceId]);

  const loadLogs = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLogsLoading(true);
      try {
        const list = await fetchDailyDamageLogs(workspaceId, effectiveDate);
        setDailyLogs(list);
      } finally {
        if (showSpinner) setLogsLoading(false);
      }
    },
    [workspaceId, effectiveDate],
  );

  // Initial load of workspace + products
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    Promise.all([loadWorkspace(), loadProducts()])
      .then(() => {
        if (!cancelled) setLoading(false);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoading(false);
          setLoadError(err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [loadWorkspace, loadProducts]);

  // Load logs when effectiveDate changes
  useEffect(() => {
    void loadLogs(true);
  }, [loadLogs]);

  // Real-time SSE stream across PC & Mobile
  useEffect(() => {
    const unsubscribe = subscribeWorkspaceStream(workspaceId, {
      onWorkspaceUpdated: () => {
        void loadWorkspace();
      },
      onProductsUpdated: () => {
        void loadProducts();
      },
      onLogsUpdated: () => {
        void loadLogs(false);
      },
    });
    return unsubscribe;
  }, [workspaceId, loadWorkspace, loadProducts, loadLogs]);

  function handleOperatorChange(val: string) {
    setOperatorName(val);
    try {
      localStorage.setItem('scandamage_operator_name', val);
    } catch {
      // ignore storage quota
    }
  }

  function exitMobileScanMode() {
    setMobileScanMode(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('mode');
    window.history.replaceState({}, '', url.toString());
  }

  function enterMobileScanMode() {
    setMobileScanMode(true);
    setActiveTab('scan');
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-600">กำลังเชื่อมต่อระบบฐานข้อมูลออนไลน์...</div>
      </div>
    );
  }

  if (loadError || !workspace) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-sm w-full text-center space-y-3">
          <div className="text-sm font-semibold text-red-700">
            {loadError || 'ไม่พบข้อมูลคลังสินค้า'}
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg"
          >
            ลองใหม่อีกครั้ง
          </button>
        </div>
      </div>
    );
  }

  // Dedicated Ergonomic Mobile Scan Mode (?mode=scan)
  if (mobileScanMode) {
    return (
      <div className="min-h-screen bg-slate-50 pb-8">
        <header className="sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={exitMobileScanMode}
            className="min-h-[40px] px-2.5 -ml-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            หน้าหลัก
          </button>

          <div className="text-sm font-semibold text-slate-900 truncate text-center">
            {workspace.name}
          </div>

          <button
            type="button"
            onClick={() => {
              exitMobileScanMode();
              setActiveTab('report');
            }}
            className="min-h-[40px] px-2.5 text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0"
          >
            รายงาน
          </button>
        </header>

        <main className="max-w-2xl mx-auto p-4 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3">
            <label htmlFor="mobile-operator" className="text-xs font-medium text-slate-600 shrink-0">
              ผู้สแกน:
            </label>
            <input
              id="mobile-operator"
              type="text"
              value={operatorName}
              onChange={(e) => handleOperatorChange(e.target.value)}
              placeholder="ระบุชื่อผู้บันทึก"
              className="flex-1 text-right text-sm font-medium text-slate-900 bg-transparent focus:outline-none"
            />
          </div>

          <ScanEntryView
            workspace={workspace}
            operatorName={operatorName}
            products={products}
            todayLogs={dailyLogs}
            isMobileMode
            onDataChanged={() => void loadLogs(false)}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Clean 3-Zone Top Bar Contract */}
      <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('scan');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            ScanDamage
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('scan')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'scan'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              สแกนบันทึก
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('report')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'report'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              รายงานรายวัน
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'catalog'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              ฐานข้อมูลสินค้า
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('link')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'link'
                  ? 'border-slate-900 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              ลิ้งก์สแกนมือถือ
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={enterMobileScanMode}
              className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Smartphone className="w-3.5 h-3.5" />
              โหมดสแกนมือถือ
            </button>
          </div>
        </div>
      </header>

      {/* Secondary Context Bar */}
      <div className="no-print bg-white border-b border-slate-200/80">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-slate-900 truncate">{workspace.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">สินค้าในระบบ {products.length.toLocaleString()} รายการ</span>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="desktop-operator" className="text-slate-500">
              ผู้บันทึก:
            </label>
            <input
              id="desktop-operator"
              type="text"
              value={operatorName}
              onChange={(e) => handleOperatorChange(e.target.value)}
              className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs font-medium text-slate-900 w-36 focus:outline-none focus:ring-1 focus:ring-teal-600"
            />
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-8">
        {activeTab === 'scan' && (
          <ScanEntryView
            workspace={workspace}
            operatorName={operatorName}
            products={products}
            todayLogs={dailyLogs}
            onGoToCatalog={() => setActiveTab('catalog')}
            onDataChanged={() => void loadLogs(false)}
          />
        )}

        {activeTab === 'report' && (
          <DailyReportView
            workspace={workspace}
            reportDate={reportDate}
            onChangeReportDate={setReportDate}
            logs={dailyLogs}
            loading={logsLoading}
          />
        )}

        {activeTab === 'catalog' && (
          <CatalogImportView
            workspace={workspace}
            products={products}
            onDataChanged={() => void loadProducts()}
          />
        )}

        {activeTab === 'link' && (
          <ScanLinkView
            workspace={workspace}
            onEnterMobileScanMode={enterMobileScanMode}
            onDataChanged={() => void loadWorkspace()}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Navigation (visible < md) */}
      <nav className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 h-16">
        <button
          type="button"
          onClick={() => setActiveTab('scan')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
            activeTab === 'scan' ? 'text-teal-700 font-semibold' : 'text-slate-500'
          }`}
        >
          <ScanLine className="w-5 h-5" />
          <span>สแกน</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('report')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
            activeTab === 'report' ? 'text-teal-700 font-semibold' : 'text-slate-500'
          }`}
        >
          <FileText className="w-5 h-5" />
          <span>รายงาน</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('catalog')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
            activeTab === 'catalog' ? 'text-teal-700 font-semibold' : 'text-slate-500'
          }`}
        >
          <Database className="w-5 h-5" />
          <span>ฐานข้อมูล</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('link')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
            activeTab === 'link' ? 'text-teal-700 font-semibold' : 'text-slate-500'
          }`}
        >
          <QrCode className="w-5 h-5" />
          <span>ลิ้งก์มือถือ</span>
        </button>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WarehouseApp />
    </ErrorBoundary>
  );
}
