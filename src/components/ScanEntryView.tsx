import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  Calendar,
  CheckCircle2,
  Minus,
  PackageCheck,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  BLUEPRINT_LIMITS,
  type DamageLog,
  type Product,
  type Workspace,
} from '../types';
import { createDamageLog, deleteDamageLog, upsertProductsBatch } from '../services/warehouseService';
import { formatTimestampTime, getBangkokDateString } from '../utils/date';
import { BarcodeCameraScanner } from './BarcodeCameraScanner';

interface ScanEntryViewProps {
  workspace: Workspace;
  operatorName: string;
  products: Product[];
  todayLogs: DamageLog[];
  isMobileMode?: boolean;
  onGoToCatalog?: () => void;
  onDataChanged?: () => void;
}

const DAMAGE_REASONS = ['แตกหัก / ร้าว', 'บุบ / ยุบ', 'ฉีกขาด / รั่วซึม', 'เปียกชื้น', 'หมดอายุ / เสื่อมสภาพ'];

export function ScanEntryView({
  workspace,
  operatorName,
  products,
  todayLogs,
  isMobileMode = false,
  onGoToCatalog,
  onDataChanged,
}: ScanEntryViewProps) {
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const modalQtyInputRef = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(isMobileMode);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [matchedProduct, setMatchedProduct] = useState<Product | null>(null);
  const [productCode, setProductCode] = useState('');
  const [productName, setProductName] = useState('');
  const [unit, setUnit] = useState('ชิ้น');
  const [saveNewToCatalog, setSaveNewToCatalog] = useState(true);

  const [quantity, setQuantity] = useState<number>(1);
  const [cases, setCases] = useState<number>(0);
  const [dispatchHouse, setDispatchHouse] = useState<string>(
    workspace.dispatchHouses[0] || 'บ้านจ่าย 1',
  );
  const [customDispatch, setCustomDispatch] = useState('');
  const [useCustomDispatch, setUseCustomDispatch] = useState(false);
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [reason, setReason] = useState('แตกหัก / ร้าว');
  const [reportDate, setReportDate] = useState<string>(getBangkokDateString());

  // Popup modal state triggered automatically when barcode is scanned or captured via camera
  const [entryModalOpen, setEntryModalOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [lookupStatus, setLookupStatus] = useState<'idle' | 'found' | 'not_found'>('idle');

  const productByBarcode = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.barcode.trim(), p);
      map.set(p.barcode.trim().toLowerCase(), p);
    }
    return map;
  }, [products]);

  useEffect(() => {
    if (!useCustomDispatch && workspace.dispatchHouses.length > 0) {
      if (!workspace.dispatchHouses.includes(dispatchHouse)) {
        setDispatchHouse(workspace.dispatchHouses[0]);
      }
    }
  }, [workspace.dispatchHouses, dispatchHouse, useCustomDispatch]);

  useEffect(() => {
    if (entryModalOpen) {
      setTimeout(() => modalQtyInputRef.current?.select(), 60);
    }
  }, [entryModalOpen]);

  const suggestions = useMemo(() => {
    const q = barcodeInput.trim().toLowerCase();
    if (!q || lookupStatus === 'found') return [];
    return products
      .filter(
        (p) =>
          p.barcode.toLowerCase().includes(q) ||
          p.productCode.toLowerCase().includes(q) ||
          p.productName.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [barcodeInput, products, lookupStatus]);

  function applyProductMatch(product: Product) {
    setMatchedProduct(product);
    setBarcodeInput(product.barcode);
    setProductCode(product.productCode);
    setProductName(product.productName);
    setUnit(product.unit || 'ชิ้น');
    setLookupStatus('found');
    setFeedback(null);
  }

  function lookupBarcode(rawCode: string, openPopupModal = false) {
    const clean = rawCode.trim();
    if (!clean) {
      setMatchedProduct(null);
      setLookupStatus('idle');
      return;
    }
    setBarcodeInput(clean);
    const hit =
      productByBarcode.get(clean) ||
      productByBarcode.get(clean.toLowerCase()) ||
      products.find((p) => p.productCode.toLowerCase() === clean.toLowerCase());

    if (hit) {
      applyProductMatch(hit);
    } else {
      setMatchedProduct(null);
      setProductCode(clean);
      setProductName('');
      setUnit('ชิ้น');
      setLookupStatus('not_found');
    }

    if (openPopupModal) {
      setQuantity(1);
      setCases(0);
      setExpiryDate('');
      setEntryModalOpen(true);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const activeDispatch = useCustomDispatch ? customDispatch.trim() : dispatchHouse.trim();
    if (!barcodeInput.trim()) {
      setFeedback({ type: 'error', text: 'กรุณาสแกนหรือกรอกบาร์โค้ดสินค้า' });
      barcodeInputRef.current?.focus();
      return;
    }
    if (!productCode.trim() || !productName.trim()) {
      setFeedback({ type: 'error', text: 'กรุณากรอกรหัสสินค้าและชื่อสินค้าให้ครบถ้วน' });
      return;
    }
    if (quantity <= 0 && cases <= 0) {
      setFeedback({ type: 'error', text: 'กรุณาระบุจำนวนสินค้า หรือจำนวนหีบ อย่างน้อย 1 รายการ' });
      return;
    }
    if (!activeDispatch) {
      setFeedback({ type: 'error', text: 'กรุณาเลือกหรือระบุบ้านจ่าย' });
      return;
    }

    setSubmitting(true);
    try {
      if (!matchedProduct && saveNewToCatalog) {
        await upsertProductsBatch(workspace.id, [
          {
            barcode: barcodeInput.trim(),
            productCode: productCode.trim(),
            productName: productName.trim(),
            unit: unit.trim() || 'ชิ้น',
            category: '',
          },
        ]);
      }

      await createDamageLog(workspace.id, {
        barcode: barcodeInput.trim(),
        productCode: productCode.trim(),
        productName: productName.trim(),
        quantity,
        cases,
        dispatchHouse: activeDispatch,
        expiryDate: expiryDate.trim(),
        reason,
        unit: unit.trim() || 'ชิ้น',
        reportDate,
        recordedByName: operatorName.trim() || 'ผู้ปฏิบัติงาน',
      });

      onDataChanged?.();

      setFeedback({
        type: 'success',
        text: `บันทึก "${productName.trim()}" (${quantity} ${unit || 'ชิ้น'}, ${cases} หีบ) ลงฐานข้อมูลออนไลน์เรียบร้อย`,
      });

      setBarcodeInput('');
      setMatchedProduct(null);
      setProductCode('');
      setProductName('');
      setUnit('ชิ้น');
      setQuantity(1);
      setCases(0);
      setExpiryDate('');
      setLookupStatus('idle');
      setEntryModalOpen(false);
      if (!isMobileMode) {
        setTimeout(() => barcodeInputRef.current?.focus(), 50);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อมูลได้ กรุณาลองใหม่อีกครั้ง',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteLog(logId: string) {
    try {
      await deleteDamageLog(workspace.id, logId);
      onDataChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ลบรายการไม่สำเร็จ',
      });
    }
  }

  const todayTotalQty = useMemo(
    () => todayLogs.reduce((acc, item) => acc + (item.quantity || 0), 0),
    [todayLogs],
  );
  const todayTotalCases = useMemo(
    () => todayLogs.reduce((acc, item) => acc + (item.cases || 0), 0),
    [todayLogs],
  );

  function renderFormFields(inModal: boolean) {
    return (
      <>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {inModal ? 'กรอกข้อมูลสินค้าชำรุด' : '2. ข้อมูลสินค้าและรายละเอียดชำรุด'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {inModal
                ? `บาร์โค้ด: ${barcodeInput}`
                : 'รหัสสินค้าและชื่อสินค้าจะขึ้นอัตโนมัติเมื่อตรงกับฐานข้อมูล'}
            </p>
          </div>
          {lookupStatus === 'found' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 shrink-0">
              <PackageCheck className="w-4 h-4" />
              พบในฐานข้อมูล
            </span>
          )}
          {lookupStatus === 'not_found' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 shrink-0">
              <AlertCircle className="w-4 h-4" />
              สินค้าใหม่
            </span>
          )}
        </div>

        {/* Auto-filled SKU & Name */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-600 mb-1">รหัสสินค้า</label>
            <input
              type="text"
              value={productCode}
              onChange={(e) => setProductCode(e.target.value)}
              maxLength={BLUEPRINT_LIMITS.PRODUCT_CODE_MAX}
              readOnly={Boolean(matchedProduct)}
              placeholder="ขึ้นอัตโนมัติ"
              className={`w-full min-h-[42px] px-3 py-2 rounded-lg text-sm font-mono-tabular border ${
                matchedProduct
                  ? 'bg-white border-teal-300 text-slate-900 font-semibold'
                  : 'bg-white border-slate-300 text-slate-900'
              } focus:outline-none focus:ring-2 focus:ring-teal-600`}
            />
          </div>

          <div className="sm:col-span-6">
            <label className="block text-xs font-medium text-slate-600 mb-1">ชื่อสินค้า</label>
            <input
              type="text"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              maxLength={BLUEPRINT_LIMITS.PRODUCT_NAME_MAX}
              readOnly={Boolean(matchedProduct)}
              placeholder="ชื่อสินค้าจะขึ้นอัตโนมัติหลังสแกน"
              className={`w-full min-h-[42px] px-3 py-2 rounded-lg text-sm border ${
                matchedProduct
                  ? 'bg-white border-teal-300 text-slate-900 font-semibold'
                  : 'bg-white border-slate-300 text-slate-900'
              } focus:outline-none focus:ring-2 focus:ring-teal-600`}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">หน่วย</label>
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              maxLength={BLUEPRINT_LIMITS.UNIT_MAX}
              readOnly={Boolean(matchedProduct)}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg text-sm bg-white border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          {lookupStatus === 'not_found' && (
            <label className="sm:col-span-12 flex items-center gap-2 text-xs text-slate-700 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={saveNewToCatalog}
                onChange={(e) => setSaveNewToCatalog(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
              />
              บันทึกสินค้านี้เพิ่มลงในฐานข้อมูลสินค้าถาวรด้วย (ครั้งหน้าสแกนจะขึ้นอัตโนมัติ)
            </label>
          )}
        </div>

        {/* Quantity (จำนวน) and Cases (หีบ) Touch Steppers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              จำนวน ({unit || 'ชิ้น'})
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(0, q - 1))}
                aria-label="ลดจำนวน"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-slate-300 bg-slate-50 rounded-lg text-slate-700 hover:bg-slate-100 active:scale-95 transition-transform"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                ref={inModal ? modalQtyInputRef : undefined}
                type="number"
                min={0}
                max={BLUEPRINT_LIMITS.QUANTITY_MAX}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[44px] px-3 py-2 text-center text-base font-semibold font-mono-tabular border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={() => setQuantity((q) => q + 1)}
                aria-label="เพิ่มจำนวน"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-slate-300 bg-slate-50 rounded-lg text-slate-700 hover:bg-slate-100 active:scale-95 transition-transform"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              หีบ (จำนวนหีบ/ลัง)
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCases((c) => Math.max(0, c - 1))}
                aria-label="ลดหีบ"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-slate-300 bg-slate-50 rounded-lg text-slate-700 hover:bg-slate-100 active:scale-95 transition-transform"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="number"
                min={0}
                max={BLUEPRINT_LIMITS.CASES_MAX}
                value={cases}
                onChange={(e) => setCases(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[44px] px-3 py-2 text-center text-base font-semibold font-mono-tabular border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={() => setCases((c) => c + 1)}
                aria-label="เพิ่มหีบ"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-slate-300 bg-slate-50 rounded-lg text-slate-700 hover:bg-slate-100 active:scale-95 transition-transform"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* บ้านจ่าย (Dispatch House) */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-medium text-slate-700">บ้านจ่าย</label>
            <button
              type="button"
              onClick={() => setUseCustomDispatch((v) => !v)}
              className="text-xs font-medium text-teal-700 hover:text-teal-800"
            >
              {useCustomDispatch ? 'เลือกจากรายการ' : 'พิมพ์บ้านจ่ายเอง'}
            </button>
          </div>

          {!useCustomDispatch ? (
            <div className="flex flex-wrap gap-2">
              {workspace.dispatchHouses.map((house) => {
                const selected = dispatchHouse === house;
                return (
                  <button
                    key={house}
                    type="button"
                    onClick={() => setDispatchHouse(house)}
                    className={`min-h-[42px] px-3.5 py-2 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {house}
                  </button>
                );
              })}
            </div>
          ) : (
            <input
              type="text"
              value={customDispatch}
              onChange={(e) => setCustomDispatch(e.target.value)}
              maxLength={BLUEPRINT_LIMITS.DISPATCH_HOUSE_LEN_MAX}
              placeholder="ระบุชื่อบ้านจ่าย เช่น บ้านจ่าย 5 / รถสายเหนือ"
              className="w-full min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          )}
        </div>

        {/* Expiry Date (วันหมดอายุ), Reason & Report Date */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <div className="sm:col-span-6">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              วันหมดอายุ (ถ้ามี)
            </label>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              {expiryDate && (
                <button
                  type="button"
                  onClick={() => setExpiryDate('')}
                  className="min-h-[42px] px-2.5 text-xs text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
                >
                  ล้าง
                </button>
              )}
            </div>
          </div>

          <div className="sm:col-span-6">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              วันที่รายงาน
            </label>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-mono-tabular text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="sm:col-span-12">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              สาเหตุชำรุด / หมายเหตุ
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={BLUEPRINT_LIMITS.REASON_MAX}
              placeholder="ระบุสาเหตุ..."
              className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {DAMAGE_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className={`px-2.5 py-1 rounded text-xs border transition-colors ${
                    reason === preset
                      ? 'bg-slate-800 text-white border-slate-800'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`p-3 rounded-lg border text-sm flex items-start gap-2.5 ${
              feedback.type === 'success'
                ? 'bg-teal-50 border-teal-200 text-teal-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[48px] px-6 py-3 bg-teal-700 text-white text-sm font-semibold rounded-xl hover:bg-teal-800 disabled:opacity-60 transition-colors active:scale-[0.99]"
        >
          {submitting ? 'กำลังบันทึกออนไลน์...' : 'บันทึกสินค้าชำรุดเข้าระบบออนไลน์'}
        </button>
      </>
    );
  }

  return (
    <div className="space-y-6">
      {products.length === 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-900">
                ยังไม่มีฐานข้อมูลสินค้าในคลังนี้
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                อัปโหลดไฟล์ Excel/CSV รายการสินค้าเพื่อให้ระบบดึงรหัสสินค้าและชื่อสินค้าอัตโนมัติเมื่อสแกนบาร์โค้ด
              </p>
            </div>
          </div>
          {onGoToCatalog && !isMobileMode && (
            <button
              type="button"
              onClick={onGoToCatalog}
              className="min-h-[40px] px-4 py-2 bg-amber-900 text-white text-xs font-semibold rounded-lg hover:bg-amber-800 transition-colors whitespace-nowrap shrink-0"
            >
              นำเข้าไฟล์สินค้า
            </button>
          )}
        </div>
      )}

      {/* Main 2-column entry layout */}
      <div className={isMobileMode ? 'space-y-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch'}>
        {/* Left: Scanner & Barcode Lookup */}
        <div
          className={`${
            isMobileMode ? '' : 'lg:col-span-5'
          } bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5`}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  1. สแกนหรือกดถ่ายบาร์โค้ดสินค้า
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  กดถ่ายภาพบาร์โค้ด ใช้กล้องสแกนสด หรือยิงเครื่องสแกน
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-slate-500">
                {products.length.toLocaleString()} SKU
              </span>
            </div>

            <BarcodeCameraScanner
              active={cameraOpen}
              onToggle={setCameraOpen}
              onScanSuccess={(code) => lookupBarcode(code, true)}
            />

            <div className="relative">
              <label
                htmlFor="barcode-scanner-input"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                บาร์โค้ด / ค้นหารหัสหรือชื่อสินค้า
              </label>
              <div className="relative flex gap-2">
                <div className="relative flex-1">
                  <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={barcodeInputRef}
                    id="barcode-scanner-input"
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBarcodeInput(val);
                      const exact =
                        productByBarcode.get(val.trim()) ||
                        productByBarcode.get(val.trim().toLowerCase());
                      if (exact) {
                        applyProductMatch(exact);
                      } else {
                        setMatchedProduct(null);
                        setLookupStatus('idle');
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        lookupBarcode(barcodeInput, false);
                      }
                    }}
                    placeholder="สแกนบาร์โค้ด หรือพิมพ์คำค้น..."
                    autoComplete="off"
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm font-mono-tabular text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => lookupBarcode(barcodeInput, false)}
                  className="min-h-[44px] px-4 py-2 bg-slate-100 border border-slate-200 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-200 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Search className="w-4 h-4" />
                  ค้นหา
                </button>
              </div>

              {suggestions.length > 0 && (
                <div className="mt-1.5 border border-slate-200 rounded-lg bg-white divide-y divide-slate-100 max-h-56 overflow-y-auto">
                  {suggestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => applyProductMatch(item)}
                      className="w-full text-left px-3 py-2.5 hover:bg-slate-50 transition-colors flex items-center justify-between gap-2 min-h-[44px]"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {item.productName}
                        </div>
                        <div className="text-xs text-slate-500 font-mono-tabular">
                          {item.productCode} · {item.barcode}
                        </div>
                      </div>
                      <span className="text-xs text-teal-700 font-medium shrink-0">เลือก</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {products.length > 0 && (
            <div className="pt-3 border-t border-slate-100">
              <div className="text-xs text-slate-500 mb-2">เลือกด่วนจากฐานข้อมูล:</div>
              <div className="flex flex-wrap gap-1.5">
                {products.slice(0, 5).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyProductMatch(p)}
                    className="min-h-[36px] px-2.5 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md text-xs text-slate-700 transition-colors truncate max-w-[180px]"
                  >
                    <span className="font-mono-tabular text-slate-500">{p.productCode}</span>{' '}
                    {p.productName}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Auto-filled Product & Damage Details Form */}
        <form
          onSubmit={handleSubmit}
          className={`${
            isMobileMode ? '' : 'lg:col-span-7'
          } bg-white border border-slate-200 rounded-xl p-5 space-y-5`}
        >
          {renderFormFields(false)}
        </form>
      </div>

      {/* Live Recent Scans Today */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <span>รายการบันทึกล่าสุดวันนี้</span>
            <span className="text-slate-400">·</span>
            <span className="font-mono-tabular text-slate-600">{todayLogs.length} รายการ</span>
          </div>
          <div className="text-xs text-slate-600 font-mono-tabular">
            รวม {todayTotalQty.toLocaleString()} ชิ้น / {todayTotalCases.toLocaleString()} หีบ
          </div>
        </div>

        {todayLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            ยังไม่มีการบันทึกสินค้าชำรุดสำหรับวันนี้ เริ่มสแกนบาร์โค้ดด้านบนเพื่อบันทึก
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4 whitespace-nowrap">เวลา</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">บ้านจ่าย</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">รหัสสินค้า</th>
                  <th className="py-2.5 px-4">ชื่อสินค้า</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">จำนวน</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">หีบ</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">วันหมดอายุ</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">ผู้บันทึก</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {todayLogs.slice(0, 12).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                      {formatTimestampTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 font-medium whitespace-nowrap">
                      {log.dispatchHouse}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-700 whitespace-nowrap">
                      {log.productCode}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900">
                      <div className="font-medium">{log.productName}</div>
                      {log.reason && <div className="text-xs text-slate-500">{log.reason}</div>}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                      {log.quantity.toLocaleString()} {log.unit || 'ชิ้น'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                      {log.cases.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {log.expiryDate || '-'}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                      {log.recordedByName}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleDeleteLog(log.id)}
                        title="ลบรายการ"
                        aria-label="ลบรายการ"
                        className="p-1.5 text-slate-400 hover:text-red-600 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Popup Entry Modal when barcode is scanned/captured via camera */}
      {entryModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[92vh] overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <span className="text-xs font-semibold text-teal-700">
                สแกนบาร์โค้ดสำเร็จ · พร้อมบันทึกข้อมูล
              </span>
              <button
                type="button"
                onClick={() => setEntryModalOpen(false)}
                aria-label="ปิดหน้าต่างกรอกข้อมูล"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {renderFormFields(true)}
          </form>
        </div>
      )}
    </div>
  );
}
