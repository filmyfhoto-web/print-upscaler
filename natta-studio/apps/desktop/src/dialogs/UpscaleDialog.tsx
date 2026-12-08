import { useEffect, useRef, useState } from 'react';
import {
  UPSCALE_TUNE_OPTIONS,
  defaultUpscaleTune,
  type UpscaleTune,
  AI_UPSCALE_MAX_OUTPUT_MP,
  AI_UPSCALE_MAX_SCALE,
  AI_UPSCALE_MAX_TOTAL,
  PRINT_PHOTO_SIZES,
  SIGN_UNITS,
  SIGN_DPI_PRESETS,
  SIGN_SIZES,
  exceedsUpscaleOutput,
  signSizeMm,
  type SignUnit,
  buildUpscaledPrintDocument,
  clampUpscaleStrength,
  defaultUpscaleStrength,
  maxUpscaleStrength,
  planPrintUpscale,
  upscaledSize,
  type PrintFit,
  type UpscaleAutoResult,
} from '@natta/shared';
import { Modal, Field, NumberInput } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { assets, type StoredAsset } from '../lib/assets';
import { processAsset } from '../lib/imagetools';
import { pickFile } from '../lib/platform';
import { analyseForUpscale } from '../lib/upscale-analyse';

/** ภาพใหญ่กว่านี้ AI ไม่ขยาย (ตรงกับค่าเริ่มต้นของ engine: NATTA_AI_UPSCALE_MAX_MP) */
const AI_MAX_MP = 4;
const VIEW = 440;
/** ขยายแบบคำนวณได้สูงสุด (ตรงกับ engine op 'upscale') */
const LANCZOS_MAX = 8;
/** ขนาดไฟล์ภาพที่รับ (เท่าระบบ print-upscaler เดิม) */
const MAX_FILE_MB = 20;

/** งานป้าย: ตามขนาดป้าย / ขยายตามอัตรา / กำหนดตัวคูณเอง / ปรับชัดไม่ขยาย */
type SignMode = 'size' | 'x2' | 'x4' | 'x6' | 'custom' | 'sharpen';
const SIGN_MODES: { id: SignMode; label: string; hint: string }[] = [
  { id: 'size', label: 'ตามขนาดป้าย', hint: 'เลือก/กรอกขนาดป้าย ระบบคำนวณอัตราขยายให้พอดี DPI' },
  { id: 'x2', label: '×2', hint: 'ขยายทั้งกว้างและสูงเป็น 2 เท่าของภาพเดิม' },
  { id: 'x4', label: '×4', hint: 'ขยายทั้งกว้างและสูงเป็น 4 เท่าของภาพเดิม' },
  { id: 'x6', label: '×6', hint: 'ขยายทั้งกว้างและสูงเป็น 6 เท่าของภาพเดิม' },
  { id: 'custom', label: 'กำหนดเอง', hint: 'กำหนดตัวคูณเองได้ตั้งแต่ 1.1 ถึง 16 เท่า' },
  { id: 'sharpen', label: 'ปรับชัด', hint: 'ไม่เปลี่ยนขนาด — AI ลบรอยแตก JPEG/ขอบเบลอ สำหรับภาพที่ละเอียดพอแล้วแต่ไม่คม' },
];

type NextStep = 'none' | 'text' | 'logo' | 'color' | 'clean' | 'diecut';
const NEXT_STEPS: { id: Exclude<NextStep, 'none'>; label: string; hint: string }[] = [
  { id: 'text', label: 'แก้ข้อความ/เบอร์โทร', hint: 'เปิด "แทนข้อความในภาพ" — อ่านข้อความเดิม แก้แล้ววางเป็นตัวอักษรจริง คมทุกขนาด (ไม่ใช้ AI วาดตัวหนังสือ)' },
  { id: 'logo', label: 'เปลี่ยนโลโก้', hint: 'แนบไฟล์โลโก้ใหม่ ระบบวางเป็นเลเยอร์แยกให้ลากไปทับตำแหน่งเดิม' },
  { id: 'color', label: 'แก้สี/แสง', hint: 'เปิดงานพร้อมเลือกภาพ ปรับความสว่าง คอนทราสต์ ความอิ่มสี ได้ทันที (แก้กลับได้)' },
  { id: 'clean', label: 'ลบสิ่งรบกวน (AI)', hint: 'ระบายจุดที่จะลบ ให้ AI เติมพื้นหลัง — ต้องตั้งค่า Image Provider ที่เซิร์ฟเวอร์ มีค่าใช้จ่ายต่อครั้ง และใช้ไม่ได้กับภาพที่ตั้ง "รักษาภาพบุคคลต้นฉบับ"' },
  { id: 'diecut', label: 'ทำเส้นไดคัท', hint: 'เปิด "สร้างเส้นไดคัทสติกเกอร์" ต่อทันที' },
];

const LS_KEY = 'natta.upscale';
type Kind = 'photo' | 'sign';
interface Saved {
  /** รูปถ่าย (ขนาดกระดาษ/300 DPI/รักษาใบหน้า) หรือ ป้าย-กราฟิก (ขนาดป้าย/DPI ตามระยะดู/AI เต็มแรง) */
  kind: Kind;
  /** 'factor' = ขยายตามอัตรา, 'custom' = กำหนดขนาดเอง, อื่น ๆ = id ของ PRINT_PHOTO_SIZES */
  sizeId: string;
  wMm: number;
  hMm: number;
  factor: number;
  dpi: number;
  fit: PrintFit;
  method: 'ai' | 'lanczos';
  strength: number;
  preserve: boolean;
  signMode: SignMode;
  /** งานป้าย: id ของ SIGN_SIZES หรือ 'custom' (กรอกขนาดเอง) */
  signSizeId: string;
  /** ขนาดที่กรอกเอง (0 = ไม่กรอก) ในหน่วย signUnit */
  signW: number;
  signH: number;
  signUnit: SignUnit;
  signLock: boolean;
  signMult: number;
  signDpi: number;
  signStrength: number;
  signPreserve: boolean;
  /** ตัวเลือกเก็บรายละเอียด (รูปถ่าย / ป้าย) */
  tune: UpscaleTune;
  signTune: UpscaleTune;
  /** อัตโนมัติ: เลือกรูปแล้ววิเคราะห์ ตั้งค่า และขยายให้ทันที */
  auto: boolean;
}
const DEFAULTS: Saved = {
  kind: 'photo',
  sizeId: 'a4',
  wMm: 210,
  hMm: 297,
  factor: 2,
  dpi: 300,
  fit: 'cover',
  method: 'ai',
  strength: 0.5,
  preserve: true,
  signMode: 'size',
  signSizeId: 'custom',
  signW: 0,
  signH: 0,
  signUnit: 'cm',
  signLock: true,
  signMult: 3,
  signDpi: 100,
  signStrength: 1,
  signPreserve: false,
  tune: defaultUpscaleTune('photo'),
  signTune: defaultUpscaleTune('sign'),
  auto: true,
};
function loadSaved(): Saved {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return DEFAULTS;
  }
}

/** Photo Studio → ขยายภาพ: เลือกรูป → ขนาดพิมพ์ → ขยาย (AI/Lanczos) → เทียบก่อน/หลัง → สร้างงานพิมพ์ */
export function UpscaleDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const [cfg, setCfg] = useState<Saved>(loadSaved);
  const set = (p: Partial<Saved>) => setCfg((c) => ({ ...c, ...p }));
  useEffect(() => localStorage.setItem(LS_KEY, JSON.stringify(cfg)), [cfg]);

  const [photo, setPhoto] = useState<StoredAsset | null>(null);
  const [result, setResult] = useState<{ asset: StoredAsset; key: string } | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [split, setSplit] = useState(0.5);
  const [zoom, setZoom] = useState<'fit' | '1:1'>('fit');
  const [pan, setPan] = useState({ x: 0.5, y: 0.35 });
  const imgRef = useRef<HTMLImageElement | null>(null);
  const outRef = useRef<HTMLImageElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [, setLoaded] = useState(0);
  /** หลังสร้างงานพิมพ์: เปิดเครื่องมือแก้ต่อให้ทันที (ทุกอย่างเป็นเครื่องมือจริงในโปรแกรม) */
  const [next, setNext] = useState<NextStep>('none');
  const [logo, setLogo] = useState<File | null>(null);
  /** ผลวิเคราะห์ภาพล่าสุด (โหมดอัตโนมัติ) */
  const [autoInfo, setAutoInfo] = useState<{ photoId: string; r: UpscaleAutoResult } | null>(null);
  /** รูปที่รอขยายอัตโนมัติ (ขยายครั้งเดียวหลังตั้งค่าเสร็จ) */
  const [autoRunFor, setAutoRunFor] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  /** ประเภทงานที่ส่งมาจาก "ทำอะไรกับภาพนี้" — ใช้กับรูปแรกเท่านั้น */
  const forcedKind = useRef<{ assetId?: string; kind?: Kind }>({});

  const sign = cfg.kind === 'sign';
  const tooBigForAi = !!photo && photo.width * photo.height > AI_MAX_MP * 1e6;
  const signSharpen = sign && cfg.signMode === 'sharpen';
  const method = tooBigForAi ? 'lanczos' : signSharpen ? 'ai' : cfg.method;
  // รูปถ่าย: AI สูงสุด ×4 (เกินนั้นภาพบุคคลดูไม่เป็นธรรมชาติ) · ป้าย: AI ×4 แล้วขยายต่อแบบคำนวณได้ถึง ×16
  const maxScale = method === 'lanczos' ? (sign ? LANCZOS_MAX : AI_UPSCALE_MAX_SCALE) : sign ? AI_UPSCALE_MAX_TOTAL : AI_UPSCALE_MAX_SCALE;
  const dpi = sign ? cfg.signDpi : cfg.dpi;
  let paper: { widthMm: number; heightMm: number } | undefined;
  /** ขยายตามอัตราคงที่ (ไม่ผูกกับขนาดกระดาษ) */
  let fixedScale: number | null = null;
  let fit: PrintFit = cfg.fit;
  if (sign) {
    const m = cfg.signMode;
    if (m === 'sharpen') fixedScale = 1;
    else if (m === 'x2' || m === 'x4' || m === 'x6') fixedScale = Number(m.slice(1));
    else if (m === 'custom') fixedScale = Math.min(AI_UPSCALE_MAX_TOTAL, Math.max(1.1, cfg.signMult));
    else if (cfg.signSizeId === 'custom') {
      const mm = photo ? signSizeMm({ width: cfg.signW, height: cfg.signH, unit: cfg.signUnit, lock: cfg.signLock }, photo.width, photo.height) : null;
      if (mm) {
        paper = mm;
        if (cfg.signLock) fit = 'cover'; // สัดส่วนเท่าภาพ ไม่มีส่วนเกิน
      } else fixedScale = 4; // ไม่กรอกขนาด → ขยาย ×4
    } else paper = SIGN_SIZES.find((p) => p.id === cfg.signSizeId);
  } else if (cfg.sizeId === 'factor') fixedScale = cfg.factor;
  else paper = cfg.sizeId === 'custom' ? { widthMm: cfg.wMm, heightMm: cfg.hMm } : PRINT_PHOTO_SIZES.find((p) => p.id === cfg.sizeId);
  const byFactor = fixedScale !== null;
  const plan = photo && !byFactor && paper ? planPrintUpscale(photo.width, photo.height, paper, dpi, fit, maxScale) : null;
  const scale = byFactor ? Math.min(maxScale, fixedScale!) : (plan?.scale ?? 1);
  const out = photo ? upscaledSize(photo.width, photo.height, scale) : null;
  const preserve = sign ? cfg.signPreserve : cfg.preserve;
  const strength = clampUpscaleStrength(sign ? cfg.signStrength : cfg.strength, preserve);
  // ขอบคมแบบกราฟิกไม่ใช้กับงานที่มีใบหน้าคน (ขอบใบหน้าอาจถูกบีบสี)
  const tuneRaw = sign ? cfg.signTune : cfg.tune;
  const tune: UpscaleTune = { ...tuneRaw, graphic: !!tuneRaw.graphic && !preserve };
  const tuneKey = UPSCALE_TUNE_OPTIONS.filter((o) => tune[o.id]).map((o) => o.id).join('+');
  const setTune = (p: Partial<UpscaleTune>) => set(sign ? { signTune: { ...cfg.signTune, ...p } } : { tune: { ...cfg.tune, ...p } });
  /** ภาพที่ละเอียดพอแล้ว แต่เบลอหรือแตก — ให้ AI ปรับชัดโดยไม่เปลี่ยนขนาด */
  const sharpenOnly = !!photo && scale <= 1 && method === 'ai';
  const overOutput = !!photo && method === 'ai' && exceedsUpscaleOutput(photo.width, photo.height, scale);
  const key = photo ? `${photo.id}|${scale}|${method}|${method === 'ai' ? `${strength}|${tuneKey}` : ''}` : '';
  const current = result && result.key === key ? result.asset : null;
  const unitMm = SIGN_UNITS.find((u) => u.id === cfg.signUnit)?.mm ?? 10;
  const sizeLabel = sign
    ? cfg.signSizeId === 'custom'
      ? paper && `${Math.round(paper.widthMm / 10)}×${Math.round(paper.heightMm / 10)} ซม.`
      : SIGN_SIZES.find((p) => p.id === cfg.signSizeId)?.label
    : (PRINT_PHOTO_SIZES.find((p) => p.id === cfg.sizeId)?.label ?? `${cfg.wMm}×${cfg.hMm} มม.`);

  const loadImg = (url: string, ref: React.MutableRefObject<HTMLImageElement | null>, onLoad?: (img: HTMLImageElement) => void) => {
    const img = new Image();
    img.onload = () => {
      ref.current = img;
      setLoaded((n) => n + 1);
      onLoad?.(img);
    };
    img.src = url;
  };

  /** วิเคราะห์ภาพในเครื่อง → ตั้งประเภทงาน/รักษาใบหน้า/ความแรง/เก็บรายละเอียด → ขยายให้ทันที */
  const autoSetup = (a: StoredAsset, img: HTMLImageElement) => {
    if (!cfg.auto) return;
    try {
      const f = forcedKind.current;
      const r = analyseForUpscale(img, a.mime, f.assetId === a.id ? f.kind : undefined);
      setAutoInfo({ photoId: a.id, r });
      setCfg((c) =>
        r.kind === 'sign'
          ? { ...c, kind: 'sign', method: 'ai', signPreserve: r.preserve, signStrength: r.strength, signTune: { ...c.signTune, ...r.tune } }
          : { ...c, kind: 'photo', method: 'ai', preserve: r.preserve, strength: r.strength, tune: { ...c.tune, ...r.tune } },
      );
      setAutoRunFor(a.id);
    } catch (e) {
      // วิเคราะห์ไม่ได้ (เช่น เบราว์เซอร์ไม่ให้อ่านพิกเซล) — ใช้ค่าที่ตั้งไว้เดิม ผู้ใช้กดขยายเองได้
      console.warn('วิเคราะห์ภาพอัตโนมัติไม่สำเร็จ', e);
    }
  };

  const useFile = async (f: File | Blob | undefined, name = 'ภาพ') => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return reportError(new Error('รองรับเฉพาะไฟล์ JPG, PNG, WebP'));
    if (f.size > MAX_FILE_MB * 1024 * 1024) return reportError(new Error(`ไฟล์ใหญ่เกิน ${MAX_FILE_MB} MB`));
    try {
      const ext = f.type === 'image/jpeg' ? 'jpg' : f.type.split('/')[1];
      useAsset(await assets.addLocal(f, f instanceof File && f.name ? f.name : `${name}.${ext}`));
    } catch (e) {
      reportError(e, 'เปิดรูปไม่สำเร็จ');
    }
  };
  function useAsset(a: StoredAsset) {
    setPhoto(a);
    setResult(null);
    outRef.current = null;
    imgRef.current = null;
    setAutoInfo(null);
    setAutoRunFor(null);
    loadImg(a.url, imgRef, (img) => autoSetup(a, img));
  }
  // เปิดจาก "ทำอะไรกับภาพนี้": ภาพและประเภทงานส่งมาให้แล้ว
  const initial = useApp((s) => s.dialogProps as { assetId?: string; kind?: Kind });
  useEffect(() => {
    if (initial.kind) set({ kind: initial.kind });
    forcedKind.current = { assetId: initial.assetId, kind: initial.kind };
    if (!initial.assetId) return;
    let alive = true;
    void assets
      .load(initial.assetId)
      .then((a) => alive && useAsset(a))
      .catch((e) => reportError(e, 'เปิดรูปไม่สำเร็จ'));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const choose = async () => {
    const [f] = await pickFile('image/png,image/jpeg,image/webp');
    await useFile(f);
  };
  // วางภาพจากคลิปบอร์ด (Ctrl+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith('image/'));
      if (!f || working) return;
      e.preventDefault();
      void useFile(f, 'ภาพจากคลิปบอร์ด');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });
  const [dragOver, setDragOver] = useState(false);
  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (!Array.from(e.dataTransfer.types).includes('Files')) return;
      e.preventDefault();
      setDragOver(true);
    },
    onDragLeave: () => setDragOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (!working) void useFile(e.dataTransfer.files[0]);
    },
  };

  const run = async () => {
    if (!photo || (scale <= 1 && !sharpenOnly) || overOutput) return;
    setWorking(sharpenOnly ? 'กำลังปรับชัดด้วย AI…' : method === 'ai' ? `กำลังขยายด้วย AI ×${scale}… (ภาพใหญ่อาจใช้เวลาหลายนาที)` : `กำลังขยาย ×${scale}…`);
    try {
      const ops = method === 'ai' ? [{ op: 'upscaleAi' as const, scale, strength, tune }] : [{ op: 'upscale' as const, factor: scale }];
      const a = await processAsset(photo.id, ops, `${photo.name.replace(/\.[^.]+$/, '')}-${sharpenOnly ? 'ปรับชัด' : `ขยาย×${scale}`}.png`);
      setResult({ asset: a, key });
      outRef.current = null;
      loadImg(a.url, outRef);
      setZoom('1:1');
    } catch (e) {
      reportError(e, 'ขยายภาพไม่สำเร็จ');
    } finally {
      setWorking(null);
    }
  };

  // โหมดอัตโนมัติ: ตั้งค่าเสร็จ (key ใหม่แล้ว) → ขยายครั้งเดียว · ภาพละเอียดพอแล้วไม่ต้องขยาย
  useEffect(() => {
    if (!autoRunFor || !photo || autoRunFor !== photo.id || working) return;
    setAutoRunFor(null);
    if (current || scale <= 1 || overOutput) return;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRunFor, photo, working, key]);

  // ----- ภาพเทียบก่อน/หลัง -----
  useEffect(() => {
    const cv = canvas.current;
    const img = imgRef.current;
    if (!cv || !img || !photo) return;
    const after = current ? outRef.current : null;
    const dpr = window.devicePixelRatio || 1;
    cv.width = VIEW * dpr;
    cv.height = VIEW * dpr;
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#E8ECF0';
    g.fillRect(0, 0, VIEW, VIEW);
    // ขนาดภาพผลลัพธ์ (พิกเซล) — ทั้งก่อน/หลังวาดในพิกัดเดียวกัน
    const OW = after ? after.naturalWidth : photo.width * scale;
    const OH = after ? after.naturalHeight : photo.height * scale;
    const k = zoom === 'fit' ? Math.min(VIEW / OW, VIEW / OH) : 1 / dpr; // 1:1 = 1 พิกเซลจอจริงต่อ 1 พิกเซลภาพ
    const dw = OW * k;
    const dh = OH * k;
    const ox = dw <= VIEW ? (VIEW - dw) / 2 : -(dw - VIEW) * pan.x;
    const oy = dh <= VIEW ? (VIEW - dh) / 2 : -(dh - VIEW) * pan.y;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    const sx = after ? VIEW * split : VIEW;
    g.save();
    g.beginPath();
    g.rect(0, 0, sx, VIEW);
    g.clip();
    g.drawImage(img, ox, oy, dw, dh);
    g.restore();
    if (after) {
      g.save();
      g.beginPath();
      g.rect(sx, 0, VIEW - sx, VIEW);
      g.clip();
      g.drawImage(after, ox, oy, dw, dh);
      g.restore();
      g.fillStyle = '#FFFFFF';
      g.fillRect(sx - 1, 0, 2, VIEW);
      g.font = '600 12px "Noto Sans Thai", sans-serif';
      const tag = (t: string, x: number) => {
        const w = g.measureText(t).width + 12;
        g.fillStyle = 'rgba(16,42,67,0.75)';
        g.fillRect(x, 8, w, 20);
        g.fillStyle = '#FFFFFF';
        g.fillText(t, x + 6, 22);
        return w;
      };
      tag('ก่อน', 8);
      const t = method === 'ai' ? `AI ${Math.round(strength * 100)}%` : 'Lanczos';
      tag(t, VIEW - g.measureText(t).width - 20);
    }
  });

  const drag = useRef<{ x: number; y: number; pan: { x: number; y: number }; mode: 'pan' | 'split' } | null>(null);
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const nearSplit = current && Math.abs(e.clientX - r.left - VIEW * split) < 12;
    drag.current = { x: e.clientX, y: e.clientY, pan, mode: nearSplit || zoom === 'fit' ? 'split' : 'pan' };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (drag.current.mode === 'split' && current) setSplit(Math.min(1, Math.max(0, (e.clientX - r.left) / VIEW)));
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (d.mode === 'split') {
      if (current) setSplit(Math.min(1, Math.max(0, (e.clientX - r.left) / VIEW)));
      return;
    }
    const after = outRef.current;
    const dpr = window.devicePixelRatio || 1;
    const OW = (after?.naturalWidth ?? (photo?.width ?? 1) * scale) / dpr;
    const OH = (after?.naturalHeight ?? (photo?.height ?? 1) * scale) / dpr;
    setPan({
      x: Math.min(1, Math.max(0, d.pan.x - (e.clientX - d.x) / Math.max(1, OW - VIEW))),
      y: Math.min(1, Math.max(0, d.pan.y - (e.clientY - d.y) / Math.max(1, OH - VIEW))),
    });
  };
  const onUp = () => (drag.current = null);

  const create = () => {
    if (!photo) return;
    // ปรับชัดแล้วใช้ภาพที่ปรับ · ไม่ได้ปรับและไม่ต้องขยาย ใช้ภาพเดิม
    const src = current ?? (scale > 1 ? null : photo);
    if (!src) return;
    const base = photo.name.replace(/\.[^.]+$/, '') || 'ภาพขยาย';
    try {
      let doc: ReturnType<typeof buildUpscaledPrintDocument>;
      if (byFactor || !plan) {
        const W = Math.round((src.width / dpi) * 25.4 * 10) / 10;
        const H = Math.round((src.height / dpi) * 25.4 * 10) / 10;
        doc = buildUpscaledPrintDocument({ name: base, src: `asset:${src.id}`, naturalWidth: src.width, naturalHeight: src.height, paperWidthMm: W, paperHeightMm: H, dpi, fit: 'contain', preserveOriginal: preserve });
      } else {
        doc = buildUpscaledPrintDocument({
          name: `${base} ${sizeLabel ?? ''}`.trim(),
          src: `asset:${src.id}`,
          naturalWidth: src.width,
          naturalHeight: src.height,
          paperWidthMm: plan.paperWidthMm,
          paperHeightMm: plan.paperHeightMm,
          dpi,
          fit,
          preserveOriginal: preserve,
        });
      }
      const tab = openTab(doc);
      const imgId = doc.layers.find((l) => l.type === 'image')?.id;
      if (imgId) tab.controller.pendingSelect = [imgId];
      close();
      if (next === 'text' && imgId) useApp.getState().openDialog('textReplace', { layerId: imgId });
      else if (next === 'diecut' && imgId) useApp.getState().openDialog('diecut', { layerId: imgId });
      else if (next === 'logo' && logo) {
        const f = logo;
        // รอให้แท็บใหม่พร้อมก่อนวางโลโก้
        setTimeout(() => {
          void assets
            .addLocal(f, f.name)
            .then((a) => tab.controller.addImage(a, 'logo'))
            .then(() => useApp.getState().toast('info', 'วางโลโก้ใหม่แล้ว — ลากไปวางทับตำแหน่งโลโก้เดิม (ถ้าต้องลบโลโก้เดิม ใช้ "แทนข้อความในภาพ" แบบทับด้วยกล่องสีพื้น หรือ AI แก้บางส่วน)'))
            .catch((e) => reportError(e, 'วางโลโก้ไม่สำเร็จ'));
        }, 300);
      } else if (next === 'clean') useApp.getState().toast('info', 'เลือกภาพไว้แล้ว — ใช้หัวข้อ "AI แก้ไขภาพ" ในแถบคุณสมบัติ ระบายจุดที่จะลบ (ต้องตั้งค่า Image Provider ที่เซิร์ฟเวอร์ · มีค่าใช้จ่าย)');
      else if (next === 'color') useApp.getState().toast('info', 'เลือกภาพไว้แล้ว — ปรับในหัวข้อ "ปรับแสงและสี" ในแถบคุณสมบัติ (แก้กลับได้)');
    } catch (e) {
      reportError(e);
    }
  };

  const needRun = !!photo && scale > 1 && !current;
  const footerText =
    working ??
    (!photo
      ? 'เลือกรูปที่ต้องการขยาย'
      : overOutput
        ? 'ภาพหลังขยายใหญ่เกินไป — ลดขนาดงานหรือ DPI'
        : current
          ? `${scale > 1 ? 'ขยายแล้ว' : 'ปรับชัดแล้ว'} ${current.width}×${current.height} px — ลากเส้นกลางภาพเพื่อเทียบก่อน/หลัง`
          : scale <= 1
            ? sharpenOnly
              ? 'ละเอียดพอแล้ว — สร้างงานได้เลย หรือกด "ปรับชัด" ถ้าภาพเบลอ/แตก'
              : 'ภาพละเอียดพอสำหรับขนาดนี้แล้ว — สร้างงานได้เลยโดยไม่ต้องขยาย'
            : 'กด "ขยายภาพ" แล้วตรวจผลก่อนสร้างงาน');

  return (
    <Modal
      title="ขยายภาพเพื่อพิมพ์"
      onClose={close}
      width={940}
      footer={
        <>
          <span className="muted small">{footerText}</span>
          <span className="spacer" />
          <button className="btn" onClick={close}>
            ยกเลิก
          </button>
          <button className="btn" disabled={!photo || (scale <= 1 && !sharpenOnly) || overOutput || !!working || !!current} onClick={() => void run()}>
            {sharpenOnly ? 'ปรับชัด (ไม่ขยาย)' : 'ขยายภาพ'}
          </button>
          <button className="btn primary" disabled={!photo || !!working || needRun} onClick={create}>
            สร้างงานพิมพ์
          </button>
        </>
      }
    >
      <div className="idphoto upscale">
        <div className={`idphoto-crop${dragOver ? ' drag-over' : ''}`} {...dropProps}>
          {photo ? (
            <>
              <canvas
                ref={canvas}
                style={{ width: VIEW, height: VIEW, cursor: current ? (zoom === '1:1' ? 'grab' : 'ew-resize') : 'default', touchAction: 'none' }}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                aria-label="ภาพเทียบก่อนและหลังขยาย"
              />
              <div className="row">
                <div className="seg">
                  <button className={zoom === 'fit' ? 'on' : ''} onClick={() => setZoom('fit')}>
                    ทั้งภาพ
                  </button>
                  <button className={zoom === '1:1' ? 'on' : ''} onClick={() => setZoom('1:1')}>
                    ขนาดจริง 100%
                  </button>
                </div>
                <button className="btn" onClick={() => void choose()}>
                  เปลี่ยนรูป
                </button>
              </div>
              {current && (
                <Field label="เส้นแบ่งก่อน/หลัง">
                  <input type="range" min={0} max={100} value={Math.round(split * 100)} onChange={(e) => setSplit(Number(e.target.value) / 100)} />
                </Field>
              )}
              <p className="muted small">{zoom === '1:1' ? 'ขนาดจริง: ลากเพื่อเลื่อนดูส่วนอื่น (ลากที่เส้นแบ่งเพื่อเทียบ)' : 'ทั้งภาพ: ลากซ้าย-ขวาเพื่อเลื่อนเส้นแบ่ง'} — {sign ? 'ดูที่ตัวหนังสือและขอบโลโก้ก่อนพิมพ์เสมอ' : 'ดูที่ใบหน้า/ดวงตาก่อนพิมพ์เสมอ'}</p>
            </>
          ) : (
            <div className="idphoto-empty">
              <button className="btn primary" onClick={() => void choose()}>
                เลือกรูป
              </button>
              <b>หรือลากภาพมาวาง · วางจากคลิปบอร์ดด้วย Ctrl+V</b>
              <p className="muted small">JPG, PNG, WebP ไม่เกิน {MAX_FILE_MB} MB</p>
              <button
                className="btn"
                title="ตั้งค่าครั้งเดียว ขยาย/ปรับชัดทุกภาพในเครื่อง แล้วบันทึกลงโฟลเดอร์ (แอปเดสก์ท็อป) หรือดาวน์โหลด ZIP (เว็บ)"
                onClick={() => useApp.getState().openDialog('batch', { preset: { enlarge: 'x2', aiStrength: strength } })}
              >
                มีหลายภาพ? ขยายหลายภาพพร้อมกัน
              </button>
              <p className="muted small">
                {sign ? 'ภาพ/โลโก้/ป้ายเก่าความละเอียดต่ำ เช่น ภาพจากไลน์ ภาพถ่ายป้ายเดิม ไฟล์ JPG ที่แตก' : 'รูปความละเอียดต่ำที่ต้องการพิมพ์ใหญ่ เช่น รูปจากมือถือ/ไลน์ รูปสแกนเก่า'}
              </p>
            </div>
          )}
        </div>

        <div className="idphoto-side">
          <div className={`auto-box${cfg.auto ? ' on' : ''}`}>
            <label className="check">
              <input
                type="checkbox"
                checked={cfg.auto}
                onChange={(e) => {
                  set({ auto: e.target.checked });
                  if (e.target.checked && photo && imgRef.current && !working) autoSetup(photo, imgRef.current);
                }}
              />
              <b>อัตโนมัติ</b>
              <span className="muted small">— เลือกรูปแล้วระบบดูภาพ ตั้งค่า และขยายให้ทันที</span>
            </label>
            {cfg.auto && autoInfo && photo && autoInfo.photoId === photo.id && (
              <ul className="auto-reasons">
                {autoInfo.r.reasons.map((t) => (
                  <li key={t}>{t}</li>
                ))}
                <li>ความแรง AI {Math.round(autoInfo.r.strength * 100)}%</li>
              </ul>
            )}
            {cfg.auto && <p className="muted small">วิเคราะห์ในเครื่อง ไม่ส่งรูปออกไป · ตั้งไม่ตรงใจ เปลี่ยนประเภทงาน/ตัวเลือกด้านล่างแล้วกด "ขยายภาพ" ใหม่</p>}
          </div>
          <Field label="ประเภทงาน">
            <div className="seg pills">
              <button className={!sign ? 'on' : ''} onClick={() => set({ kind: 'photo' })}>
                รูปถ่าย
              </button>
              <button className={sign ? 'on' : ''} onClick={() => set({ kind: 'sign' })}>
                ป้าย / กราฟิก
              </button>
            </div>
          </Field>
          {sign ? (
            <>
              <Field label="ขยายแบบไหน" hint={SIGN_MODES.find((m) => m.id === cfg.signMode)?.hint}>
                <div className="seg pills">
                  {SIGN_MODES.map((m) => (
                    <button key={m.id} className={cfg.signMode === m.id ? 'on' : ''} onClick={() => set({ signMode: m.id })}>
                      {m.label}
                    </button>
                  ))}
                </div>
              </Field>
              {cfg.signMode === 'size' && (
                <>
                  <Field label="ขนาดป้าย">
                    <select value={cfg.signSizeId} onChange={(e) => set({ signSizeId: e.target.value })}>
                      <option value="custom">กรอกขนาดเอง</option>
                      {SIGN_SIZES.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {cfg.signSizeId === 'custom' ? (
                    <>
                      <div className="sign-size">
                        <Field label="กว้าง">
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            inputMode="decimal"
                            aria-label="กว้าง"
                            value={cfg.signLock && cfg.signW <= 0 && paper ? Math.round((paper.widthMm / unitMm) * 100) / 100 : cfg.signW || ''}
                            onChange={(e) => set({ signW: Number(e.target.value) || 0, ...(cfg.signLock ? { signH: 0 } : {}) })}
                          />
                        </Field>
                        <span className="x">×</span>
                        <Field label="สูง">
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            inputMode="decimal"
                            aria-label="สูง"
                            value={cfg.signLock && cfg.signW > 0 && paper ? Math.round((paper.heightMm / unitMm) * 100) / 100 : cfg.signH || ''}
                            onChange={(e) => set({ signH: Number(e.target.value) || 0, ...(cfg.signLock ? { signW: 0 } : {}) })}
                          />
                        </Field>
                        <Field label="หน่วย">
                          <select value={cfg.signUnit} onChange={(e) => set({ signUnit: e.target.value as SignUnit, signW: 0, signH: 0 })}>
                            {SIGN_UNITS.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.label}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>
                      <label className="check">
                        <input type="checkbox" checked={cfg.signLock} onChange={(e) => set({ signLock: e.target.checked })} />
                        ล็อกสัดส่วนตามภาพ — กรอกด้านเดียวพอ (ไม่กรอกเลย ระบบขยาย ×4 ให้)
                      </label>
                    </>
                  ) : (
                    <Field label="การจัดภาพบนป้าย">
                      <div className="seg">
                        <button className={cfg.fit === 'cover' ? 'on' : ''} onClick={() => set({ fit: 'cover' })}>
                          เต็มป้าย (ครอปส่วนเกิน)
                        </button>
                        <button className={cfg.fit === 'contain' ? 'on' : ''} onClick={() => set({ fit: 'contain' })}>
                          เห็นภาพครบ
                        </button>
                      </div>
                    </Field>
                  )}
                </>
              )}
              {cfg.signMode === 'custom' && (
                <Field label="ตัวคูณ (เท่า)">
                  <NumberInput value={cfg.signMult} min={1.1} max={AI_UPSCALE_MAX_TOTAL} step={0.1} onChange={(v) => set({ signMult: v })} />
                </Field>
              )}
              {cfg.signMode !== 'sharpen' && (
                <Field label={`ความละเอียด ${dpi} DPI`}>
                  <div className="dpi-cards">
                    {SIGN_DPI_PRESETS.map((d) => (
                      <button key={d.dpi} className={cfg.signDpi === d.dpi ? 'on' : ''} onClick={() => set({ signDpi: d.dpi })}>
                        <b>{d.dpi} DPI</b>
                        <small>{d.use}</small>
                      </button>
                    ))}
                  </div>
                </Field>
              )}
            </>
          ) : (
            <>
              <Field label="ขนาดพิมพ์">
                <select value={cfg.sizeId} onChange={(e) => set({ sizeId: e.target.value })}>
                  {PRINT_PHOTO_SIZES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                  <option value="custom">กำหนดเอง (มม.)</option>
                  <option value="factor">ขยายตามอัตรา (×1.5 – ×4)</option>
                </select>
              </Field>
              {cfg.sizeId === 'custom' && (
                <div className="grid2">
                  <Field label="กว้าง (มม.)">
                    <NumberInput value={cfg.wMm} min={10} max={5000} onChange={(v) => set({ wMm: v })} />
                  </Field>
                  <Field label="สูง (มม.)">
                    <NumberInput value={cfg.hMm} min={10} max={5000} onChange={(v) => set({ hMm: v })} />
                  </Field>
                </div>
              )}
              {byFactor ? (
                <Field label="อัตราขยาย">
                  <div className="seg">
                    {[1.5, 2, 3, 4].map((f) => (
                      <button key={f} className={cfg.factor === f ? 'on' : ''} onClick={() => set({ factor: f })}>
                        ×{f}
                      </button>
                    ))}
                  </div>
                </Field>
              ) : (
                <Field label="การจัดภาพบนกระดาษ">
                  <div className="seg">
                    <button className={cfg.fit === 'cover' ? 'on' : ''} onClick={() => set({ fit: 'cover' })}>
                      เต็มกระดาษ (ครอปส่วนเกิน)
                    </button>
                    <button className={cfg.fit === 'contain' ? 'on' : ''} onClick={() => set({ fit: 'contain' })}>
                      เห็นภาพครบ
                    </button>
                  </div>
                </Field>
              )}
              <Field label="ความละเอียดงานพิมพ์">
                <div className="seg">
                  {[150, 200, 300].map((d) => (
                    <button key={d} className={cfg.dpi === d ? 'on' : ''} onClick={() => set({ dpi: d })}>
                      {d} DPI
                    </button>
                  ))}
                </div>
              </Field>
            </>
          )}

          <div className="next-step">
            <div className="row">
              <b>สั่งแก้ภาพต่อ</b>
              <span className="muted small">(ไม่เลือกก็ได้)</span>
            </div>
            <p className="muted small">ภาพแตก เบลอ รอย JPEG ระบบแก้ให้ตอนขยายอยู่แล้ว — ถ้าต้องแก้อย่างอื่น เลือกไว้ แล้วหลังกด "สร้างงานพิมพ์" ระบบเปิดเครื่องมือนั้นให้ทันที</p>
            <div className="chips">
              {NEXT_STEPS.map((n) => (
                <button key={n.id} className={`chip${next === n.id ? ' on' : ''}`} title={n.hint} onClick={() => setNext(next === n.id ? 'none' : n.id)}>
                  {n.label}
                </button>
              ))}
            </div>
            {next !== 'none' && <p className="muted small">{NEXT_STEPS.find((n) => n.id === next)?.hint}</p>}
            {next === 'logo' && (
              <button
                className="attach"
                onClick={() =>
                  void pickFile('image/png,image/jpeg,image/webp,image/svg+xml').then(([f]) => {
                    if (f) setLogo(f);
                  })
                }
              >
                {logo ? `โลโก้ใหม่: ${logo.name} (คลิกเพื่อเปลี่ยน)` : '＋ แนบโลโก้ใหม่ (PNG พื้นโปร่งใส หรือ SVG)'}
              </button>
            )}
          </div>

          {photo && out && (
            <div className="upscale-plan">
              <div>
                รูปเดิม {photo.width}×{photo.height} px{plan && <> · บนกระดาษได้ {Math.round(plan.dpiBefore)} DPI</>}
              </div>
              <div>
                {scale > 1 ? (
                  <>
                    ขยาย <b>×{scale}</b> → {out.width}×{out.height} px{plan && <> ≈ {Math.round(plan.dpiAfter)} DPI</>}
                  </>
                ) : signSharpen ? (
                  'ปรับชัดโดยไม่เปลี่ยนขนาด'
                ) : sharpenOnly ? (
                  'ไม่ต้องขยาย — ละเอียดพอแล้ว (ใช้ "ปรับชัด" ได้ถ้าภาพเบลอ/แตก)'
                ) : (
                  'ไม่ต้องขยาย — ละเอียดพอแล้ว'
                )}
              </div>
              {method === 'ai' && scale > AI_UPSCALE_MAX_SCALE && <div className="muted small">เกิน ×{AI_UPSCALE_MAX_SCALE}: AI ขยาย ×{AI_UPSCALE_MAX_SCALE} แล้วขยายต่อแบบคำนวณ (ไม่เติมรายละเอียดเพิ่ม)</div>}
              {plan && plan.scaleNeeded > maxScale && (
                <div className="warn-text">
                  ภาพเล็กมากสำหรับขนาดนี้: ขยายสูงสุด ×{maxScale} ได้ประมาณ {Math.round(plan.dpiAfter)} DPI (ต้องการ {dpi}) — ดูใกล้จะไม่คม {sign ? 'แนะนำหาไฟล์ต้นฉบับ หรือทำโลโก้/ข้อความใหม่' : 'แนะนำพิมพ์เล็กลง'}
                </div>
              )}
              {overOutput && out && (
                <div className="warn-text">
                  ภาพหลังขยาย {Math.round((out.width * out.height) / 1e6)} ล้านพิกเซล เกินที่ระบบรับได้ ({AI_UPSCALE_MAX_OUTPUT_MP} ล้านพิกเซล) — ลด DPI หรือลดขนาดงาน
                </div>
              )}
            </div>
          )}

          {cfg.auto && !showAdvanced && (
            <button className="btn link" onClick={() => setShowAdvanced(true)}>
              ปรับละเอียดเอง (วิธีขยาย · รักษาใบหน้า · ความแรง AI · เก็บรายละเอียด) ▾
            </button>
          )}
          {(!cfg.auto || showAdvanced) && (
          <>
          {!signSharpen && (
          <Field label="วิธีขยาย">
            <div className="seg pills">
              <button className={method === 'ai' ? 'on' : ''} disabled={tooBigForAi} onClick={() => set({ method: 'ai' })}>
                AI (แนะนำ)
              </button>
              <button className={method === 'lanczos' ? 'on' : ''} onClick={() => set({ method: 'lanczos' })}>
                คำนวณ (Lanczos)
              </button>
            </div>
          </Field>
          )}
          {tooBigForAi && <p className="muted small">ภาพเกิน {AI_MAX_MP} ล้านพิกเซล ใช้การขยายแบบคำนวณ (ภาพขนาดนี้มักละเอียดพอแล้ว)</p>}
          {method === 'ai' && (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={preserve}
                  onChange={(e) => {
                    const on = e.target.checked;
                    if (sign) set({ signPreserve: on, signStrength: on ? Math.min(cfg.signStrength, maxUpscaleStrength(true)) : 1 });
                    else set({ preserve: on, strength: Math.min(cfg.strength, maxUpscaleStrength(on)) || defaultUpscaleStrength(on) });
                  }}
                />
                {sign ? 'มีรูปบุคคลในป้าย (เช่น ป้ายงานศพ/งานบวช)' : 'ภาพบุคคล'} — รักษาใบหน้าเดิม (จำกัดความแรง AI ไม่เกิน {Math.round(maxUpscaleStrength(true) * 100)}%)
              </label>
              <Field
                label={`ความแรง AI: ${Math.round(strength * 100)}%`}
                hint={sign ? 'งานป้าย/โลโก้ใช้ 100% ได้ — สีพื้นเรียบ ขอบคม รอยแตก JPEG หายไป' : 'ต่ำ = ใกล้ภาพเดิม (นุ่ม) · สูง = คมขึ้น แต่ AI เติมรายละเอียดเอง (ผิวเนียน/ขอบตาชัดขึ้น)'}
              >
                <input
                  type="range"
                  min={0}
                  max={Math.round(maxUpscaleStrength(preserve) * 100)}
                  value={Math.round(strength * 100)}
                  onChange={(e) => set(sign ? { signStrength: Number(e.target.value) / 100 } : { strength: Number(e.target.value) / 100 })}
                />
              </Field>
              <Field label="เก็บรายละเอียด" hint="ทำในเครื่องทั้งหมด ไม่ส่งรูปออกไป · เปลี่ยนแล้วกดขยายใหม่เพื่อเทียบ">
                <div className="tune-grid">
                  {UPSCALE_TUNE_OPTIONS.map((o) => {
                    const lockedOff = o.id === 'graphic' && preserve;
                    return (
                      <label key={o.id} className={`check tune ${tune[o.id] ? 'on' : ''}`} title={lockedOff ? 'ปิดอัตโนมัติเมื่อติ๊ก "รักษาใบหน้าเดิม" — ขอบใบหน้าอาจถูกบีบสี' : o.hint}>
                        <input type="checkbox" checked={!!tune[o.id]} disabled={lockedOff} onChange={(e) => setTune({ [o.id]: e.target.checked })} />
                        <span>{o.label}</span>
                      </label>
                    );
                  })}
                </div>
              </Field>
              {sign && (
                <p className="warn-text small">
                  ตัวหนังสือเล็กที่อ่านไม่ออกในภาพเดิม AI อาจเดาเป็นตัวอื่น — หลังสร้างงาน เลือกรูปแล้วกด "Aa แทนข้อความในภาพด้วยตัวอักษรจริง" ระบบอ่านข้อความให้ ตรวจแล้ววางเป็นตัวอักษรจริง คมทุกขนาดและถูกต้องทุกตัว
                </p>
              )}
              <p className="muted small">AI (Real-ESRGAN) รันในเครื่อง/เซิร์ฟเวอร์ของร้าน ไม่ส่งรูปออกภายนอก ไม่มีค่าใช้จ่าย · ครั้งแรกดาวน์โหลดโมเดล ~5 MB</p>
            </>
          )}
          {method === 'lanczos' && <p className="muted small">ขยายแบบคำนวณ ไม่สร้างรายละเอียดใหม่ ใบหน้าไม่เปลี่ยน แต่ภาพจะนุ่ม/เบลอเมื่อขยายมาก</p>}
          </>
          )}
        </div>
      </div>
    </Modal>
  );
}
