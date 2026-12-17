import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, CameraOff, Aperture, Volume2, VolumeX } from 'lucide-react';

interface BarcodeCameraScannerProps {
  active: boolean;
  onToggle: (next: boolean) => void;
  onScanSuccess: (barcode: string) => void;
}

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.QR_CODE,
];

function playBeepSound() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // Ignore audio errors on restricted devices
  }
}

async function resizeImageFile(file: File, maxDimension: number): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Failed to encode image'));
            return;
          }
          resolve(new File([blob], 'barcode-capture.jpg', { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.92,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image load failed'));
    };
    img.src = url;
  });
}

export function BarcodeCameraScanner({
  active,
  onToggle,
  onScanSuccess,
}: BarcodeCameraScannerProps) {
  const containerId = useId().replace(/:/g, '_');
  const fileScannerId = `${containerId}_file`;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const onScanRef = useRef(onScanSuccess);
  onScanRef.current = onScanSuccess;

  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [snapError, setSnapError] = useState<string | null>(null);
  const [snapping, setSnapping] = useState(false);
  const [starting, setStarting] = useState(false);

  function triggerSuccess(decodedText: string) {
    const clean = decodedText.trim();
    if (!clean) return;
    if (soundEnabledRef.current) {
      playBeepSound();
    }
    if (navigator.vibrate) {
      navigator.vibrate(70);
    }
    onScanRef.current(clean);
  }

  useEffect(() => {
    if (!active) {
      return;
    }

    let cancelled = false;
    setCameraError(null);
    setStarting(true);

    const scanner = new Html5Qrcode(containerId, {
      formatsToSupport: SUPPORTED_FORMATS,
      verbose: false,
    });
    scannerRef.current = scanner;

    scanner
      .start(
        { facingMode: 'environment' },
        {
          fps: 12,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const w = Math.min(Math.floor(viewfinderWidth * 0.82), 340);
            const h = Math.min(Math.floor(viewfinderHeight * 0.56), 190);
            return { width: Math.max(w, 180), height: Math.max(h, 110) };
          },
          aspectRatio: 1.5,
        },
        (decodedText) => {
          const clean = decodedText.trim();
          const now = Date.now();
          if (
            clean &&
            (clean !== lastScanRef.current.code || now - lastScanRef.current.time > 1800)
          ) {
            lastScanRef.current = { code: clean, time: now };
            triggerSuccess(clean);
          }
        },
        () => {
          // Per-frame decode failure is normal while aiming
        },
      )
      .then(() => {
        if (!cancelled) {
          setStarting(false);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStarting(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
          setCameraError('กรุณาอนุญาตการใช้กล้องบนเบราว์เซอร์เพื่อสแกนบาร์โค้ด หรือใช้ปุ่ม "กดถ่ายบาร์โค้ด" แทน');
        } else {
          setCameraError('ไม่พบกล้องสดบนอุปกรณ์นี้ (สามารถใช้ปุ่ม "กดถ่ายบาร์โค้ด" หรือพิมพ์บาร์โค้ดแทนได้)');
        }
      });

    return () => {
      cancelled = true;
      const current = scannerRef.current;
      scannerRef.current = null;
      if (current) {
        try {
          if (current.isScanning) {
            void current.stop().then(() => current.clear()).catch(() => {});
          } else {
            current.clear();
          }
        } catch {
          // Ignore cleanup error
        }
      }
    };
  }, [active, containerId]);

  async function decodeImageFile(file: File): Promise<string> {
    const fileDecoder = new Html5Qrcode(fileScannerId, {
      formatsToSupport: SUPPORTED_FORMATS,
      verbose: false,
    });
    try {
      return await fileDecoder.scanFile(file, false);
    } catch {
      const resized = await resizeImageFile(file, 1280);
      return await fileDecoder.scanFile(resized, false);
    } finally {
      try {
        fileDecoder.clear();
      } catch {
        // ignore
      }
    }
  }

  async function handlePhotoSelected(file: File | undefined) {
    if (!file) return;
    setSnapError(null);
    setSnapping(true);
    try {
      const decoded = await decodeImageFile(file);
      triggerSuccess(decoded);
    } catch {
      setSnapError('ไม่พบบาร์โค้ดในภาพที่ถ่าย กรุณาถ่ายให้เห็นแท่งบาร์โค้ดชัดเจนและไม่เบลอ');
    } finally {
      setSnapping(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function handleCaptureLiveFrame() {
    const container = document.getElementById(containerId);
    const video = container?.querySelector('video');
    if (!video || video.readyState < 2) {
      fileInputRef.current?.click();
      return;
    }

    setSnapError(null);
    setSnapping(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        fileInputRef.current?.click();
        return;
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.95),
      );
      if (!blob) {
        setSnapError('ไม่สามารถจับภาพจากกล้องได้ กรุณาลองใหม่อีกครั้ง');
        return;
      }
      const frameFile = new File([blob], 'live-frame.jpg', { type: 'image/jpeg' });
      const decoded = await decodeImageFile(frameFile);
      triggerSuccess(decoded);
    } catch {
      setSnapError('ยังไม่พบบาร์โค้ดในเฟรมภาพที่ถ่าย กรุณาขยับกล้องให้บาร์โค้ดชัดขึ้นแล้วกดถ่ายอีกครั้ง');
    } finally {
      setSnapping(false);
    }
  }

  return (
    <div className="space-y-3">
      <div id={fileScannerId} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handlePhotoSelected(e.target.files?.[0])}
        className="hidden"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setSnapError(null);
            onToggle(!active);
          }}
          className={`min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
            active
              ? 'bg-red-600 text-white hover:bg-red-700'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          {active ? (
            <>
              <CameraOff className="w-4 h-4 shrink-0" />
              ปิดกล้องสด
            </>
          ) : (
            <>
              <Camera className="w-4 h-4 shrink-0" />
              เปิดกล้องสแกน
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setSnapError(null);
            fileInputRef.current?.click();
          }}
          disabled={snapping}
          className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap"
        >
          <Aperture className="w-4 h-4 shrink-0" />
          {snapping ? 'กำลังอ่านภาพ...' : 'กดถ่ายบาร์โค้ด'}
        </button>

        <button
          type="button"
          onClick={() => setSoundEnabled((v) => !v)}
          title={soundEnabled ? 'ปิดเสียงแจ้งเตือนสแกน' : 'เปิดเสียงแจ้งเตือนสแกน'}
          aria-label={soundEnabled ? 'ปิดเสียงแจ้งเตือนสแกน' : 'เปิดเสียงแจ้งเตือนสแกน'}
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-slate-200 bg-white rounded-lg text-slate-700 hover:bg-slate-100 transition-colors"
        >
          {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
        </button>
      </div>

      {active && (
        <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-950">
          <div id={containerId} className="w-full min-h-[220px]" />
          {starting && !cameraError && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-950/80 text-white text-sm">
              กำลังเปิดกล้องสแกนบาร์โค้ด...
            </div>
          )}
          {cameraError && (
            <div className="p-4 bg-red-50 border-t border-red-200 text-sm text-red-700">
              {cameraError}
            </div>
          )}
          {!starting && !cameraError && (
            <div className="p-2.5 bg-slate-900 flex flex-col sm:flex-row items-center justify-between gap-2">
              <span className="text-slate-300 text-xs text-center sm:text-left">
                เล็งบาร์โค้ดในกรอบ หรือกดปุ่มถ่ายภาพเพื่ออ่านทันที
              </span>
              <button
                type="button"
                onClick={() => void handleCaptureLiveFrame()}
                disabled={snapping}
                className="min-h-[38px] px-4 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <Aperture className="w-3.5 h-3.5" />
                {snapping ? 'กำลังอ่านบาร์โค้ด...' : 'ถ่ายภาพจากกล้องนี้'}
              </button>
            </div>
          )}
        </div>
      )}

      {snapError && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
          {snapError}
        </div>
      )}
    </div>
  );
}
