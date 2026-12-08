import { useEffect, useRef, useState } from 'react';
import {
  SIGN_REMOVE_TEXT_PROMPT,
  averageColor,
  buildLayeredSignDocument,
  detectTextBoxesByDiff,
  fallbackTextColors,
  guessTextColors,
  matchTextRegions,
  signElementPrompt,
  type DesignTextRegion,
  type LayeredTextInput,
  type TextPlacement,
} from '@natta/shared';
import { useApp, reportError } from '../store/app';
import { assets } from '../lib/assets';
import { pickFile } from '../lib/platform';
import { copyText, readClipboardImage } from '../lib/clipboard';
import { analyzeImageText, ensureServerAsset, processAsset } from '../lib/imagetools';
import { api } from '../lib/api';
import { measureEm } from '../lib/measure';
import { toLabBlob } from '../photolab/labdata';

/**
 * 04 (แบบแยกเลเยอร์): ภาพจาก ChatGPT ที่มีตัวอักษร = ต้นแบบ
 * → ฉากหลังไม่มีตัวอักษร (ให้ ChatGPT ลบ หรือลบในเครื่องบนพื้นเรียบ)
 * → OCR ในเครื่องหาตำแหน่งข้อความ → ข้อความจริงของลูกค้าวางตรงตำแหน่งเดิม สีและเส้นขอบเดาจากภาพ
 * → องค์ประกอบ (ภาพเดี่ยวบนพื้นขาว ตัดพื้นในเครื่อง) → เปิดในหน้าออกแบบ แก้ได้ทุกชั้น
 */

export interface SplitImage {
  blob: Blob;
  name: string;
  url: string;
  width: number;
  height: number;
}

export type PasteHandler = ((files: File[]) => void) | null;

const FONTS: Array<{ family: string; weight: number; label: string }> = [
  { family: 'Kanit', weight: 800, label: 'Kanit หนาพิเศษ (ป้ายร้าน)' },
  { family: 'Kanit', weight: 600, label: 'Kanit หนา' },
  { family: 'Mitr', weight: 600, label: 'Mitr หนา (กลมมน)' },
  { family: 'Prompt', weight: 700, label: 'Prompt หนา' },
  { family: 'Chakra Petch', weight: 700, label: 'Chakra Petch (เหลี่ยม)' },
  { family: 'Sarabun', weight: 700, label: 'Sarabun หนา (ทางการ)' },
];

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/** ภาพทั้งภาพย่อเป็น w×h (RGBA) */
function rgbaOf(img: HTMLImageElement, w: number, h: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

/** อ่านพิกเซลในกรอบ (ย่อเหลือไม่เกิน 600 px ด้านยาว เพื่อความเร็ว แต่ยังเห็นเส้นขอบ) */
function pixelsOf(img: HTMLImageElement, r: { x: number; y: number; width: number; height: number }) {
  const k = Math.min(1, 600 / Math.max(r.width, r.height));
  const w = Math.max(1, Math.round(r.width * k));
  const h = Math.max(1, Math.round(r.height * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, r.x, r.y, r.width, r.height, 0, 0, w, h);
  return { data: g.getImageData(0, 0, w, h).data, w, h };
}

export function SignLayerSplit(props: {
  draft: SplitImage;
  lines: string[];
  jobName: string;
  jobType: string;
  widthMm: number;
  heightMm: number;
  dpi: number;
  pasteRef: React.MutableRefObject<PasteHandler>;
  /** ฉากหลังที่ AI ของร้านลบตัวอักษรให้แล้ว */
  autoClean?: SplitImage | null;
  /** เซิร์ฟเวอร์มี Image Provider → มีปุ่มให้ AI ลบตัวอักษร */
  canAiClean?: boolean;
  /** id ภาพต้นแบบบนเซิร์ฟเวอร์ (ถ้า AI ของร้านสร้าง) */
  draftAssetId?: string | null;
  onDone: () => void;
}) {
  const toast = useApp((s) => s.toast);
  const [clean, setClean] = useState<SplitImage | null>(null);
  const [bgMode, setBgMode] = useState<'chatgpt' | 'local'>('chatgpt');
  const [elements, setElements] = useState<SplitImage[]>([]);
  const [cutWhite, setCutWhite] = useState(true);
  const [subject, setSubject] = useState('');
  const [font, setFont] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const urls = useRef(new Set<string>());
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => () => void (props.pasteRef.current = null), [props.pasteRef]);
  useEffect(() => {
    if (props.autoClean) {
      setClean(props.autoClean);
      setBgMode('chatgpt');
    }
  }, [props.autoClean]);

  const aiClean = async () => {
    setBusy('AI กำลังลบตัวอักษรเพื่อทำฉากหลัง…');
    try {
      let id = props.draftAssetId ?? null;
      if (!id) {
        const local = await assets.addLocal(props.draft.blob, props.draft.name);
        id = await ensureServerAsset(local.id);
      }
      const c = await assets.load((await api.aiRemoveText(id)).id);
      setClean({ blob: c.blob, name: 'ฉากหลัง-AI.png', url: c.url, width: c.width, height: c.height });
      setBgMode('chatgpt');
      toast('success', 'ได้ฉากหลังไม่มีตัวอักษรแล้ว');
    } catch (e) {
      reportError(e, 'AI ลบตัวอักษรไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const toImage = async (f: File): Promise<SplitImage> => {
    const { blob, name } = await toLabBlob(f);
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    const img = await loadImage(url);
    return { blob, name, url, width: img.naturalWidth, height: img.naturalHeight };
  };
  const setCleanFile = async (f: File) => {
    try {
      const im = await toImage(f);
      setClean(im);
      setBgMode('chatgpt');
      const dr = props.draft.width / props.draft.height;
      if (Math.abs(im.width / im.height - dr) / dr > 0.03) toast('warning', 'สัดส่วนภาพฉากหลังไม่เท่าภาพต้นแบบ — ตำแหน่งตัวอักษรอาจเลื่อน ให้ ChatGPT ทำขนาดเดิม');
    } catch (e) {
      reportError(e, 'เปิดภาพฉากหลังไม่ได้');
    }
  };
  const addElementFiles = async (files: File[]) => {
    const add: SplitImage[] = [];
    for (const f of files.slice(0, Math.max(0, 8 - elements.length))) {
      try {
        add.push(await toImage(f));
      } catch (e) {
        reportError(e, `เปิดไฟล์ ${f.name} ไม่ได้`);
      }
    }
    setElements((es) => [...es, ...add]);
  };
  const hover = (h: PasteHandler) => ({
    onMouseEnter: () => (props.pasteRef.current = h),
    onMouseLeave: () => (props.pasteRef.current = null),
  });
  const pasteInto = async (fn: (f: File) => Promise<void> | void) => {
    try {
      const f = await readClipboardImage();
      if (!f) return toast('info', 'ไม่พบภาพในคลิปบอร์ด — ใน ChatGPT คลิกขวาที่ภาพ > คัดลอกรูปภาพ ก่อน');
      await fn(f);
    } catch {
      toast('info', 'เบราว์เซอร์ไม่อนุญาตให้อ่านคลิปบอร์ด — ชี้เมาส์ที่ช่องแล้วกด Ctrl+V หรือลากไฟล์มาวาง');
    }
  };
  const copy = async (t: string, what: string) => {
    const ok = await copyText(t);
    toast(ok ? 'success' : 'warning', ok ? `คัดลอก${what}แล้ว — วางใน ChatGPT ต่อจากภาพเดิม` : 'คัดลอกไม่ได้');
  };

  const run = async () => {
    setBusy('กำลังหาตำแหน่งตัวอักษรในภาพต้นแบบ… (ครั้งแรกดาวน์โหลดข้อมูลภาษา ~5 MB)');
    try {
      const draftAsset = await assets.addLocal(props.draft.blob, props.draft.name);
      const img = await loadImage(props.draft.url);
      const useClean = bgMode === 'chatgpt' && clean;
      const cleanImg = useClean ? await loadImage(clean.url) : null;
      let ocr: DesignTextRegion[] = [];
      let ocrError: string | null = null;
      try {
        const rs = await analyzeImageText(draftAsset.id);
        ocr = rs.map((x) => ({ ink: x.ink ?? x.rect, text: x.text, confidence: x.confidence, textColor: x.textColor, backgroundColor: x.backgroundColor }));
      } catch (e) {
        ocrError = (e as Error).message;
      }
      let regions = ocr;
      if (cleanImg) {
        // มีภาพฉากหลัง → หาตัวอักษรจากความต่างของสองภาพ (แม่นกว่า OCR กับตัวอักษรป้าย) แล้วใช้ OCR ช่วยจับคู่ข้อความ
        const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * k));
        const h = Math.max(1, Math.round(img.naturalHeight * k));
        const a = rgbaOf(img, w, h);
        const b = rgbaOf(cleanImg, w, h);
        const boxes = detectTextBoxesByDiff(a, b, w, h).map((r) => ({ x: r.x / k, y: r.y / k, width: r.width / k, height: r.height / k }));
        const sx = cleanImg.naturalWidth / img.naturalWidth;
        const sy = cleanImg.naturalHeight / img.naturalHeight;
        regions = boxes.map((ink) => {
          const inside = ocr.filter((o) => {
            const cx = o.ink.x + o.ink.width / 2;
            const cy = o.ink.y + o.ink.height / 2;
            return cx >= ink.x && cx <= ink.x + ink.width && cy >= ink.y && cy <= ink.y + ink.height;
          });
          const bgPx = pixelsOf(cleanImg, { x: ink.x * sx, y: ink.y * sy, width: ink.width * sx, height: ink.height * sy });
          return { ink, text: inside.map((o) => o.text).join(' '), confidence: inside[0]?.confidence ?? 0, textColor: '', backgroundColor: averageColor(bgPx.data) };
        });
        if (!regions.length) regions = ocr;
      }
      const placements = matchTextRegions(regions, props.lines, props.draft.height);
      setBusy('กำลังอ่านสีตัวอักษรและเส้นขอบ…');
      const f = FONTS[font]!;
      const texts: LayeredTextInput[] = [];
      for (const p of placements) {
        let colors = fallbackTextColors(p.textColor || null, p.backgroundColor);
        if (p.ink && p.backgroundColor) {
          const px = pixelsOf(img, p.ink);
          const g = guessTextColors(px.data, px.w, px.h, p.backgroundColor);
          colors = g.strokes.length ? g : { fill: g.fill, strokes: fallbackTextColors(g.fill, p.backgroundColor).strokes };
        }
        texts.push({ placement: p, colors, fontFamily: f.family, fontWeight: f.weight, measure: await measureEm(p.text, f.family, f.weight, 1.2) });
      }

      let bgSrc: { src: string; naturalWidth: number; naturalHeight: number };
      if (useClean) {
        const a = await assets.addLocal(clean.blob, clean.name);
        bgSrc = { src: `asset:${a.id}`, naturalWidth: a.width ?? clean.width, naturalHeight: a.height ?? clean.height };
      } else {
        const rects = placements.filter((p) => p.ink).map((p) => {
          const pad = p.ink!.height * 0.12;
          return { x: Math.max(0, p.ink!.x - pad), y: Math.max(0, p.ink!.y - pad), width: p.ink!.width + 2 * pad, height: p.ink!.height + 2 * pad };
        });
        if (!rects.length) throw new Error('ไม่พบตำแหน่งตัวอักษรให้ลบ — ใช้ ChatGPT ลบตัวอักษรแล้วแนบภาพฉากหลังแทน');
        setBusy('กำลังลบตัวอักษรเดิมในเครื่อง…');
        const a = await processAsset(draftAsset.id, [{ op: 'eraseRegions', rects }], `${props.draft.name}-ไม่มีตัวอักษร.png`);
        bgSrc = { src: `asset:${a.id}`, naturalWidth: a.width ?? props.draft.width, naturalHeight: a.height ?? props.draft.height };
      }

      const els: Array<{ src: string; naturalWidth: number; naturalHeight: number; name: string }> = [];
      for (const [i, el] of elements.entries()) {
        setBusy(`กำลังเตรียมองค์ประกอบ ${i + 1}/${elements.length}…`);
        let a = await assets.addLocal(el.blob, el.name);
        if (cutWhite) {
          try {
            a = await processAsset(a.id, [{ op: 'removeBackgroundColor', tolerance: 40, feather: 1 }], `${el.name}-ตัดพื้น.png`);
          } catch (e) {
            toast('warning', `ตัดพื้นองค์ประกอบ ${i + 1} ไม่ได้ (${(e as Error).message}) — ใส่ภาพเดิมไว้ก่อน`);
          }
        }
        els.push({ src: `asset:${a.id}`, naturalWidth: a.width ?? el.width, naturalHeight: a.height ?? el.height, name: el.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 20) || `ชิ้นที่ ${i + 1}` });
      }

      const doc = buildLayeredSignDocument({
        name: props.jobName,
        jobType: props.jobType,
        widthMm: props.widthMm,
        heightMm: props.heightMm,
        dpi: props.dpi,
        background: bgSrc,
        draft: { src: `asset:${draftAsset.id}`, naturalWidth: draftAsset.width ?? props.draft.width, naturalHeight: draftAsset.height ?? props.draft.height },
        texts,
        elements: els,
      });
      useApp.getState().openTab(doc);
      const c = (s: TextPlacement['status']) => placements.filter((p) => p.status === s).length;
      if (ocrError && !cleanImg) toast('warning', `อ่านตำแหน่งตัวอักษรไม่ได้: ${ocrError} — วางข้อความไว้ด้านบนให้ลากเอง`);
      else if (c('ocr')) toast('warning', `ไม่ได้พิมพ์ข้อความในข้อ 02 — ใช้ข้อความที่ OCR อ่านได้ ${c('ocr')} บรรทัด ต้องตรวจทุกตัวอักษร`);
      else toast('success', `แยกเลเยอร์แล้ว: ตรงตำแหน่ง ${c('matched')} · เดาตำแหน่ง ${c('guessed')} · วางเอง ${c('placed')} บรรทัด — ภาพต้นแบบซ่อนไว้ในเลเยอร์ "ต้นแบบจาก AI" กดรูปตาเพื่อเทียบ`);
      props.onDone();
    } catch (e) {
      reportError(e, 'แยกเลเยอร์ไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="sls">
      <div className="sls-step">
        <b>ก. ฉากหลังที่ไม่มีตัวอักษร</b>
        <label className={`srs-radio${bgMode === 'chatgpt' ? ' on' : ''}`}>
          <input type="radio" name="sls-bg" checked={bgMode === 'chatgpt'} onChange={() => setBgMode('chatgpt')} />
          <span>
            <b>ให้ AI ลบตัวอักษร (แนะนำ ได้ภาพสะอาดที่สุด)</b>
            <small>{props.canAiClean ? 'กดให้ AI ของร้านทำ หรือคัดลอกคำสั่งไปพิมพ์ต่อในแชต ChatGPT เดิม แล้วนำภาพมาใส่ช่องนี้' : 'คัดลอกคำสั่งไปพิมพ์ต่อในแชตเดิมที่ได้ภาพนี้ แล้วนำภาพที่ได้มาใส่ช่องนี้'}</small>
          </span>
        </label>
        {bgMode === 'chatgpt' && (
          <div className="sls-row">
            <div className="sls-col">
              {props.canAiClean && (
                <button className="btn small primary" disabled={!!busy} onClick={() => void aiClean()}>
                  ✨ ให้ AI ลบตัวอักษร (ใช้เครดิต 1 ภาพ)
                </button>
              )}
              <button className="btn small" onClick={() => void copy(SIGN_REMOVE_TEXT_PROMPT, 'คำสั่งลบตัวอักษร')}>
                ⧉ คัดลอกคำสั่งลบตัวอักษร (ChatGPT ฟรี)
              </button>
            </div>
            <div
              className="sls-slot"
              {...hover((fs) => fs[0] && void setCleanFile(fs[0]))}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) void setCleanFile(f);
              }}
            >
              {clean ? (
                <>
                  <img src={clean.url} alt="ภาพฉากหลังไม่มีตัวอักษร" />
                  <button className="sls-x" title="เอาออก" onClick={() => setClean(null)}>
                    ✕
                  </button>
                </>
              ) : (
                <span>
                  วางภาพฉากหลัง (Ctrl+V ที่ช่องนี้)
                  <br />
                  <button className="linklike" onClick={() => void pickFile('image/png,image/jpeg,image/webp', false).then((f) => f[0] && setCleanFile(f[0]))}>
                    เลือกไฟล์
                  </button>{' '}
                  ·{' '}
                  <button className="linklike" onClick={() => void pasteInto(setCleanFile)}>
                    วางจากคลิปบอร์ด
                  </button>
                </span>
              )}
            </div>
          </div>
        )}
        <label className={`srs-radio${bgMode === 'local' ? ' on' : ''}`}>
          <input type="radio" name="sls-bg" checked={bgMode === 'local'} onChange={() => setBgMode('local')} />
          <span>
            <b>ลบตัวอักษรในเครื่อง (ไม่ต้องกลับไป ChatGPT)</b>
            <small>เหมาะกับตัวอักษรบนพื้นเรียบ/ไล่สี — ถ้าอยู่บนภาพอาหารหรือลวดลาย จะเห็นรอยเกลี่ย · ต้องใช้แอปเดสก์ท็อปหรือเข้าสู่ระบบ</small>
          </span>
        </label>
      </div>

      <div className="sls-step">
        <b>ข. องค์ประกอบแยกชิ้น (ไม่บังคับ)</b>
        <small className="muted">เช่น จานอาหาร สินค้า ตัวการ์ตูน — ให้ ChatGPT สร้างทีละชิ้นบนพื้นขาว แล้วโปรแกรมตัดพื้นให้ ลากย้าย/ย่อขยายได้อิสระ</small>
        <div className="sls-row">
          <input className="sls-input" lang="th" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="เช่น ข้าวมันไก่ 1 จาน มีแตงกวา" />
          <button className="btn small" onClick={() => void copy(signElementPrompt(subject), 'คำสั่งสร้างองค์ประกอบ')}>
            ⧉ คัดลอกคำสั่ง
          </button>
        </div>
        <div className="sls-els" {...hover((fs) => void addElementFiles(fs))} onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
          e.preventDefault();
          void addElementFiles(Array.from(e.dataTransfer.files));
        }}>
          {elements.map((el, i) => (
            <div key={el.url} className="sls-el">
              <img src={el.url} alt={`องค์ประกอบ ${i + 1}`} />
              <button className="sls-x" title="เอาออก" onClick={() => setElements((es) => es.filter((x) => x !== el))}>
                ✕
              </button>
            </div>
          ))}
          {elements.length < 8 && (
            <button className="sls-add" onClick={() => void pickFile('image/png,image/jpeg,image/webp', true).then((f) => (f.length ? addElementFiles(f) : undefined))}>
              + เพิ่มภาพ
              <small>หรือ Ctrl+V</small>
            </button>
          )}
        </div>
        {elements.length > 0 && (
          <label className="check">
            <input type="checkbox" checked={cutWhite} onChange={(e) => setCutWhite(e.target.checked)} /> ตัดพื้นขาวออก (ในเครื่อง ไม่ใช้ AI)
          </label>
        )}
      </div>

      <div className="sls-step">
        <b>ค. ตัวอักษรจริง</b>
        <small className="muted">
          {props.lines.length
            ? `ใช้ข้อความจากข้อ 02 จำนวน ${props.lines.length} บรรทัด (สะกดตามที่พิมพ์ทุกตัว) — โปรแกรมหาตำแหน่ง/ขนาด/สีจากภาพต้นแบบให้`
            : 'ยังไม่ได้พิมพ์ข้อความในข้อ 02 — จะใช้ข้อความที่อ่านได้จากภาพ (อาจผิด ต้องตรวจทุกตัว)'}
        </small>
        <select value={font} onChange={(e) => setFont(Number(e.target.value))} aria-label="ฟอนต์ตัวอักษร">
          {FONTS.map((f, i) => (
            <option key={f.label} value={i}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      <div className="srs-actions">
        <button className="btn primary" disabled={!!busy || (bgMode === 'chatgpt' && !clean)} onClick={() => void run()}>
          {busy ? 'กำลังทำ…' : 'แยกเลเยอร์ แล้วเปิดในหน้าออกแบบ'}
        </button>
      </div>
      {bgMode === 'chatgpt' && !clean && <div className="muted small">ใส่ภาพฉากหลังที่ไม่มีตัวอักษรก่อน หรือเลือก "ลบตัวอักษรในเครื่อง"</div>}
      {busy && <div className="muted small">{busy}</div>}
    </div>
  );
}
