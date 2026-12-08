import { useEffect, useState } from 'react';
import {
  AI_SIGN_COLOR_PRESETS,
  AI_SIGN_MAX_COLORS,
  AI_SIGN_PROMPT_MAX,
  AI_SIGN_REQUIRED_MAX_LINES,
  AI_SIGN_SIZES,
  AI_SIGN_STYLES,
  aiVariantToDocument,
  buildGptAssistedPrompt,
  buildSignBrief,
  parseGptLayoutReply,
  parseRequiredLines,
  signDpiFor,
  mergeRequiredText,
  PROMPT_PRESETS,
  type AiSignStyle,
} from '@natta/shared';
import { PromptLibraryModal } from '../components/PromptLibrary';
import { Modal } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { api, type AiStatus, type AiDesignVariant } from '../lib/api';
import { pickFile } from '../lib/platform';
import { renderPreview } from '../editor/export';
import { loadDocumentFonts } from '../lib/project';
import { SignRefStudio } from './SignRefStudio';

/** ภาพตัวอย่างแนวป้าย (วาดด้วย SVG จากชุดสี — ไม่ใช่ภาพงานของผู้อื่น) */
function StyleThumb({ s }: { s: AiSignStyle }) {
  const [bg, main, accent, ink] = s.swatch;
  if (s.id === 'auto')
    return (
      <svg viewBox="0 0 160 80" className="style-thumb" aria-hidden>
        <defs>
          <linearGradient id="ai-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3F82C4" />
            <stop offset=".5" stopColor="#9B5DE5" />
            <stop offset="1" stopColor="#F15BB5" />
          </linearGradient>
        </defs>
        <rect width="160" height="80" rx="6" fill="url(#ai-g)" />
        <path d="M80 22l4 12 12 4-12 4-4 12-4-12-12-4 12-4z" fill="#fff" />
        <path d="M100 18l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#fff" opacity=".85" />
      </svg>
    );
  return (
    <svg viewBox="0 0 160 80" className="style-thumb" aria-hidden>
      <rect width="160" height="80" rx="6" fill={bg} />
      {s.id === 'thai' || s.id === 'classic' ? <rect x="5" y="5" width="150" height="70" rx="4" fill="none" stroke={main} strokeWidth="3" /> : null}
      {s.id === 'loud' ? <path d="M118 8l6 12 13-3-6 12 11 8-13 2 1 13-10-8-10 8 1-13-13-2 11-8-6-12 13 3z" fill={main} /> : null}
      {s.id === 'temple' ? <path d="M0 12 L20 22 L40 12 L60 22 L80 12 L100 22 L120 12 L140 22 L160 12" stroke={main} strokeWidth="3" fill="none" /> : null}
      {s.id === 'modern' ? <path d="M110 0h50v80h-80z" fill={accent} /> : null}
      {s.id === 'market' ? <circle cx="128" cy="52" r="18" fill={accent} /> : null}
      {s.id === 'memorial' ? <rect x="62" y="12" width="36" height="44" rx="3" fill={accent} /> : null}
      {s.id === 'official' ? <circle cx="22" cy="22" r="11" fill={main} /> : null}
      <rect x={s.id === 'memorial' ? 40 : 14} y={s.id === 'memorial' ? 60 : 28} width={s.id === 'memorial' ? 80 : 88} height="10" rx="3" fill={s.id === 'loud' || s.id === 'temple' ? accent : main} />
      {s.id !== 'memorial' && <rect x="14" y="44" width="64" height="6" rx="3" fill={ink} opacity=".75" />}
      {s.id !== 'memorial' && <rect x="14" y="56" width="50" height="10" rx="5" fill={s.id === 'minimal' ? main : accent} />}
    </svg>
  );
}

const FEATURED = PROMPT_PRESETS.filter((p) => p.target === 'layout' && p.featured);

const STATUS_HINT = 'ระบบ AI ทำงานผ่านเซิร์ฟเวอร์ของร้าน (API Key เก็บที่เซิร์ฟเวอร์เท่านั้น)';

export function AiSignDialog() {
  const close = useApp((s) => s.closeDialog);
  const user = useApp((s) => s.user);
  // เปิดมาจากคลังพร้อมท์ (หน้าแรก) → เติมคำบรรยายและข้อความลูกค้าให้
  const seed = useApp((s) => s.dialogProps) as { text?: unknown; required?: unknown };
  const seedRequired = Array.isArray(seed.required) ? seed.required.filter((x): x is string => typeof x === 'string') : [];
  const [text, setText] = useState(typeof seed.text === 'string' ? seed.text : '');
  const [libOpen, setLibOpen] = useState(false);
  const [sizeId, setSizeId] = useState('vinyl');
  const [w, setW] = useState(240);
  const [h, setH] = useState(120);
  const [styleId, setStyleId] = useState('auto');
  const [showAllStyles, setShowAllStyles] = useState(false);
  const [moreOpen, setMoreOpen] = useState(seedRequired.length > 0);
  const [colors, setColors] = useState<string[]>([]);
  const [required, setRequired] = useState(seedRequired.join('\n'));
  const [variants, setVariants] = useState(2);
  const [logos, setLogos] = useState<Array<{ id: string; name: string; thumb: string; width: number; height: number }>>([]);
  const [genBg, setGenBg] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Array<AiDesignVariant & { preview?: string }>>([]);
  const [pick, setPick] = useState(0);
  // โหมด GPT Assisted: ไม่ต้องมี API Key — คัดลอกพร้อมท์ไปวางใน ChatGPT แล้ววางคำตอบกลับ
  const [gptOpen, setGptOpen] = useState(false);
  const [gptReply, setGptReply] = useState('');
  const [gptPrompt, setGptPrompt] = useState<string | null>(null);
  // หน้าหลัก = ออกแบบจากภาพอ้างอิงผ่าน ChatGPT (ไม่ใช้เครดิต) · โหมดเดิม (AI จัดเลย์เอาต์ผ่านเซิร์ฟเวอร์) ยังใช้ได้ในแท็บที่สอง
  const [mode, setMode] = useState<'ref' | 'layout'>('ref');

  useEffect(() => {
    if (!user) return;
    api
      .aiStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [user]);

  const layoutReady = !!(status?.layout?.configured ?? status?.claude.configured);
  // ไม่มี AI ผ่านเซิร์ฟเวอร์ → เปิดโหมด ChatGPT ให้เห็นทันที
  useEffect(() => {
    if (!user || (status && !layoutReady)) setGptOpen(true);
  }, [user, status, layoutReady]);
  const req = parseRequiredLines(required);
  const valid = w > 0 && h > 0 && w <= 2000 && h <= 2000;
  const dpi = signDpiFor(w, h);
  const orient = w === h ? 'จัตุรัส' : w > h ? 'แนวนอน' : 'แนวตั้ง';
  const styles = showAllStyles ? AI_SIGN_STYLES : AI_SIGN_STYLES.slice(0, 8);
  const canGo = !!user && layoutReady && text.trim().length >= 3 && valid && !busy;

  const chooseSize = (id: string) => {
    const s = AI_SIGN_SIZES.find((x) => x.id === id);
    if (!s) return;
    setSizeId(id);
    setW(s.widthCm);
    setH(s.heightCm);
  };
  const addColor = (c: string) => setColors((cs) => (cs.includes(c.toUpperCase()) || cs.length >= AI_SIGN_MAX_COLORS ? cs : [...cs, c.toUpperCase()]));

  const addLogo = async () => {
    const files = await pickFile('image/png,image/jpeg,image/webp,image/svg+xml', true);
    if (!files.length) return;
    setBusy('กำลังอัปโหลดโลโก้…');
    try {
      const out: Array<{ id: string; name: string; thumb: string; width: number; height: number }> = [];
      for (const f of files.slice(0, 3)) {
        const info = await api.uploadAsset(f, 'logo');
        out.push({ id: info.id, name: f.name, thumb: URL.createObjectURL(f), width: info.width ?? 1000, height: info.height ?? 1000 });
      }
      setLogos((l) => [...l, ...out].slice(0, 3));
    } catch (e) {
      reportError(e, 'อัปโหลดโลโก้ไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const generate = async () => {
    const brief = buildSignBrief({ text, styleId, colors });
    setBusy(`AI กำลังออกแบบ ${variants} แบบ… (ประมาณ 1–3 นาที)`);
    try {
      const r = await api.aiDesign({
        prompt: brief.prompt,
        widthMm: w * 10,
        heightMm: h * 10,
        dpi,
        colorTone: brief.colorTone,
        variants,
        requiredTexts: req.lines,
        photos: [],
        logos: logos.map((l) => l.id),
        references: [],
        sendPhotosToAi: false,
        allowGeneratedBackground: genBg && !!status?.imageProvider.configured,
        allowExtraCopy: false,
      });
      const out = await showResults(r.variants);
      useApp.getState().toast('success', `ได้แบบป้าย ${out.length} แบบ (ค่าใช้จ่าย ~$${r.usage.costUsd.toFixed(3)})`);
    } catch (e) {
      reportError(e, 'ออกแบบไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const showResults = async (vs: AiDesignVariant[]) => {
    const out: Array<AiDesignVariant & { preview?: string }> = [];
    for (const v of vs) {
      await loadDocumentFonts(v.document);
      out.push({ ...v, preview: await renderPreview(v.document, 900).catch(() => undefined) });
    }
    setResults(out);
    setPick(0);
    return out;
  };

  const gptRequest = () => {
    const brief = buildSignBrief({ text, styleId, colors });
    return {
      prompt: brief.prompt,
      widthMm: w * 10,
      heightMm: h * 10,
      colorTone: brief.colorTone,
      variants,
      requiredTexts: req.lines,
      assets: logos.map((l) => ({ id: l.id, kind: 'logo' as const, width: l.width, height: l.height, name: l.name })),
      allowGeneratedBackground: false,
      allowExtraCopy: false,
    };
  };
  const copyGptPrompt = async () => {
    const p = buildGptAssistedPrompt(gptRequest());
    setGptPrompt(p);
    try {
      await navigator.clipboard.writeText(p);
      useApp.getState().toast('success', 'คัดลอกคำสั่งแล้ว — เปิด ChatGPT วาง (Ctrl+V) แล้วส่ง');
    } catch {
      useApp.getState().toast('info', 'คัดลอกอัตโนมัติไม่ได้ — เลือกข้อความในกล่องด้านล่างแล้วกด Ctrl+C');
    }
  };
  const importGpt = async () => {
    const r = parseGptLayoutReply(gptReply);
    if (!r.ok) return reportError(new Error(r.error));
    setBusy('กำลังแปลงคำตอบเป็นแบบป้าย…');
    try {
      const rq = gptRequest();
      const vs: AiDesignVariant[] = r.data.variants.map((v, i) => {
        const { document, report } = aiVariantToDocument(v, { name: v.title || `แบบที่ ${i + 1}`, widthMm: rq.widthMm, heightMm: rq.heightMm, dpi, assets: rq.assets, requiredTexts: rq.requiredTexts });
        return { title: v.title, concept: v.concept, document, warnings: report.warnings, restoredTexts: report.restoredTexts };
      });
      const out = await showResults(vs);
      useApp.getState().toast('success', `แปลงคำตอบจาก ChatGPT ได้ ${out.length} แบบ (ไม่มีค่าใช้จ่ายจากระบบ)`);
    } catch (e) {
      reportError(e, 'แปลงคำตอบไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const open = (v: AiDesignVariant, thenExport: boolean) => {
    const s = useApp.getState();
    s.openTab(v.document, { fitText: true });
    for (const warn of v.warnings) s.toast('warning', warn);
    if (thenExport) s.openDialog('export');
    else close();
  };

  const chosen = results[pick];
  return (
    <>
    <Modal title="ออกแบบป้ายด้วย AI" onClose={close} width={mode === 'ref' ? 1440 : 1200}>
      <div className="aisign-modes" role="tablist">
        <button role="tab" aria-selected={mode === 'ref'} className={mode === 'ref' ? 'on' : ''} onClick={() => setMode('ref')}>
          <b>ออกแบบจากภาพอ้างอิง · ChatGPT</b>
          <small>แนะนำ · ได้ภาพสมจริงตามรูปตัวอย่าง · ไม่ใช้เครดิตของระบบ</small>
        </button>
        <button role="tab" aria-selected={mode === 'layout'} className={mode === 'layout' ? 'on' : ''} onClick={() => setMode('layout')}>
          <b>จัดเลย์เอาต์อัตโนมัติ (ระบบเดิม)</b>
          <small>AI วางตัวอักษรและรูปทรงเป็นเลเยอร์ · ใช้เครดิต AI ของร้านทุกครั้งที่กด</small>
        </button>
      </div>
      {mode === 'ref' ? (
        <SignRefStudio seedText={typeof seed.text === 'string' ? seed.text : undefined} onDone={close} />
      ) : (
      <>
      <p className="aisign-honest">
        ⚠ โหมดนี้ AI <b>ไม่ได้สร้างภาพ</b> — จัดวางตัวอักษร รูปทรง และโลโก้เป็นเลเยอร์แก้ไขได้เท่านั้น จึงดูเรียบ/ไม่สมจริงเท่าภาพจาก ChatGPT และใช้เครดิตทุกครั้งที่กด ถ้าต้องการงานหน้าตาแบบรูปตัวอย่าง ใช้แท็บ "ออกแบบจากภาพอ้างอิง"
      </p>
      <div className="aisign">
        <div className="aisign-form">
          <p className="aisign-lead">บอกว่าอยากได้ป้ายแบบไหน ได้แบบป้ายขนาดเท่าป้ายจริง ตัวหนังสือเป็นตัวอักษรจริงแก้ได้ทุกตัว แล้วส่งออก PDF / SVG / PNG ไปพิมพ์ได้เลย</p>

          <section className="aisign-step">
            <h3>
              <span className="step-no">1</span>อยากได้ป้ายแบบไหน
            </h3>
            <p className="muted small">เขียนเหมือนบอกช่าง: ร้านอะไร ชื่อร้าน ขายอะไร เบอร์โทร สีที่ชอบ</p>
            <textarea
              rows={5}
              lang="th"
              maxLength={AI_SIGN_PROMPT_MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder='เช่น ป้ายร้านก๋วยเตี๋ยวเรือ ชื่อร้าน "เรือทองนายหนุ่ม" มีรูปชามก๋วยเตี๋ยว ชามละ 50 บาท โทร 081-234-5678 สีแดงทอง'
            />
            <div className="aisign-examples">
              <span className="muted small">ตัวอย่าง</span>
              {FEATURED.map((x) => (
                <button key={x.id} className="chip" onClick={() => setText(x.text)} title={x.text}>
                  {x.label}
                </button>
              ))}
              <button className="chip lib" onClick={() => setLibOpen(true)}>
                📚 ดูทั้งหมด {PROMPT_PRESETS.filter((p) => p.target === 'layout').length} แบบ
              </button>
              <span className="counter">
                {text.length.toLocaleString()}/{AI_SIGN_PROMPT_MAX.toLocaleString()}
              </span>
            </div>
          </section>

          <section className="aisign-step">
            <h3>
              <span className="step-no">2</span>ขนาดป้าย
            </h3>
            <div className="size-cards">
              {AI_SIGN_SIZES.map((s) => (
                <button key={s.id} className={sizeId === s.id ? 'on' : ''} onClick={() => chooseSize(s.id)}>
                  <b>{s.label}</b>
                  <small>
                    {s.widthCm} × {s.heightCm} ซม.
                  </small>
                </button>
              ))}
            </div>
            <div className="aisign-wh">
              <label>
                <span>กว้าง (ซม.)</span>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  step={0.1}
                  aria-label="กว้าง (ซม.)"
                  value={w || ''}
                  onChange={(e) => {
                    setW(Number(e.target.value) || 0);
                    setSizeId('custom');
                  }}
                />
              </label>
              <span className="x">×</span>
              <label>
                <span>สูง (ซม.)</span>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  step={0.1}
                  aria-label="สูง (ซม.)"
                  value={h || ''}
                  onChange={(e) => {
                    setH(Number(e.target.value) || 0);
                    setSizeId('custom');
                  }}
                />
              </label>
              <button
                className="swap"
                title="สลับกว้าง-สูง"
                aria-label="สลับกว้าง-สูง"
                onClick={() => {
                  setW(h);
                  setH(w);
                  setSizeId('custom');
                }}
              >
                ⇄
              </button>
            </div>
            <p className="muted small">{valid ? `ไฟล์ที่ได้ขนาดเท่าป้ายจริง ${w} × ${h} ซม. (${orient}) · ${dpi} DPI` : 'กรอกขนาด 1–2,000 ซม.'}</p>
          </section>

          <section className="aisign-step">
            <h3>
              <span className="step-no">3</span>แนวป้าย
            </h3>
            <div className="style-cards">
              {styles.map((s) => (
                <button key={s.id} className={styleId === s.id ? 'on' : ''} onClick={() => setStyleId(s.id)}>
                  <StyleThumb s={s} />
                  {styleId === s.id && <span className="tick">✓</span>}
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
            <button className="linklike" onClick={() => setShowAllStyles((v) => !v)}>
              {showAllStyles ? 'ย่อ' : `ดูเพิ่ม (${AI_SIGN_STYLES.length - 8})`}
            </button>
          </section>

          <section className={`aisign-more${moreOpen ? ' open' : ''}`}>
            <button className="more-head" onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen}>
              <span className="more-ico" aria-hidden>{moreOpen ? '−' : '+'}</span>
              <b>ตัวเลือกเพิ่ม</b>
              <span className="muted small">สีหลัก · ข้อความที่ต้องมี · โลโก้ · จำนวนแบบ</span>
            </button>
            {moreOpen && (
              <div className="more-body">
                <div>
                  <b>สีหลัก</b> <span className="muted small">(ไม่เกิน {AI_SIGN_MAX_COLORS} สี ไม่ใส่ก็ได้ AI เลือกให้)</span>
                  <div className="color-row">
                    {colors.map((c) => (
                      <button key={c} className="swatch-chip" title="คลิกเพื่อลบ" onClick={() => setColors((cs) => cs.filter((x) => x !== c))}>
                        <i style={{ background: c }} />
                        {c} ✕
                      </button>
                    ))}
                    {colors.length < AI_SIGN_MAX_COLORS && (
                      <label className="attach">
                        ＋ เลือกสี
                        <input type="color" onChange={(e) => addColor(e.target.value)} />
                      </label>
                    )}
                  </div>
                  <div className="chips">
                    {AI_SIGN_COLOR_PRESETS.map((p) => (
                      <button key={p.id} className="chip" onClick={() => setColors(p.colors.map((c) => c.toUpperCase()))}>
                        <span className="dots">
                          {p.colors.map((c) => (
                            <i key={c} style={{ background: c }} />
                          ))}
                        </span>
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <b>ข้อความที่ต้องมี</b> <span className="muted small">(บรรทัดละหนึ่งข้อความ ไม่เกิน {AI_SIGN_REQUIRED_MAX_LINES} บรรทัด)</span>
                  <textarea rows={4} lang="th" value={required} onChange={(e) => setRequired(e.target.value)} placeholder={'เช่น\nบ้านดอกไม้ลิลลี่\nโทร 062-345-6789'} />
                  <p className="muted small">
                    ระบบใช้ข้อความนี้ทุกตัวอักษร (ถ้า AI เปลี่ยน ระบบคืนค่าให้) — ตรวจชื่อร้านและเบอร์โทรให้ถูกก่อนกด
                    {req.overflow > 0 && <b className="warn"> · เกิน {AI_SIGN_REQUIRED_MAX_LINES} บรรทัด ({req.overflow} บรรทัดท้ายจะไม่ถูกใช้)</b>}
                  </p>
                </div>
                <div>
                  <b>โลโก้ร้าน</b> <span className="muted small">(ไม่ใส่ก็ได้ สูงสุด 3 ไฟล์ — วางเป็นภาพจริง AI ไม่วาดใหม่)</span>
                  <div className="color-row">
                    {logos.map((l) => (
                      <button key={l.id} className="swatch-chip" title="คลิกเพื่อลบ" onClick={() => setLogos((ls) => ls.filter((x) => x.id !== l.id))}>
                        <img src={l.thumb} alt="" />
                        {l.name} ✕
                      </button>
                    ))}
                    {logos.length < 3 && (
                      <button className="attach" disabled={!user || !!busy} onClick={() => void addLogo()}>
                        ＋ แนบโลโก้
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <b>จำนวนแบบ</b>
                  <div className="seg pills">
                    {[1, 2, 3].map((n) => (
                      <button key={n} className={variants === n ? 'on' : ''} onClick={() => setVariants(n)}>
                        {n} แบบ
                      </button>
                    ))}
                  </div>
                </div>
                <label className="check">
                  <input type="checkbox" checked={genBg} disabled={!status?.imageProvider.configured} onChange={(e) => setGenBg(e.target.checked)} />
                  ให้ AI สร้างภาพพื้นหลังด้วย (ไม่มีตัวอักษรในภาพ · มีค่าใช้จ่ายต่อแบบ){!status?.imageProvider.configured && ' — ยังไม่ได้ตั้งค่า Image Provider'}
                </label>
              </div>
            )}
          </section>

          <div className="aisign-go">
            {!user ? (
              <>
                <span className="muted small">{STATUS_HINT}</span>
                <button className="btn primary big" onClick={() => useApp.getState().openDialog('login')}>
                  เข้าสู่ระบบเพื่อใช้ AI
                </button>
              </>
            ) : (
              <>
                <span className="muted small">
                  {!layoutReady ? '⚠ ยังไม่ได้ตั้งค่า AI ออกแบบที่เซิร์ฟเวอร์ — ใช้ "ChatGPT ช่วยออกแบบ" ด้านล่างแทนได้' : text.trim().length < 3 ? 'พิมพ์รายละเอียดป้ายในข้อ 1 ก่อน' : `ใช้งบ AI ของร้าน (มีเพดานรายวัน/รายเดือน) · ไม่ส่งข้อมูลลูกค้า`}
                </span>
                <button className="btn primary big" disabled={!canGo} onClick={() => void generate()} title="ใช้เครดิต AI ของร้าน">
                  ✨ ออกแบบป้าย {variants} แบบ (ใช้เครดิต)
                </button>
              </>
            )}
          </div>

          <section className={`aisign-more aisign-gpt${gptOpen ? ' open' : ''}`}>
            <button className="more-head" onClick={() => setGptOpen((o) => !o)} aria-expanded={gptOpen}>
              <span className="more-ico" aria-hidden>
                {gptOpen ? '−' : '+'}
              </span>
              <b>ไม่มี API Key? ใช้ ChatGPT ช่วยออกแบบ</b>
              <span className="muted small">ไม่ต้องเข้าสู่ระบบ · ไม่มีค่าใช้จ่ายจากระบบ</span>
            </button>
            {gptOpen && (
              <div className="more-body">
                <p className="muted small">
                  1) กรอกข้อ 1–3 ด้านบน แล้วกด <b>คัดลอกคำสั่ง</b> → 2) เปิด ChatGPT (บัญชีของร้าน) วางแล้วส่ง → 3) คัดลอกคำตอบทั้งหมดมาวางในช่องด้านล่าง → 4) กด <b>แปลงเป็นแบบป้าย</b>
                </p>
                <div className="row">
                  <button className="btn" disabled={text.trim().length < 3 || !valid} onClick={() => void copyGptPrompt()}>
                    📋 คัดลอกคำสั่งสำหรับ ChatGPT
                  </button>
                  <span className="muted small">{text.trim().length < 3 ? 'พิมพ์รายละเอียดในข้อ 1 ก่อน' : 'คำสั่งมีรายละเอียดงานและข้อความที่ต้องมี — ไม่มีรูปลูกค้า'}</span>
                </div>
                {gptPrompt && <textarea className="gpt-prompt" rows={3} readOnly value={gptPrompt} onFocus={(e) => e.currentTarget.select()} aria-label="คำสั่งสำหรับ ChatGPT" />}
                <textarea rows={5} value={gptReply} onChange={(e) => setGptReply(e.target.value)} placeholder="วางคำตอบจาก ChatGPT ที่นี่ (รวมโค้ดบล็อก ```json ได้)" aria-label="คำตอบจาก ChatGPT" />
                <button className="btn primary" disabled={!gptReply.trim() || !!busy} onClick={() => void importGpt()}>
                  แปลงเป็นแบบป้าย
                </button>
                <p className="muted small">ระบบตรวจรูปแบบคำตอบ แปลงเป็นเลเยอร์จริงในเครื่อง และคืนค่าข้อความลูกค้าให้ตรงทุกตัว · ChatGPT อาจออกแบบได้ไม่สวยเท่าโหมด API (ไม่เห็นโลโก้/รูป)</p>
              </div>
            )}
          </section>
        </div>

        <div className="aisign-preview">
          {chosen ? (
            <>
              <div className="aisign-canvas has">{chosen.preview ? <img src={chosen.preview} alt={chosen.title} /> : <span>แสดงตัวอย่างไม่ได้</span>}</div>
              <div className="aisign-result-head">
                <b>{chosen.title}</b>
                <span className="muted small">{chosen.concept}</span>
                {chosen.restoredTexts > 0 && <span className="muted small">คืนค่าข้อความลูกค้าที่ AI เปลี่ยน {chosen.restoredTexts} จุด</span>}
                {chosen.warnings.length > 0 && <span className="warn small">⚠ {chosen.warnings.length} คำเตือน (จะแสดงเมื่อเปิดแบบ)</span>}
              </div>
              {results.length > 1 && (
                <div className="aisign-thumbs">
                  {results.map((v, i) => (
                    <button key={i} className={i === pick ? 'on' : ''} onClick={() => setPick(i)}>
                      {v.preview ? <img src={v.preview} alt={v.title} /> : v.title}
                    </button>
                  ))}
                </div>
              )}
              <div className="row">
                <button className="btn primary" onClick={() => open(chosen, false)}>
                  เปิดแบบนี้เพื่อแก้ไข
                </button>
                <button className="btn" onClick={() => open(chosen, true)}>
                  เปิดแล้วส่งออกไฟล์
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="aisign-canvas" style={{ aspectRatio: valid ? `${w} / ${h}` : '2 / 1' }}>
                {busy ? <span className="spin-text">{busy}</span> : <span>{valid ? `${w} × ${h} ซม.` : '—'}</span>}
              </div>
              <b className="aisign-title">แบบป้ายจะขึ้นตรงนี้</b>
              <ul className="aisign-checks">
                <li>ส่งออก PDF · PNG · JPG · TIFF (CMYK ได้) และ SVG ที่ตัวหนังสือเป็นเวกเตอร์</li>
                <li>ขนาดเท่าป้ายจริง พร้อมระยะตัดตก</li>
                <li>ตัวหนังสือแก้ได้ทุกตัว ทุกชิ้นย้าย/เปลี่ยนสีได้</li>
              </ul>
              <p className="muted small">ยังไม่รองรับไฟล์ .ai / .eps — ถ้าโรงพิมพ์ต้องการเวกเตอร์ ใช้ SVG (เปิดใน Illustrator ได้) · PDF ที่ส่งออกเป็นภาพตาม DPI</p>
            </>
          )}
        </div>
      </div>
      </>
      )}
    </Modal>
    {libOpen && (
      <PromptLibraryModal
        target="layout"
        currentText={text}
        onClose={() => setLibOpen(false)}
        onUse={(p) => {
          setText(p.text.slice(0, AI_SIGN_PROMPT_MAX));
          if (p.required.length) {
            setRequired((r) => mergeRequiredText(r, p.required));
            setMoreOpen(true);
          }
        }}
      />
    )}
    </>
  );
}
