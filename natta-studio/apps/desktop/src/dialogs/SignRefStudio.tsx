import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHATGPT_URL,
  SIGN_BRIEF_MAX_REFS,
  SIGN_JOB_TYPES,
  SIGN_REF_ROLES,
  SIGN_UNITS,
  buildSignDocumentFromImage,
  buildSignReferenceBrief,
  extractPalette,
  ratioLabel,
  signTextLines,
  type SignRefRole,
  type SignTextMode,
  type SignUnit,
} from '@natta/shared';
import { useApp, reportError } from '../store/app';
import { assets } from '../lib/assets';
import { downloadBlob, pickFile } from '../lib/platform';
import { copyText, imagesFromPaste, readClipboardImage } from '../lib/clipboard';
import { toLabBlob } from '../photolab/labdata';

/**
 * ออกแบบป้ายจากภาพอ้างอิง (ChatGPT Assisted) — ไม่ใช้ API Key / ไม่ใช้เครดิต AI ของระบบ
 * 01 รูปอ้างอิง (อ่านขนาด/สัดส่วน/สีเด่นในเครื่อง) → 02 ตั้งค่าบรีฟ (+ตรวจความพร้อมไฟล์พิมพ์) → 03 บรีฟ/Prompt/วิเคราะห์ → 04 นำภาพกลับมาเป็นงานขนาดจริง
 */

interface RefItem {
  id: string;
  name: string;
  blob: Blob;
  url: string;
  width: number;
  height: number;
  palette: string[];
  role: SignRefRole;
}

interface ResultImage {
  blob: Blob;
  name: string;
  url: string;
  width: number;
  height: number;
}

interface FormState {
  jobType: string;
  jobName: string;
  width: number;
  height: number;
  unit: SignUnit;
  dpi: number;
  tone: string;
  description: string;
  texts: string;
  textMode: SignTextMode;
  extra: string;
}

const KEY = 'natta.signbrief.v1';
const DPIS = [72, 100, 150, 200, 300];
const DEFAULT: FormState = { jobType: 'vinyl', jobName: '', width: 450, height: 200, unit: 'cm', dpi: 150, tone: '', description: '', texts: '', textMode: 'no-text', extra: '' };

function loadForm(seed?: string): FormState {
  let f = DEFAULT;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<FormState> | null;
    if (raw && typeof raw === 'object') {
      f = { ...DEFAULT };
      for (const k of Object.keys(DEFAULT) as Array<keyof FormState>) {
        const v = raw[k];
        if (typeof v === typeof DEFAULT[k]) (f as unknown as Record<string, unknown>)[k] = v;
      }
      if (!SIGN_JOB_TYPES.some((j) => j.id === f.jobType)) f.jobType = 'vinyl';
      if (!SIGN_UNITS.some((u) => u.id === f.unit)) f.unit = 'cm';
      if (f.textMode !== 'ai-text') f.textMode = 'no-text';
    }
  } catch {
    f = DEFAULT;
  }
  return seed ? { ...f, description: seed } : f;
}

async function imageSize(url: string): Promise<{ width: number; height: number; img: HTMLImageElement }> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return { width: img.naturalWidth, height: img.naturalHeight, img };
}

function paletteOf(img: HTMLImageElement): string[] {
  const s = 96 / Math.max(img.naturalWidth, img.naturalHeight);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * Math.min(1, s)));
  c.height = Math.max(1, Math.round(img.naturalHeight * Math.min(1, s)));
  const ctx = c.getContext('2d');
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return extractPalette(ctx.getImageData(0, 0, c.width, c.height).data, 5);
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
type Tab = 'brief' | 'prompt' | 'analyze';
const TAB_LABEL: Record<Tab, string> = { brief: 'บรีฟงาน', prompt: 'Prompt สำหรับ AI', analyze: 'วิเคราะห์จากรูป' };

export function SignRefStudio(props: { seedText?: string; onDone: () => void }) {
  const [form, setForm] = useState<FormState>(() => loadForm(props.seedText));
  const [refs, setRefs] = useState<RefItem[]>([]);
  const [tab, setTab] = useState<Tab>('brief');
  const [edited, setEdited] = useState<Partial<Record<Tab, string>>>({});
  const [drag, setDrag] = useState<'refs' | 'result' | null>(null);
  const [result, setResult] = useState<ResultImage | null>(null);
  const [addText, setAddText] = useState(form.textMode === 'no-text');
  const [busy, setBusy] = useState(false);
  const overResult = useRef(false);
  const toast = useApp((s) => s.toast);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(form));
    } catch {
      /* พื้นที่เต็ม — ไม่เป็นไร */
    }
  }, [form]);
  useEffect(() => setAddText(form.textMode === 'no-text'), [form.textMode]);
  // URL ของภาพ — คืนหน่วยความจำเมื่อปิด
  const urls = useRef(new Set<string>());
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setEdited({});
  };
  const job = SIGN_JOB_TYPES.find((j) => j.id === form.jobType) ?? SIGN_JOB_TYPES[0]!;
  const out = useMemo(
    () => buildSignReferenceBrief({ ...form, refs: refs.map((r) => ({ name: r.name, role: r.role, width: r.width, height: r.height, palette: r.palette })) }),
    [form, refs],
  );
  const r = out.readiness;
  const text = edited[tab] ?? out[tab];
  const lines = signTextLines(form.texts);

  const addRefs = async (files: File[]) => {
    const room = SIGN_BRIEF_MAX_REFS - refs.length;
    if (room <= 0) return toast('warning', `แนบรูปอ้างอิงได้สูงสุด ${SIGN_BRIEF_MAX_REFS} รูป`);
    setBusy(true);
    const add: RefItem[] = [];
    try {
      for (const f of files.slice(0, room)) {
        try {
          const { blob, name } = await toLabBlob(f);
          const url = URL.createObjectURL(blob);
          urls.current.add(url);
          const { width, height, img } = await imageSize(url);
          const first = refs.length + add.length === 0;
          add.push({ id: crypto.randomUUID(), name, blob, url, width, height, palette: paletteOf(img), role: first ? 'source' : 'style' });
        } catch (e) {
          reportError(e, `เปิดไฟล์ ${f.name} ไม่ได้`);
        }
      }
      if (files.length > room) toast('warning', `แนบได้อีก ${room} รูป — ข้ามไฟล์ที่เกิน`);
      setRefs((rs) => [...rs, ...add]);
      setEdited({});
    } finally {
      setBusy(false);
    }
  };

  const setResultFile = async (f: File) => {
    setBusy(true);
    try {
      const { blob, name } = await toLabBlob(f);
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      const { width, height } = await imageSize(url);
      setResult({ blob, name, url, width, height });
      toast('success', `แนบภาพผลลัพธ์แล้ว (${width.toLocaleString()} × ${height.toLocaleString()} px)`);
    } catch (e) {
      reportError(e, 'เปิดภาพผลลัพธ์ไม่ได้');
    } finally {
      setBusy(false);
    }
  };

  // วางภาพ (Ctrl+V): ชี้เมาส์ที่ช่อง 04 = ภาพผลลัพธ์, ที่อื่น = รูปอ้างอิง (ข้ามเมื่อพิมพ์ในช่องข้อความ)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = imagesFromPaste(e);
      if (!files.length) return;
      e.preventDefault();
      if (overResult.current) void setResultFile(files[0]!);
      else void addRefs(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const pasteResult = async () => {
    try {
      const f = await readClipboardImage();
      if (!f) return toast('info', 'ไม่พบภาพในคลิปบอร์ด — ใน ChatGPT คลิกขวาที่ภาพ > คัดลอกรูปภาพ ก่อน');
      await setResultFile(f);
    } catch {
      toast('info', 'เบราว์เซอร์ไม่อนุญาตให้อ่านคลิปบอร์ด — ชี้เมาส์ที่ช่องนี้แล้วกด Ctrl+V หรือลากไฟล์มาวาง');
    }
  };

  const copy = async () => {
    const ok = await copyText(text);
    toast(ok ? 'success' : 'warning', ok ? `คัดลอก${TAB_LABEL[tab]}แล้ว — วางใน ChatGPT แล้วแนบรูปอ้างอิงตามลำดับ` : 'คัดลอกไม่ได้ — เลือกข้อความแล้วกด Ctrl+C');
  };
  const downloadTxt = () => {
    // ชื่อไฟล์ภาษาอังกฤษ: บางเบราว์เซอร์เปลี่ยนชื่อไทยเป็น "download" · BOM ให้ Notepad เปิดภาษาไทยถูก
    const d = new Date();
    const p2 = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
    downloadBlob(new Blob(['﻿', text], { type: 'text/plain;charset=utf-8' }), `natta-sign-${tab}-${stamp}.txt`);
  };

  const resultDpi = result && r.ok ? Math.min(result.width / (r.widthMm / 25.4), result.height / (r.heightMm / 25.4)) : 0;
  const resultCropPct = result && r.ok ? Math.round((1 - Math.min(result.width / result.height, r.widthMm / r.heightMm) / Math.max(result.width / result.height, r.widthMm / r.heightMm)) * 100) : 0;

  const openInEditor = async () => {
    if (!result || !r.ok) return;
    setBusy(true);
    try {
      const a = await assets.addLocal(result.blob, result.name);
      const doc = buildSignDocumentFromImage({
        name: form.jobName.trim() || job.label,
        jobType: form.jobType,
        widthMm: r.widthMm,
        heightMm: r.heightMm,
        dpi: form.dpi,
        image: { src: `asset:${a.id}`, naturalWidth: a.width ?? result.width, naturalHeight: a.height ?? result.height },
        texts: lines,
        addTextLayers: addText,
      });
      useApp.getState().openTab(doc, { fitText: true });
      toast('success', addText && lines.length ? 'เปิดงานแล้ว — ข้อความเป็นตัวอักษรจริง ลากจัดตำแหน่ง/เปลี่ยนฟอนต์ได้' : 'เปิดงานแล้ว');
      if (resultDpi < Math.min(form.dpi, r.recommendedDpi) * 0.75) toast('warning', `ภาพมีความละเอียดประมาณ ${fmt(Math.round(resultDpi * 10) / 10)} DPI ที่ขนาดงาน — ควรขยายภาพก่อนพิมพ์`);
      props.onDone();
    } catch (e) {
      reportError(e, 'เปิดงานไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };
  const upscaleFirst = async () => {
    if (!result) return;
    try {
      const a = await assets.addLocal(result.blob, result.name);
      props.onDone();
      useApp.getState().openDialog('upscale', { assetId: a.id });
    } catch (e) {
      reportError(e, 'เปิดหน้าขยายภาพไม่ได้');
    }
  };

  const onDrop = (target: 'refs' | 'result') => (e: React.DragEvent) => {
    e.preventDefault();
    setDrag(null);
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    if (target === 'result') void setResultFile(files[0]!);
    else void addRefs(files);
  };

  return (
    <div className="srs">
      {/* ───── 01 รูปภาพอ้างอิง ───── */}
      <section className="srs-card">
        <h3>
          <span className="srs-no">01</span>รูปภาพอ้างอิง
        </h3>
        <p className="srs-sub">เพิ่มรูปต้นฉบับ ฉากหลัง หรือตัวอย่างดีไซน์ที่อยากได้ได้หลายรูป</p>
        <button
          className={`srs-drop${drag === 'refs' ? ' over' : ''}`}
          onClick={() => void pickFile('image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif', true).then((f) => (f.length ? addRefs(f) : undefined))}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag('refs');
          }}
          onDragLeave={() => setDrag(null)}
          onDrop={onDrop('refs')}
          disabled={busy}
        >
          <span className="srs-plus">+</span>
          <b>คลิกหรือลากรูปมาวาง</b>
          <small>JPG, PNG, WEBP, HEIC · สูงสุด {SIGN_BRIEF_MAX_REFS} รูป · วาง (Ctrl+V) ได้</small>
        </button>
        <div className="srs-refs">
          {refs.map((x, i) => (
            <div key={x.id} className="srs-ref">
              <span className="srs-order" title="ลำดับการแนบใน ChatGPT">
                {i + 1}
              </span>
              <img src={x.url} alt="" />
              <div className="srs-ref-body">
                <b title={x.name}>{x.name}</b>
                <small>
                  {x.width.toLocaleString()} × {x.height.toLocaleString()} px · {ratioLabel(x.width, x.height)}
                </small>
                <span className="srs-pal">
                  {x.palette.map((c) => (
                    <i key={c} style={{ background: c }} title={c} />
                  ))}
                </span>
                <select
                  value={x.role}
                  aria-label={`บทบาทของรูป ${i + 1}`}
                  onChange={(e) => {
                    const role = e.target.value as SignRefRole;
                    setRefs((rs) => rs.map((y) => (y.id === x.id ? { ...y, role } : y)));
                    setEdited({});
                  }}
                >
                  {SIGN_REF_ROLES.map((ro) => (
                    <option key={ro.id} value={ro.id}>
                      {ro.label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                className="srs-x"
                aria-label={`ลบรูป ${x.name}`}
                onClick={() => {
                  setRefs((rs) => rs.filter((y) => y.id !== x.id));
                  setEdited({});
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <div className="srs-info">
          <b>ข้อมูลจากภาพจริง</b>
          <p>โปรแกรมอ่านขนาดพิกเซล อัตราส่วน และสีตัวอย่างจากรูปได้โดยตรง อย่างไรก็ตาม การตีความบุคคล ข้อความ และองค์ประกอบด้วย AI ต้องส่งภาพให้ ChatGPT วิเคราะห์ (แท็บ "วิเคราะห์จากรูป")</p>
        </div>
        <div className="srs-safe">🔒 รูปยังอยู่ในเครื่องของคุณ ไม่ถูกส่งออกโดยอัตโนมัติ — ส่งให้ ChatGPT เฉพาะเมื่อคุณแนบเอง</div>
      </section>

      {/* ───── 02 ตั้งค่าบรีฟงาน ───── */}
      <section className="srs-card">
        <h3>
          <span className="srs-no">02</span>ตั้งค่าบรีฟงาน
        </h3>
        <p className="srs-sub">เลือกประเภทงาน แล้วใส่รายละเอียดตามที่ลูกค้าต้องการ</p>
        <label className="srs-field">
          <span>ประเภทงาน</span>
          <select
            value={form.jobType}
            onChange={(e) => {
              const j = SIGN_JOB_TYPES.find((x) => x.id === e.target.value) ?? SIGN_JOB_TYPES[0]!;
              const [w, h, u] = j.sizes[0]!;
              setForm((f) => ({ ...f, jobType: j.id, width: w, height: h, unit: u }));
              setEdited({});
            }}
          >
            {SIGN_JOB_TYPES.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label}
              </option>
            ))}
          </select>
        </label>
        <label className="srs-field">
          <span>
            ชื่องาน / ลูกค้า <em>(ไม่บังคับ · ใช้ตั้งชื่อไฟล์ ไม่ใส่ในบรีฟ)</em>
          </span>
          <input value={form.jobName} maxLength={80} onChange={(e) => setForm((f) => ({ ...f, jobName: e.target.value }))} placeholder="เช่น ป้ายโรงเรียนบ้านปรางค์" />
        </label>
        <div className="srs-field">
          <span>ขนาดงาน (กว้าง × สูง)</span>
          <div className="srs-size">
            <input type="number" min={0.1} step={0.1} aria-label="กว้าง" value={form.width || ''} onChange={(e) => set('width', Number(e.target.value) || 0)} />
            <input type="number" min={0.1} step={0.1} aria-label="สูง" value={form.height || ''} onChange={(e) => set('height', Number(e.target.value) || 0)} />
            <select aria-label="หน่วย" value={form.unit} onChange={(e) => set('unit', e.target.value as SignUnit)}>
              {SIGN_UNITS.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
          <div className="srs-chips">
            {job.sizes.map(([w, h, u]) => (
              <button
                key={`${w}x${h}${u}`}
                className={form.width === w && form.height === h && form.unit === u ? 'on' : ''}
                onClick={() => {
                  setForm((f) => ({ ...f, width: w, height: h, unit: u }));
                  setEdited({});
                }}
              >
                {w} × {h} {SIGN_UNITS.find((x) => x.id === u)?.label}
              </button>
            ))}
            <button
              onClick={() => {
                setForm((f) => ({ ...f, width: f.height, height: f.width }));
                setEdited({});
              }}
              title="สลับกว้าง-สูง"
            >
              ⇄ สลับ
            </button>
          </div>
        </div>
        <div className="srs-two">
          <label className="srs-field">
            <span>ความละเอียด</span>
            <select value={form.dpi} onChange={(e) => set('dpi', Number(e.target.value))}>
              {DPIS.map((d) => (
                <option key={d} value={d}>
                  {d} DPI{d === r.recommendedDpi ? ' (แนะนำ)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="srs-field">
            <span>โทนสี / สไตล์</span>
            <input value={form.tone} maxLength={300} onChange={(e) => set('tone', e.target.value)} placeholder="ตามรูปอ้างอิง" />
          </label>
        </div>
        <div className={`srs-ready${r.warnings.length ? ' warn' : ''}`}>
          <b>ตรวจความพร้อมไฟล์พิมพ์</b>
          {r.ok && (
            <span>
              เป้าหมาย {r.targetPx.width.toLocaleString()} × {r.targetPx.height.toLocaleString()} px · {r.orientation} {r.ratio}
            </span>
          )}
          {r.notes.map((n) => (
            <span key={n}>{n}</span>
          ))}
          {r.warnings.map((n) => (
            <span key={n} className="w">
              {n}
            </span>
          ))}
          <small>เป็นการประมาณ ไม่รวมการครอปหรือวางภาพบางส่วน</small>
        </div>
        <label className="srs-field">
          <span>รายละเอียดงาน (บอกเหมือนบอกช่าง)</span>
          <textarea rows={3} lang="th" maxLength={1500} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="เช่น ป้ายรับสมัครนักเรียน โทนเดียวกับรูปอ้างอิง มีรูปเด็กนักเรียน 3 คนด้านซ้าย" />
        </label>
        <label className="srs-field">
          <span>ข้อความที่ต้องมีในงาน (บรรทัดแรก = หัวเรื่อง)</span>
          <textarea rows={4} lang="th" value={form.texts} onChange={(e) => set('texts', e.target.value)} placeholder={'พิมพ์ข้อความจริง บรรทัดละข้อความ\nเช่น รับสมัครนักเรียน ปีการศึกษา 2570\nโทร 081-234-5678'} />
        </label>
        <div className="srs-field">
          <span>ตัวอักษรบนป้าย</span>
          <label className={`srs-radio${form.textMode === 'no-text' ? ' on' : ''}`}>
            <input type="radio" name="srs-textmode" checked={form.textMode === 'no-text'} onChange={() => set('textMode', 'no-text')} />
            <span>
              <b>ภาพไม่มีตัวอักษร แล้วใส่ข้อความจริงในโปรแกรม (แนะนำ)</b>
              <small>สะกดถูก 100% แก้ได้ทุกตัว · ไม่ส่งข้อความลูกค้าให้ ChatGPT</small>
            </span>
          </label>
          <label className={`srs-radio${form.textMode === 'ai-text' ? ' on' : ''}`}>
            <input type="radio" name="srs-textmode" checked={form.textMode === 'ai-text'} onChange={() => set('textMode', 'ai-text')} />
            <span>
              <b>ให้ ChatGPT ใส่ตัวอักษรในภาพ</b>
              <small>ดูกลมกลืนกว่า แต่ภาษาไทยอาจสะกดผิด/ตกหล่น แก้ไขภายหลังไม่ได้ ต้องตรวจทุกตัว</small>
            </span>
          </label>
        </div>
        <label className="srs-field">
          <span>คำสั่งเพิ่มเติม</span>
          <textarea rows={2} lang="th" maxLength={1500} value={form.extra} onChange={(e) => set('extra', e.target.value)} placeholder="เช่น ห้ามใช้สีดำ · ใส่ลายกนกที่มุม" />
        </label>
      </section>

      {/* ───── 03 บรีฟพร้อมส่ง AI + 04 นำภาพกลับมา ───── */}
      <section className="srs-card">
        <h3>
          <span className="srs-no">03</span>บรีฟพร้อมส่ง AI
        </h3>
        <p className="srs-sub">แก้ไขข้อความได้ก่อนคัดลอกหรือดาวน์โหลด</p>
        <div className="srs-tabs" role="tablist">
          {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {TAB_LABEL[t]}
            </button>
          ))}
        </div>
        <textarea className="srs-out" lang="th" aria-label={TAB_LABEL[tab]} value={text} onChange={(e) => setEdited((x) => ({ ...x, [tab]: e.target.value }))} />
        <div className="srs-count">
          {edited[tab] !== undefined && (
            <button className="linklike" onClick={() => setEdited((x) => ({ ...x, [tab]: undefined }))}>
              ↺ สร้างใหม่จากค่าที่ตั้ง
            </button>
          )}
          <span>{text.length.toLocaleString()} ตัวอักษร</span>
        </div>
        <div className="srs-actions">
          <button className="btn primary" onClick={() => void copy()}>
            ⧉ คัดลอก
          </button>
          <button className="btn" onClick={downloadTxt}>
            ดาวน์โหลด TXT
          </button>
          <button className="btn" onClick={() => window.open(CHATGPT_URL, '_blank', 'noopener')}>
            เปิด ChatGPT
          </button>
        </div>
        <ol className="srs-steps">
          <li>
            เปิด ChatGPT แนบรูปอ้างอิง <b>ตามลำดับเลข 1, 2, 3…</b> {refs.length ? `(${refs.length} รูป)` : '(ยังไม่มีรูป)'}
          </li>
          <li>วาง "วิเคราะห์จากรูป" ก่อน (ถ้าต้องการ) แล้ววาง "Prompt สำหรับ AI" เพื่อสร้างภาพ</li>
          <li>ถ้ายังไม่ตรง พิมพ์ต่อใน ChatGPT เช่น "ทำให้หัวเรื่องใหญ่ขึ้น โทนเหมือนรูปที่ 1" — ไม่เสียเครดิตของระบบ</li>
          <li>ได้ภาพที่พอใจแล้ว ดาวน์โหลดหรือคัดลอกภาพ มาใส่ในช่อง 04 ด้านล่าง</li>
        </ol>
        {out.sentTexts.length > 0 && <p className="srs-warn">⚠ บรีฟนี้มีข้อความของลูกค้า {out.sentTexts.length} บรรทัด (จะถูกส่งให้ ChatGPT เมื่อคุณวาง)</p>}

        <h3 className="srs-h4">
          <span className="srs-no">04</span>นำภาพจาก ChatGPT กลับมาทำงานพิมพ์
        </h3>
        <div
          className={`srs-result${drag === 'result' ? ' over' : ''}`}
          onMouseEnter={() => (overResult.current = true)}
          onMouseLeave={() => (overResult.current = false)}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag('result');
          }}
          onDragLeave={() => setDrag(null)}
          onDrop={onDrop('result')}
        >
          {result ? (
            <img src={result.url} alt="ภาพผลลัพธ์จาก ChatGPT" />
          ) : (
            <span>
              ลากภาพมาวาง หรือชี้ที่ช่องนี้แล้วกด Ctrl+V
              <br />
              <button className="linklike" onClick={() => void pickFile('image/png,image/jpeg,image/webp', false).then((f) => f[0] && setResultFile(f[0]))}>
                เลือกไฟล์
              </button>{' '}
              ·{' '}
              <button className="linklike" onClick={() => void pasteResult()}>
                วางจากคลิปบอร์ด
              </button>
            </span>
          )}
        </div>
        {result && (
          <>
            <div className={`srs-ready${resultDpi < Math.min(form.dpi, r.recommendedDpi) * 0.75 ? ' warn' : ''}`}>
              <span>
                ภาพ {result.width.toLocaleString()} × {result.height.toLocaleString()} px ({ratioLabel(result.width, result.height)}) → ที่ขนาด {fmt(form.width)} × {fmt(form.height)} {SIGN_UNITS.find((u) => u.id === form.unit)?.label} ได้ประมาณ{' '}
                <b>{fmt(Math.round(resultDpi * 10) / 10)} DPI</b>
              </span>
              {resultCropPct > 2 && <span className="w">สัดส่วนภาพไม่ตรงงาน — จะครอปกลางออกประมาณ {resultCropPct}% (ลากปรับได้ในหน้าออกแบบ)</span>}
              {resultDpi < Math.min(form.dpi, r.recommendedDpi) * 0.75 && <span className="w">ความละเอียดต่ำกว่าเป้าหมาย — กด "ขยายภาพก่อน" แล้วนำภาพที่ขยายมาใส่อีกครั้ง</span>}
            </div>
            <label className="check">
              <input type="checkbox" checked={addText} disabled={!lines.length} onChange={(e) => setAddText(e.target.checked)} />
              ใส่ข้อความจริง {lines.length} บรรทัดเป็นเลเยอร์ตัวอักษร (แก้ได้){!lines.length && ' — ยังไม่ได้พิมพ์ข้อความในข้อ 02'}
            </label>
            <div className="srs-actions">
              <button className="btn primary" disabled={busy || !r.ok} onClick={() => void openInEditor()}>
                เปิดในหน้าออกแบบ (ขนาดจริง)
              </button>
              <button className="btn" disabled={busy} onClick={() => void upscaleFirst()}>
                ขยายภาพก่อน
              </button>
              <button className="btn" onClick={() => setResult(null)}>
                เปลี่ยนภาพ
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

