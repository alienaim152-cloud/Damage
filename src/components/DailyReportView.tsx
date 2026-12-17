import { useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  Edit3,
  FileSpreadsheet,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { DailySkuSummary, DamageLog, Workspace } from '../types';
import { deleteDamageLog, updateDamageLog } from '../services/warehouseService';
import { formatThaiDate, formatTimestampTime } from '../utils/date';
import { exportDailyReportCsv, exportDailyReportExcel } from '../utils/fileImportExport';

interface DailyReportViewProps {
  workspace: Workspace;
  reportDate: string;
  onChangeReportDate: (date: string) => void;
  logs: DamageLog[];
  loading: boolean;
}

export function DailyReportView({
  workspace,
  reportDate,
  onChangeReportDate,
  logs,
  loading,
}: DailyReportViewProps) {
  const [dispatchFilter, setDispatchFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'summary' | 'detail' | 'dispatch'>('summary');

  const [editingLog, setEditingLog] = useState<DamageLog | null>(null);
  const [editQty, setEditQty] = useState(0);
  const [editCases, setEditCases] = useState(0);
  const [editDispatch, setEditDispatch] = useState('');
  const [editExpiry, setEditExpiry] = useState('');
  const [editReason, setEditReason] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const availableHouses = useMemo(() => {
    const set = new Set<string>(workspace.dispatchHouses);
    for (const log of logs) {
      if (log.dispatchHouse) set.add(log.dispatchHouse);
    }
    return Array.from(set);
  }, [workspace.dispatchHouses, logs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (dispatchFilter !== 'ALL' && log.dispatchHouse !== dispatchFilter) return false;
      if (q) {
        const hit =
          log.barcode.toLowerCase().includes(q) ||
          log.productCode.toLowerCase().includes(q) ||
          log.productName.toLowerCase().includes(q) ||
          log.dispatchHouse.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [logs, dispatchFilter, searchQuery]);

  const summaryBySku = useMemo<DailySkuSummary[]>(() => {
    const map = new Map<string, DailySkuSummary>();
    for (const log of filteredLogs) {
      const key = `${log.productCode}__${log.barcode}`;
      const existing = map.get(key);
      if (existing) {
        existing.totalQuantity += log.quantity || 0;
        existing.totalCases += log.cases || 0;
        existing.entryCount += 1;
        if (log.dispatchHouse && !existing.dispatchHouses.includes(log.dispatchHouse)) {
          existing.dispatchHouses.push(log.dispatchHouse);
        }
      } else {
        map.set(key, {
          key,
          barcode: log.barcode,
          productCode: log.productCode,
          productName: log.productName,
          unit: log.unit || 'ชิ้น',
          totalQuantity: log.quantity || 0,
          totalCases: log.cases || 0,
          entryCount: 1,
          dispatchHouses: log.dispatchHouse ? [log.dispatchHouse] : [],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalQuantity - a.totalQuantity);
  }, [filteredLogs]);

  const summaryByDispatch = useMemo(() => {
    const map = new Map<
      string,
      { dispatchHouse: string; entries: number; totalQty: number; totalCases: number; skus: Set<string> }
    >();
    for (const log of filteredLogs) {
      const h = log.dispatchHouse || 'ไม่ระบุ';
      const cur = map.get(h) || {
        dispatchHouse: h,
        entries: 0,
        totalQty: 0,
        totalCases: 0,
        skus: new Set<string>(),
      };
      cur.entries += 1;
      cur.totalQty += log.quantity || 0;
      cur.totalCases += log.cases || 0;
      cur.skus.add(log.productCode);
      map.set(h, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalQty - a.totalQty);
  }, [filteredLogs]);

  const totals = useMemo(() => {
    let qty = 0;
    let cases = 0;
    for (const log of filteredLogs) {
      qty += log.quantity || 0;
      cases += log.cases || 0;
    }
    return {
      entries: filteredLogs.length,
      qty,
      cases,
      uniqueSkus: summaryBySku.length,
    };
  }, [filteredLogs, summaryBySku]);

  function openEditModal(log: DamageLog) {
    setEditingLog(log);
    setEditQty(log.quantity);
    setEditCases(log.cases);
    setEditDispatch(log.dispatchHouse);
    setEditExpiry(log.expiryDate || '');
    setEditReason(log.reason || '');
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingLog) return;
    setSavingEdit(true);
    try {
      await updateDamageLog(workspace.id, editingLog.id, {
        quantity: editQty,
        cases: editCases,
        dispatchHouse: editDispatch,
        expiryDate: editExpiry,
        reason: editReason,
        reportDate: editingLog.reportDate,
      });
      setEditingLog(null);
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Print-Only Formal Warehouse Report Header */}
      <div className="hidden print-only border-b-2 border-black pb-4 mb-4">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-bold">รายงานสรุปสินค้าชำรุดประจำวัน</h1>
            <p className="text-sm mt-1">คลังสินค้า: {workspace.name}</p>
          </div>
          <div className="text-right text-sm">
            <div>วันที่รายงาน: {formatThaiDate(reportDate)} ({reportDate})</div>
            <div>บ้านจ่าย: {dispatchFilter === 'ALL' ? 'ทั้งหมด' : dispatchFilter}</div>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-500" />
            <label htmlFor="daily-report-date" className="text-xs font-medium text-slate-600">
              วันที่:
            </label>
            <input
              id="daily-report-date"
              type="date"
              value={reportDate}
              onChange={(e) => onChangeReportDate(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-sm font-mono-tabular text-slate-900"
            />
          </div>

          <select
            value={dispatchFilter}
            onChange={(e) => setDispatchFilter(e.target.value)}
            aria-label="กรองตามบ้านจ่าย"
            className="min-h-[38px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900"
          >
            <option value="ALL">บ้านจ่ายทั้งหมด</option>
            {availableHouses.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหา SKU / ชื่อสินค้า..."
              className="min-h-[38px] pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-sm w-52"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            disabled={filteredLogs.length === 0}
            className="min-h-[38px] px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            พิมพ์รายงาน
          </button>
          <button
            type="button"
            onClick={() => exportDailyReportCsv(filteredLogs, reportDate)}
            disabled={filteredLogs.length === 0}
            className="min-h-[38px] px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            ส่งออก CSV
          </button>
          <button
            type="button"
            onClick={() =>
              exportDailyReportExcel(
                filteredLogs,
                summaryBySku,
                reportDate,
                workspace.name,
                dispatchFilter,
              )
            }
            disabled={filteredLogs.length === 0}
            className="min-h-[38px] px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            ส่งออก Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">รายการบันทึก ({formatThaiDate(reportDate)})</div>
          <div className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
            {totals.entries.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">รวมจำนวนชำรุด (หน่วยย่อย)</div>
          <div className="text-2xl font-bold font-mono-tabular text-red-700 mt-1">
            {totals.qty.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">รวมหีบ (ลัง)</div>
          <div className="text-2xl font-bold font-mono-tabular text-amber-700 mt-1">
            {totals.cases.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">จำนวนรหัสสินค้าที่พบ</div>
          <div className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
            {totals.uniqueSkus.toLocaleString()} SKU
          </div>
        </div>
      </div>

      {/* Segmented View Mode Tabs */}
      <div className="no-print flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setViewMode('summary')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            viewMode === 'summary' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          สรุปยอดรายสินค้า (SKU)
        </button>
        <button
          type="button"
          onClick={() => setViewMode('dispatch')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            viewMode === 'dispatch' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          สรุปแยกตามบ้านจ่าย
        </button>
        <button
          type="button"
          onClick={() => setViewMode('detail')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
            viewMode === 'detail' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          รายการสแกนทั้งหมด
        </button>
      </div>

      {/* Report Content Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            <div className="h-5 bg-slate-100 rounded w-1/3" />
            <div className="h-10 bg-slate-100 rounded" />
            <div className="h-10 bg-slate-100 rounded" />
            <div className="h-10 bg-slate-100 rounded" />
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            ไม่พบข้อมูลสินค้าชำรุดสำหรับวันที่ {formatThaiDate(reportDate)}
            {dispatchFilter !== 'ALL' ? ` ใน ${dispatchFilter}` : ''}
          </div>
        ) : viewMode === 'summary' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 w-12">#</th>
                  <th className="py-3 px-4 whitespace-nowrap">บาร์โค้ด</th>
                  <th className="py-3 px-4 whitespace-nowrap">รหัสสินค้า</th>
                  <th className="py-3 px-4">ชื่อสินค้า</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">รวมจำนวน</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">รวมหีบ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">จำนวนครั้ง</th>
                  <th className="py-3 px-4 whitespace-nowrap">บ้านจ่าย</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {summaryBySku.map((row, idx) => (
                  <tr key={row.key} className="hover:bg-slate-50/80 print-break-inside-avoid">
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {row.barcode}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {row.productCode}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{row.productName}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-bold text-slate-900 whitespace-nowrap">
                      {row.totalQuantity.toLocaleString()} {row.unit}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-bold text-slate-900 whitespace-nowrap">
                      {row.totalCases.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-600">
                      {row.entryCount}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {row.dispatchHouses.join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t-2 border-slate-200 font-bold text-sm text-slate-900">
                  <td colSpan={4} className="py-3 px-4 text-right">
                    รวมทั้งหมด
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular">
                    {totals.qty.toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular">
                    {totals.cases.toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular">
                    {totals.entries.toLocaleString()}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : viewMode === 'dispatch' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">บ้านจ่าย</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">จำนวนรายการ</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">จำนวน SKU</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">รวมจำนวน (หน่วยย่อย)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">รวมหีบ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {summaryByDispatch.map((d) => (
                  <tr key={d.dispatchHouse} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-semibold text-slate-900">{d.dispatchHouse}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-slate-700">{d.entries}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-slate-700">{d.skus.size}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-bold text-slate-900">
                      {d.totalQty.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-bold text-slate-900">
                      {d.totalCases.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">เวลา</th>
                  <th className="py-3 px-4 whitespace-nowrap">บ้านจ่าย</th>
                  <th className="py-3 px-4 whitespace-nowrap">รหัสสินค้า</th>
                  <th className="py-3 px-4">ชื่อสินค้า</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">จำนวน</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">หีบ</th>
                  <th className="py-3 px-4 whitespace-nowrap">วันหมดอายุ</th>
                  <th className="py-3 px-4">สาเหตุ</th>
                  <th className="py-3 px-4 whitespace-nowrap">ผู้บันทึก</th>
                  <th className="no-print py-3 px-4 text-right whitespace-nowrap">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 print-break-inside-avoid">
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                      {formatTimestampTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {log.dispatchHouse}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-700 whitespace-nowrap">
                      {log.productCode}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900 font-medium">{log.productName}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold whitespace-nowrap">
                      {log.quantity.toLocaleString()} {log.unit}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold whitespace-nowrap">
                      {log.cases.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {log.expiryDate || '-'}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{log.reason || '-'}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                      {log.recordedByName}
                    </td>
                    <td className="no-print py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(log)}
                          aria-label="แก้ไขรายการ"
                          className="p-1.5 text-slate-400 hover:text-slate-900 transition-colors"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteDamageLog(workspace.id, log.id)}
                          aria-label="ลบรายการ"
                          className="p-1.5 text-slate-400 hover:text-red-600 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {editingLog && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">แก้ไขรายการบันทึก</h3>
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
              <div className="text-xs font-mono-tabular text-slate-500">{editingLog.productCode}</div>
              <div className="text-sm font-semibold text-slate-900">{editingLog.productName}</div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">จำนวน</label>
                <input
                  type="number"
                  min={0}
                  value={editQty}
                  onChange={(e) => setEditQty(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">หีบ</label>
                <input
                  type="number"
                  min={0}
                  value={editCases}
                  onChange={(e) => setEditCases(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-tabular"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">บ้านจ่าย</label>
              <input
                type="text"
                value={editDispatch}
                onChange={(e) => setEditDispatch(e.target.value)}
                required
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">วันหมดอายุ</label>
              <input
                type="date"
                value={editExpiry}
                onChange={(e) => setEditExpiry(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono-tabular"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">สาเหตุ</label>
              <input
                type="text"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-700"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
              >
                {savingEdit ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
