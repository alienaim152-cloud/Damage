import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { BLUEPRINT_LIMITS, type Product, type ProductDraft, type Workspace } from '../types';
import {
  clearAllProducts,
  deleteProduct,
  deleteProductsBatch,
  upsertProductsBatch,
} from '../services/warehouseService';
import {
  downloadSampleTemplate,
  parseProductFile,
  SAMPLE_PRODUCTS,
} from '../utils/fileImportExport';

interface CatalogImportViewProps {
  workspace: Workspace;
  products: Product[];
  onDataChanged?: () => void;
}

export function CatalogImportView({ workspace, products, onDataChanged }: CatalogImportViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [previewItems, setPreviewItems] = useState<ProductDraft[] | null>(null);
  const [previewInfo, setPreviewInfo] = useState<{ total: number; skipped: number; fileName: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Single manual add form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newBarcode, setNewBarcode] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('ชิ้น');
  const [newCategory, setNewCategory] = useState('');

  // Selection & deletion states
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState<{ done: number; total: number } | null>(null);
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(100);

  const existingIds = useMemo(() => new Set(products.map((p) => p.id)), [products]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.barcode.toLowerCase().includes(q) ||
        p.productCode.toLowerCase().includes(q) ||
        p.productName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    );
  }, [products, searchTerm]);

  const totalPages = useMemo(() => {
    if (pageSize <= 0) return 1;
    return Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  }, [filteredProducts.length, pageSize]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const visibleProducts = useMemo(() => {
    if (pageSize <= 0) return filteredProducts;
    const start = (page - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, page, pageSize]);

  // Clean up selectedIds if products were deleted
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const id of prev) {
        if (existingIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [existingIds]);

  const allVisibleSelected =
    visibleProducts.length > 0 && visibleProducts.every((item) => selectedIds.has(item.id));

  function toggleSelectAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const item of visibleProducts) next.delete(item.id);
      } else {
        for (const item of visibleProducts) next.add(item.id);
      }
      return next;
    });
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedIds(new Set(filteredProducts.map((p) => p.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setFeedback(null);
    try {
      const parsed = await parseProductFile(file);
      if (parsed.products.length === 0) {
        setFeedback({
          type: 'error',
          text: 'ไม่พบแถวข้อมูลสินค้าในไฟล์ กรุณาตรวจสอบว่ามีคอลัมน์บาร์โค้ด รหัสสินค้า หรือชื่อสินค้า',
        });
        return;
      }
      setPreviewItems(parsed.products);
      setPreviewInfo({
        total: parsed.totalRows,
        skipped: parsed.skippedRows,
        fileName: file.name,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ได้ กรุณาใช้ไฟล์ .xlsx, .xls หรือ .csv',
      });
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function handleConfirmImport() {
    if (!previewItems || previewItems.length === 0) return;
    setImporting(true);
    setImportProgress({ done: 0, total: previewItems.length });
    setFeedback(null);
    try {
      const res = await upsertProductsBatch(
        workspace.id,
        previewItems,
        (done, total) => setImportProgress({ done, total }),
      );
      setFeedback({
        type: 'success',
        text: `นำเข้าฐานข้อมูลสินค้าครบถ้วน: เพิ่มใหม่ ${res.created.toLocaleString()} รายการ, อัปเดต ${res.updated.toLocaleString()} รายการ (รวม ${(res.created + res.updated).toLocaleString()} รายการ)`,
      });
      setPreviewItems(null);
      setPreviewInfo(null);
      setPage(1);
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'นำเข้าข้อมูลไม่สำเร็จ',
      });
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }

  async function handleLoadSample() {
    setImporting(true);
    setFeedback(null);
    try {
      const res = await upsertProductsBatch(workspace.id, SAMPLE_PRODUCTS);
      setFeedback({
        type: 'success',
        text: `เพิ่มสินค้าตัวอย่างเรียบร้อย (ใหม่ ${res.created} / อัปเดต ${res.updated} รายการ)`,
      });
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ไม่สามารถเพิ่มสินค้าตัวอย่างได้',
      });
    } finally {
      setImporting(false);
    }
  }

  async function handleAddSingle(e: React.FormEvent) {
    e.preventDefault();
    if (!newBarcode.trim() || !newCode.trim() || !newName.trim()) {
      setFeedback({ type: 'error', text: 'กรุณากรอกบาร์โค้ด รหัสสินค้า และชื่อสินค้าให้ครบถ้วน' });
      return;
    }
    setImporting(true);
    setFeedback(null);
    try {
      await upsertProductsBatch(workspace.id, [
        {
          barcode: newBarcode.trim(),
          productCode: newCode.trim(),
          productName: newName.trim(),
          unit: newUnit.trim() || 'ชิ้น',
          category: newCategory.trim(),
        },
      ]);
      setFeedback({ type: 'success', text: `บันทึกสินค้า "${newName.trim()}" ลงฐานข้อมูลเรียบร้อย` });
      setNewBarcode('');
      setNewCode('');
      setNewName('');
      setNewUnit('ชิ้น');
      setNewCategory('');
      setShowAddForm(false);
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'บันทึกสินค้าไม่สำเร็จ',
      });
    } finally {
      setImporting(false);
    }
  }

  async function handleDeleteOne(item: Product) {
    setDeletingId(item.id);
    setFeedback(null);
    try {
      await deleteProduct(workspace.id, item.id);
      setFeedback({
        type: 'success',
        text: `ลบสินค้า "${item.productName}" (${item.productCode}) ออกจากฐานข้อมูลแล้ว`,
      });
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ไม่สามารถลบสินค้าได้',
      });
    } finally {
      setDeletingId(null);
    }
  }

  async function handleDeleteSelected() {
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    const ids = Array.from(selectedIds);
    setDeleteProgress({ done: 0, total: ids.length });
    setFeedback(null);
    try {
      await deleteProductsBatch(workspace.id, ids, (done, total) =>
        setDeleteProgress({ done, total }),
      );
      setSelectedIds(new Set());
      setFeedback({
        type: 'success',
        text: `ลบสินค้าที่เลือกจำนวน ${ids.length.toLocaleString()} รายการเรียบร้อยแล้ว`,
      });
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ลบรายการที่เลือกไม่สำเร็จ',
      });
    } finally {
      setBulkDeleting(false);
      setDeleteProgress(null);
    }
  }

  async function handleConfirmDeleteAll() {
    if (products.length === 0) return;
    setBulkDeleting(true);
    const totalCount = products.length;
    setDeleteProgress({ done: 0, total: totalCount });
    setFeedback(null);
    try {
      await clearAllProducts(
        workspace.id,
        (done, total) => setDeleteProgress({ done, total }),
        totalCount,
      );
      setShowDeleteAllModal(false);
      setSelectedIds(new Set());
      setPage(1);
      setFeedback({
        type: 'success',
        text: `ลบรายการสินค้าทั้งหมด ${totalCount.toLocaleString()} รายการออกจากฐานข้อมูลเรียบร้อยแล้ว`,
      });
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ล้างข้อมูลไม่สำเร็จ',
      });
    } finally {
      setBulkDeleting(false);
      setDeleteProgress(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Import Dropzone & Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              นำเข้าฐานข้อมูลสินค้าจากไฟล์ (Excel / CSV)
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              รองรับไฟล์ .xlsx, .xls และ .csv (ทั้ง UTF-8 และ ANSI ภาษาไทย) ดึงข้อมูลครบทุกแถวที่พบในไฟล์
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadSampleTemplate}
              className="min-h-[40px] px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx)
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={importing}
              className="min-h-[40px] px-3.5 py-2 bg-slate-100 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 hover:bg-slate-200 transition-colors whitespace-nowrap"
            >
              โหลดสินค้าตัวอย่าง 5 รายการ
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="min-h-[40px] px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              เพิ่มสินค้าเดี่ยว
            </button>
          </div>
        </div>

        {/* File upload box */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFileSelected(e.dataTransfer.files?.[0]);
          }}
          className="border-2 border-dashed border-slate-300 rounded-xl p-6 text-center bg-slate-50/70 hover:bg-slate-50 transition-colors"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => handleFileSelected(e.target.files?.[0])}
            className="hidden"
            id="catalog-file-upload"
          />
          <FileSpreadsheet className="w-9 h-9 text-teal-700 mx-auto mb-2.5" />
          <p className="text-sm font-semibold text-slate-800">
            ลากไฟล์ Excel (.xlsx / .xls) หรือ CSV มาวางที่นี่
          </p>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            รองรับหัวตาราง บาร์โค้ด, รหัสสินค้า (SKU), ชื่อสินค้า, หน่วยนับ, หมวดหมู่ และดึงนำเข้าครบทุกรายการ
          </p>
          <label
            htmlFor="catalog-file-upload"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            เลือกไฟล์จากเครื่อง
          </label>
        </div>

        {/* Preview before committing to Firestore */}
        {previewItems && previewInfo && (
          <div className="border border-teal-200 bg-teal-50/60 rounded-xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  ตรวจสอบข้อมูลก่อนนำเข้า: {previewInfo.fileName}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  พบทั้งหมด {previewInfo.total.toLocaleString()} แถว · พร้อมนำเข้าครบ{' '}
                  <span className="font-semibold text-teal-800">
                    {previewItems.length.toLocaleString()} รายการ
                  </span>
                  {previewInfo.skipped > 0 && ` · ข้ามแถวที่ว่างเปล่า ${previewInfo.skipped} แถว`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewItems(null);
                    setPreviewInfo(null);
                  }}
                  disabled={importing}
                  className="px-3.5 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={importing}
                  className="px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
                >
                  {importing && importProgress
                    ? `กำลังบันทึก ${importProgress.done.toLocaleString()} / ${importProgress.total.toLocaleString()} รายการ...`
                    : `ยืนยันนำเข้าครบทั้งหมด ${previewItems.length.toLocaleString()} รายการ`}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg max-h-64">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3 w-10">#</th>
                    <th className="py-2 px-3">บาร์โค้ด</th>
                    <th className="py-2 px-3">รหัสสินค้า</th>
                    <th className="py-2 px-3">ชื่อสินค้า</th>
                    <th className="py-2 px-3">หน่วย</th>
                    <th className="py-2 px-3">หมวดหมู่</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewItems.slice(0, 20).map((item, idx) => (
                    <tr key={`${item.barcode}_${item.productCode}_${idx}`}>
                      <td className="py-1.5 px-3 font-mono-tabular text-slate-400">{idx + 1}</td>
                      <td className="py-1.5 px-3 font-mono-tabular">{item.barcode}</td>
                      <td className="py-1.5 px-3 font-mono-tabular">{item.productCode}</td>
                      <td className="py-1.5 px-3 text-slate-900">{item.productName}</td>
                      <td className="py-1.5 px-3">{item.unit}</td>
                      <td className="py-1.5 px-3 text-slate-500">{item.category || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {previewItems.length > 20 && (
              <p className="text-xs text-slate-500">
                แสดงตัวอย่าง 20 รายการแรก (เมื่อกดยืนยัน ระบบจะบันทึกครบทั้งหมด {previewItems.length.toLocaleString()} รายการ)
              </p>
            )}
          </div>
        )}

        {/* Manual single add form */}
        {showAddForm && (
          <form onSubmit={handleAddSingle} className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
            <div className="text-sm font-semibold text-slate-900">เพิ่มสินค้าเดี่ยวเข้าฐานข้อมูล</div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-3">
                <label className="block text-xs text-slate-600 mb-1">บาร์โค้ด *</label>
                <input
                  type="text"
                  value={newBarcode}
                  onChange={(e) => setNewBarcode(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.BARCODE_MAX}
                  placeholder="8850123456789"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-600 mb-1">รหัสสินค้า *</label>
                <input
                  type="text"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.PRODUCT_CODE_MAX}
                  placeholder="FG-1001"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs text-slate-600 mb-1">ชื่อสินค้า *</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.PRODUCT_NAME_MAX}
                  placeholder="ระบุชื่อสินค้า..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="block text-xs text-slate-600 mb-1">หน่วย</label>
                <input
                  type="text"
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.UNIT_MAX}
                  className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="sm:col-span-2 flex items-end gap-2">
                <button
                  type="submit"
                  disabled={importing}
                  className="w-full py-2 px-3 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800"
                >
                  บันทึก
                </button>
              </div>
            </div>
          </form>
        )}

        {feedback && (
          <div
            role="status"
            className={`p-3 rounded-lg border text-sm flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-teal-50 border-teal-200 text-teal-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* Product Catalog Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900">รายการสินค้าในฐานข้อมูล</h3>
            <span className="text-slate-400">·</span>
            <span className="text-sm font-mono-tabular text-slate-600">
              {products.length.toLocaleString()} รายการ
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                placeholder="ค้นหาบาร์โค้ด / รหัส / ชื่อสินค้า..."
                className="min-h-[38px] pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-sm w-60 max-w-full focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                disabled={bulkDeleting}
                className="min-h-[38px] px-3.5 py-1.5 bg-red-600 text-white rounded-lg text-xs font-semibold hover:bg-red-700 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {bulkDeleting && deleteProgress
                  ? `กำลังลบ ${deleteProgress.done.toLocaleString()} / ${deleteProgress.total.toLocaleString()}...`
                  : `ลบที่เลือก (${selectedIds.size.toLocaleString()})`}
              </button>
            )}

            {products.length > 0 && (
              <button
                type="button"
                onClick={() => setShowDeleteAllModal(true)}
                disabled={importing || bulkDeleting}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold border border-red-200 bg-white text-red-600 hover:bg-red-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                ลบทั้งหมด ({products.length.toLocaleString()})
              </button>
            )}
          </div>
        </div>

        {allVisibleSelected && filteredProducts.length > visibleProducts.length && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
            {selectedIds.size < filteredProducts.length ? (
              <>
                <span>
                  เลือกแล้ว {visibleProducts.length.toLocaleString()} รายการในหน้านี้
                </span>
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="font-semibold text-teal-700 hover:text-teal-800 underline"
                >
                  เลือกทั้งหมดทุกหน้า ({filteredProducts.length.toLocaleString()} รายการ)
                </button>
              </>
            ) : (
              <>
                <span className="font-semibold text-slate-900">
                  เลือกครบทั้ง {filteredProducts.length.toLocaleString()} รายการแล้ว
                </span>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="font-semibold text-slate-600 hover:text-slate-900 underline"
                >
                  ยกเลิกการเลือกทั้งหมด
                </button>
              </>
            )}
          </div>
        )}

        {filteredProducts.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {products.length === 0
              ? 'ยังไม่มีข้อมูลสินค้า กด "โหลดสินค้าตัวอย่าง 5 รายการ" หรือนำเข้าไฟล์ Excel/CSV ด้านบน'
              : 'ไม่พบสินค้าที่ตรงกับคำค้นหา'}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3 w-10">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        aria-label="เลือกทั้งหมดในหน้านี้"
                        className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3 w-12">#</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">บาร์โค้ด</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">รหัสสินค้า</th>
                    <th className="py-2.5 px-4">ชื่อสินค้า</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">หน่วยนับ</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">หมวดหมู่</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">ลบรายการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {visibleProducts.map((item, idx) => {
                    const rowNumber = (pageSize > 0 ? (page - 1) * pageSize : 0) + idx + 1;
                    const isDeleting = deletingId === item.id;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(item.id)}
                            onChange={() => toggleSelectOne(item.id)}
                            aria-label={`เลือก ${item.productName}`}
                            className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular text-xs text-slate-400">
                          {rowNumber}
                        </td>
                        <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-700 whitespace-nowrap">
                          {item.barcode}
                        </td>
                        <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {item.productCode}
                        </td>
                        <td className="py-2.5 px-4 text-slate-900 font-medium">{item.productName}</td>
                        <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">{item.unit || '-'}</td>
                        <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{item.category || '-'}</td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void handleDeleteOne(item)}
                            disabled={isDeleting}
                            aria-label={`ลบ ${item.productName}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 rounded-md transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {isDeleting ? 'กำลังลบ...' : 'ลบ'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>แสดง</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  aria-label="จำนวนรายการต่อหน้า"
                  className="px-2 py-1 bg-white border border-slate-300 rounded text-xs font-medium text-slate-800"
                >
                  <option value={50}>50 รายการ</option>
                  <option value={100}>100 รายการ</option>
                  <option value={500}>500 รายการ</option>
                  <option value={0}>ทั้งหมด ({filteredProducts.length.toLocaleString()})</option>
                </select>
                <span className="font-mono-tabular">
                  จากทั้งหมด {filteredProducts.length.toLocaleString()} รายการ
                </span>
              </div>

              {pageSize > 0 && totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    className="p-1.5 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40"
                    aria-label="หน้าก่อนหน้า"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2 font-mono-tabular">
                    หน้า {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages}
                    className="p-1.5 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-40"
                    aria-label="หน้าถัดไป"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Confirm Delete All Modal */}
      {showDeleteAllModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-red-50 border border-red-200 rounded-lg text-red-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  ยืนยันลบรายการสินค้าทั้งหมด
                </h3>
                <p className="text-sm text-slate-600 mt-1">
                  ต้องการลบรายการสินค้าทั้งหมด{' '}
                  <span className="font-semibold text-slate-900 font-mono-tabular">
                    {products.length.toLocaleString()}
                  </span>{' '}
                  รายการออกจากฐานข้อมูลใช่หรือไม่? การลบนี้ไม่สามารถย้อนกลับได้
                </p>
              </div>
            </div>

            {bulkDeleting && deleteProgress && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 font-mono-tabular">
                กำลังลบข้อมูล {deleteProgress.done.toLocaleString()} /{' '}
                {deleteProgress.total.toLocaleString()} รายการ...
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteAllModal(false)}
                disabled={bulkDeleting}
                className="min-h-[40px] px-4 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAll}
                disabled={bulkDeleting}
                className="min-h-[40px] px-4 py-2 bg-red-600 text-white rounded-lg text-xs font-semibold hover:bg-red-700 disabled:opacity-60"
              >
                {bulkDeleting
                  ? 'กำลังลบทั้งหมด...'
                  : `ยืนยันลบทั้งหมด (${products.length.toLocaleString()} รายการ)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
