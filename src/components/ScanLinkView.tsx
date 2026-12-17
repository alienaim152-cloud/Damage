import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Plus, Smartphone, Trash2 } from 'lucide-react';
import { BLUEPRINT_LIMITS, type Workspace } from '../types';
import { updateWorkspaceSettings } from '../services/warehouseService';

interface ScanLinkViewProps {
  workspace: Workspace;
  onEnterMobileScanMode: () => void;
  onDataChanged?: () => void;
}

export function ScanLinkView({
  workspace,
  onEnterMobileScanMode,
  onDataChanged,
}: ScanLinkViewProps) {
  const [copied, setCopied] = useState(false);
  const [wsName, setWsName] = useState(workspace.name);
  const [houses, setHouses] = useState<string[]>(workspace.dispatchHouses);
  const [newHouse, setNewHouse] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const scanUrl = `${window.location.origin}/?mode=scan&ws=${encodeURIComponent(workspace.id)}`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(scanUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback if clipboard API blocked
    }
  }

  function handleAddHouse() {
    const clean = newHouse.trim().slice(0, BLUEPRINT_LIMITS.DISPATCH_HOUSE_LEN_MAX);
    if (!clean) return;
    if (houses.includes(clean)) {
      setNewHouse('');
      return;
    }
    if (houses.length >= BLUEPRINT_LIMITS.DISPATCH_HOUSES_MAX) return;
    setHouses([...houses, clean]);
    setNewHouse('');
  }

  function handleRemoveHouse(target: string) {
    if (houses.length <= 1) return;
    setHouses(houses.filter((h) => h !== target));
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setSaveMessage(null);
    try {
      await updateWorkspaceSettings(workspace.id, wsName, houses);
      setSaveMessage('บันทึกการตั้งค่าคลังสินค้าและบ้านจ่ายเรียบร้อยแล้ว');
      onDataChanged?.();
    } finally {
      setSavingSettings(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: QR Code & Mobile Scan Link */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            ลิ้งก์สแกนสำหรับใช้งานบนมือถือ
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            สแกน QR Code หรือเปิดลิงก์นี้บนมือถือเพื่อยิงบาร์โค้ดบันทึกข้อมูลเข้าคลังนี้ได้ทันทีโดยไม่ต้องล็อกอิน
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-6 p-5 bg-slate-50 border border-slate-200 rounded-xl">
          <div className="p-3 bg-white border border-slate-200 rounded-xl shrink-0">
            <QRCodeSVG value={scanUrl} size={168} level="M" />
          </div>

          <div className="space-y-3 min-w-0 flex-1 w-full">
            <div>
              <div className="text-xs font-medium text-slate-500">คลังสินค้า</div>
              <div className="text-sm font-semibold text-slate-900 truncate">{workspace.name}</div>
            </div>

            <button
              type="button"
              onClick={onEnterMobileScanMode}
              className="w-full min-h-[44px] px-4 py-2.5 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-2"
            >
              <Smartphone className="w-4 h-4" />
              เปิดโหมดสแกนมือถือบนหน้าจอนี้
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-700">
            URL ลิ้งก์สแกนมือถือ
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={scanUrl}
              onClick={(e) => (e.target as HTMLInputElement).select()}
              className="flex-1 min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono-tabular text-slate-700"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[42px] px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'คัดลอกแล้ว' : 'คัดลอกลิ้งก์'}
            </button>
          </div>
        </div>
      </div>

      {/* Right: Warehouse & Dispatch Houses Settings */}
      <form
        onSubmit={handleSaveSettings}
        className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            ตั้งค่าคลังสินค้าและรายการบ้านจ่าย
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            กำหนดรายชื่อบ้านจ่ายเริ่มต้น เพื่อให้พนักงานกดเลือกได้ทันทีตอนสแกน
          </p>
        </div>

        <div>
          <label htmlFor="ws-name-input" className="block text-xs font-medium text-slate-700 mb-1.5">
            ชื่อคลังสินค้า
          </label>
          <input
            id="ws-name-input"
            type="text"
            value={wsName}
            onChange={(e) => setWsName(e.target.value)}
            maxLength={BLUEPRINT_LIMITS.WORKSPACE_NAME_MAX}
            className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
          />
        </div>

        <div className="space-y-2.5">
          <label className="block text-xs font-medium text-slate-700">
            รายการบ้านจ่าย ({houses.length} / {BLUEPRINT_LIMITS.DISPATCH_HOUSES_MAX})
          </label>

          <div className="flex gap-2">
            <input
              type="text"
              value={newHouse}
              onChange={(e) => setNewHouse(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddHouse();
                }
              }}
              maxLength={BLUEPRINT_LIMITS.DISPATCH_HOUSE_LEN_MAX}
              placeholder="เพิ่มชื่อบ้านจ่าย เช่น บ้านจ่าย 4 / สายส่งใต้"
              className="flex-1 min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm"
            />
            <button
              type="button"
              onClick={handleAddHouse}
              className="min-h-[42px] px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              เพิ่ม
            </button>
          </div>

          <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
            {houses.map((house) => (
              <div key={house} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                <span className="font-medium text-slate-800">{house}</span>
                {houses.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveHouse(house)}
                    aria-label={`ลบ ${house}`}
                    className="p-1 text-slate-400 hover:text-red-600 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {saveMessage && (
          <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900">
            {saveMessage}
          </div>
        )}

        <button
          type="submit"
          disabled={savingSettings}
          className="w-full min-h-[44px] px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-60 transition-colors"
        >
          {savingSettings ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่าคลังสินค้า'}
        </button>
      </form>
    </div>
  );
}
