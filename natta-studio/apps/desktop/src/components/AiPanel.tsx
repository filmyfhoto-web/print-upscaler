import { useEffect, useState } from 'react';
import { useEditor, useActiveTab } from '../hooks';
import { api, ApiError, type AiStatus, type AiDesignVariant } from '../lib/api';
import { useApp, reportError, runBusy } from '../store/app';
import { pickFile } from '../lib/platform';
import { ensureServerAsset, assetIdFromSrc } from '../lib/imagetools';
import { assets } from '../lib/assets';
import { renderPreview } from '../editor/export';
import { loadDocumentFonts } from '../lib/project';
import { Field, NumberInput, Section } from './ui';
import { PromptPicker } from './PromptPicker';
import { walkLayers, formatLength, mergeRequiredText } from '@natta/shared';

interface Picked {
  id: string;
  name: string;
  thumb: string;
}

const TONES = ['ตามความเหมาะสม', 'น้ำเงินกรมท่า-ขาว (แบรนด์ NATTA)', 'ทอง-ขาว หรูหรา', 'ขาว-ดำ เรียบง่าย สุภาพ', 'ม่วง-ขาว ไว้อาลัย', 'สดใส สีสันสนุก', 'เขียวธรรมชาติ', 'แดง-ทอง เทศกาล', 'พาสเทล อ่อนโยน'];

export function AiPanel() {
  const { ed } = useEditor();
  const tab = useActiveTab();
  const user = useApp((s) => s.user);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusErr, setStatusErr] = useState('');
  const layout = status ? (status.layout ?? { ...status.claude, provider: 'anthropic' as const }) : null;
  const [prompt, setPrompt] = useState('');
  const [tone, setTone] = useState(TONES[0]!);
  const [variants, setVariants] = useState(3);
  const [required, setRequired] = useState('');
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [logos, setLogos] = useState<Picked[]>([]);
  const [refs, setRefs] = useState<Picked[]>([]);
  const [sendPhotos, setSendPhotos] = useState(false);
  const [genBg, setGenBg] = useState(true);
  const [extraCopy, setExtraCopy] = useState(false);
  const [results, setResults] = useState<Array<AiDesignVariant & { preview?: string }>>([]);
  const [editText, setEditText] = useState('');
  const [bgPrompt, setBgPrompt] = useState('');
  const [bgKey, setBgKey] = useState(0);

  const refresh = () =>
    api
      .aiStatus()
      .then((s) => {
        setStatus(s);
        setStatusErr('');
      })
      .catch((e: Error) => setStatusErr(e.message));

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  useEffect(() => {
    if (ed) setRequired(ed.doc.requiredTexts.join('\n'));
  }, [ed]);

  // พร้อมท์ที่ส่งมาจากหน้าคลังพร้อมท์ (หน้าแรก)
  const seed = useApp((s) => s.aiSeed);
  useEffect(() => {
    if (!seed) return;
    if (seed.target === 'layout') {
      setPrompt(seed.text);
      if (seed.required.length) setRequired((r) => mergeRequiredText(r, seed.required));
    } else if (seed.target === 'edit') setEditText(seed.text);
    else {
      setBgPrompt(seed.text);
      setBgKey((k) => k + 1);
    }
    useApp.getState().seedAi(null);
  }, [seed]);

  if (!user)
    return (
      <div className="ai-panel">
        <div className="empty">
          <p>ระบบ AI ทำงานผ่านเซิร์ฟเวอร์ของร้าน (API Key เก็บที่เซิร์ฟเวอร์เท่านั้น)</p>
          <button className="btn primary" onClick={() => useApp.getState().openDialog('login')}>
            เข้าสู่ระบบเพื่อใช้ AI
          </button>
        </div>
      </div>
    );

  const addFiles = async (kind: 'photo' | 'logo' | 'reference') => {
    const files = await pickFile('image/png,image/jpeg,image/webp' + (kind === 'logo' ? ',image/svg+xml' : ''), true);
    if (!files.length) return;
    await runBusy('กำลังอัปโหลดภาพ…', async () => {
      const out: Picked[] = [];
      for (const f of files) {
        const info = await api.uploadAsset(f, kind === 'photo' ? 'image' : kind);
        out.push({ id: info.id, name: f.name, thumb: URL.createObjectURL(f) });
      }
      (kind === 'photo' ? setPhotos : kind === 'logo' ? setLogos : setRefs)((p) => [...p, ...out].slice(0, 12));
    });
  };

  /** ใช้ภาพที่อยู่บนงานปัจจุบัน */
  const useCanvasImages = async () => {
    if (!ed) return;
    await runBusy('กำลังเตรียมภาพจากงาน…', async () => {
      const doc = ed.getDocument();
      const ps: Picked[] = [];
      const ls: Picked[] = [];
      for (const l of walkLayers(doc.layers)) {
        if (l.type !== 'image' || l.role === 'background') continue;
        const id = assetIdFromSrc(l.src);
        if (!id) continue;
        const sid = await ensureServerAsset(id);
        const a = await assets.load(sid);
        (l.role === 'logo' ? ls : ps).push({ id: sid, name: l.name, thumb: a.url });
      }
      setPhotos((p) => dedupe([...p, ...ps]));
      setLogos((p) => dedupe([...p, ...ls]));
      useApp.getState().toast('info', `เพิ่มภาพ ${ps.length} รูป และโลโก้ ${ls.length} ชิ้น จากงาน`);
    });
  };

  const generate = () =>
    runBusy(`AI กำลังออกแบบ ${variants} แบบ… (อาจใช้เวลา 1–3 นาที)`, async () => {
      if (!ed) throw new Error('กรุณาสร้างหรือเปิดงานก่อน (AI จะใช้ขนาดงานปัจจุบัน)');
      const d = ed.doc;
      const r = await api.aiDesign({
        prompt,
        widthMm: d.size.widthMm,
        heightMm: d.size.heightMm,
        dpi: d.size.dpi,
        colorTone: tone,
        variants,
        requiredTexts: required.split('\n').map((s) => s.trim()).filter(Boolean),
        photos: photos.map((p) => p.id),
        logos: logos.map((p) => p.id),
        references: refs.map((p) => p.id),
        sendPhotosToAi: sendPhotos,
        allowGeneratedBackground: genBg,
        allowExtraCopy: extraCopy,
      });
      const withPreview: Array<AiDesignVariant & { preview?: string }> = [];
      for (const v of r.variants) {
        await loadDocumentFonts(v.document);
        const preview = await renderPreview(v.document, 360).catch(() => undefined);
        withPreview.push({ ...v, preview });
      }
      setResults(withPreview);
      useApp.getState().toast('success', `ได้แบบจาก AI ${r.variants.length} แบบ (ค่าใช้จ่าย ~$${r.usage.costUsd.toFixed(3)})`);
      void refresh();
    });

  const openVariant = (v: AiDesignVariant, replace: boolean) => {
    const s = useApp.getState();
    if (replace && ed) {
      void ed.replaceDocument(v.document, { fitText: true, keepHistory: true }).catch(reportError);
    } else {
      s.openTab(v.document, { meta: { customerName: tab?.meta.customerName ?? '' }, fitText: true });
    }
    for (const w of v.warnings) s.toast('warning', w);
  };

  const editSelected = () =>
    runBusy('AI กำลังปรับเลเยอร์ที่เลือก…', async () => {
      if (!ed) return;
      const ids = ed.selectedIds();
      if (!ids.length) throw new Error('กรุณาเลือกเลเยอร์ที่ต้องการให้ AI ปรับก่อน');
      const r = await api.aiEdit(ed.getDocument(), ids, editText);
      await ed.replaceDocument(r.document, { keepHistory: true });
      ed.select(ids);
      useApp.getState().toast('success', r.summary || 'ปรับแล้ว');
      for (const w of r.warnings) useApp.getState().toast('warning', w);
      void refresh();
    });

  const makeBackground = () =>
    runBusy('AI กำลังสร้างภาพพื้นหลัง (ไม่มีตัวอักษร)…', async () => {
      if (!ed) return;
      const info = await api.aiBackground(bgPrompt, ed.doc.size.widthMm, ed.doc.size.heightMm);
      const a = await assets.load(info.id);
      await ed.setBackgroundImage(a);
      void refresh();
    });

  const u = status?.usage;
  const sel = ed?.selectedIds().length ?? 0;

  return (
    <div className="ai-panel">
      <Section title="สถานะ AI">
        {statusErr && <div className="warn">{statusErr}</div>}
        {status && (
          <>
            <div className="status-line">
              <span className={`dot ${layout?.configured ? 'ok' : 'bad'}`} /> ออกแบบเลย์เอาต์: {layout?.configured ? `${layout.provider === 'openai' ? 'GPT' : 'Claude'} · ${layout.model}` : 'ยังไม่เชื่อมต่อ'}
            </div>
            <div className="status-line">
              <span className={`dot ${status.imageProvider.configured ? 'ok' : 'bad'}`} /> สร้างภาพ: {status.imageProvider.configured ? `${status.imageProvider.name} (${status.imageProvider.model})` : 'ยังไม่เชื่อมต่อ'}
            </div>
            {(!layout?.configured || !status.imageProvider.configured) && (
              useApp.getState().user?.role === 'admin' ? (
                <button className="btn tiny" onClick={() => useApp.getState().openDialog('aiSettings')}>⚙ ใส่ API Key / ทดสอบการเชื่อมต่อ</button>
              ) : (
                <div className="muted small">ให้ผู้ดูแลระบบใส่ API Key ที่ "ตั้งค่า AI"</div>
              )
            )}
            {u && (
              <div className="usage">
                <div>
                  วันนี้ (ร้าน): ${u.todayUsd.toFixed(2)} / ${u.dailyLimitUsd.toFixed(2)}
                  <meter min={0} max={u.dailyLimitUsd} value={u.todayUsd} />
                </div>
                <div>
                  วันนี้ (ฉัน): ${u.myTodayUsd.toFixed(2)} / ${u.perUserDailyLimitUsd.toFixed(2)}
                </div>
                <div>
                  เดือนนี้: ${u.monthUsd.toFixed(2)} / ${u.monthlyLimitUsd.toFixed(2)}
                </div>
              </div>
            )}
          </>
        )}
      </Section>

      <Section title="ออกแบบใหม่ด้วย AI">
        {ed && (
          <div className="muted small">
            ขนาดงาน {formatLength(ed.doc.size.widthMm, 'cm')} × {formatLength(ed.doc.size.heightMm, 'cm')} (เปลี่ยนขนาดได้จาก "งานใหม่")
          </div>
        )}
        <Field label="คำอธิบายงาน (ภาษาไทย)">
          <PromptPicker target="layout" value={prompt} onUse={(p) => { setPrompt(p.text); if (p.required.length) setRequired((r) => mergeRequiredText(r, p.required)); }} />
          <textarea rows={4} value={prompt} lang="th" onChange={(e) => setPrompt(e.target.value)} placeholder="เช่น ป้ายแสดงความยินดีกับนักเรียนที่สอบติดมหาวิทยาลัย โทนน้ำเงินทอง ดูภูมิฐาน มีรูปนักเรียน 3 คน" />
        </Field>
        <Field label="ข้อความที่ต้องมีบนป้าย (บรรทัดละข้อความ — AI ห้ามเปลี่ยนตัวอักษร)">
          <textarea rows={4} value={required} lang="th" onChange={(e) => setRequired(e.target.value)} />
        </Field>
        <div className="grid2">
          <Field label="โทนสี" inline>
            <select value={tone} onChange={(e) => setTone(e.target.value)}>
              {TONES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="จำนวนแบบ" inline>
            <NumberInput value={variants} min={1} max={4} digits={0} onChange={setVariants} />
          </Field>
        </div>
        <Thumbs title="รูปภาพ/บุคคล" items={photos} onAdd={() => void addFiles('photo')} onRemove={(id) => setPhotos(photos.filter((p) => p.id !== id))} />
        <Thumbs title="โลโก้" items={logos} onAdd={() => void addFiles('logo')} onRemove={(id) => setLogos(logos.filter((p) => p.id !== id))} />
        <Thumbs title="ภาพตัวอย่างสไตล์ (Reference)" items={refs} onAdd={() => void addFiles('reference')} onRemove={(id) => setRefs(refs.filter((p) => p.id !== id))} />
        <button className="btn small" onClick={() => void useCanvasImages()}>
          ใช้ภาพที่อยู่บนงานนี้
        </button>
        <label className="check">
          <input type="checkbox" checked={sendPhotos} onChange={(e) => setSendPhotos(e.target.checked)} />
          ส่งรูปบุคคลให้ AI ดูเพื่อจัดองค์ประกอบ (ค่าเริ่มต้น: ไม่ส่ง — AI รู้แค่ขนาดภาพ)
        </label>
        <label className="check">
          <input type="checkbox" checked={genBg} onChange={(e) => setGenBg(e.target.checked)} disabled={!status?.imageProvider.configured} />
          สร้างภาพพื้นหลังด้วย AI (ไม่มีตัวอักษรในภาพ · มีค่าใช้จ่ายต่อแบบ)
        </label>
        <label className="check">
          <input type="checkbox" checked={extraCopy} onChange={(e) => setExtraCopy(e.target.checked)} />
          อนุญาตให้ AI เพิ่มข้อความประกอบเอง
        </label>
        <p className="muted small">รูปบุคคลถูกวางเป็นเลเยอร์ภาพจริง ไม่มีการสร้างใบหน้าใหม่ · ข้อความทั้งหมดเป็นเลเยอร์ข้อความแยก แก้ไขได้</p>
        <button className="btn primary block" disabled={!prompt.trim() || !layout?.configured} onClick={() => void generate()}>
          ✨ ให้ AI ออกแบบ {variants} แบบ
        </button>
      </Section>

      {results.length > 0 && (
        <Section title={`ผลลัพธ์ (${results.length} แบบ)`}>
          <div className="variants">
            {results.map((v, i) => (
              <div className="variant" key={i}>
                {v.preview ? <img src={v.preview} alt={v.title} /> : <div className="noprev">ไม่มีภาพตัวอย่าง</div>}
                <div className="variant-title">{v.title}</div>
                <div className="muted small">{v.concept}</div>
                {v.restoredTexts > 0 && <div className="warn small">คืนค่าข้อความลูกค้าที่ AI เปลี่ยน {v.restoredTexts} จุด</div>}
                {v.warnings.length > 0 && <div className="warn small">⚠ {v.warnings.length} คำเตือน</div>}
                <div className="row">
                  <button className="btn small primary" onClick={() => openVariant(v, false)}>
                    เปิดในแท็บใหม่
                  </button>
                  <button className="btn small" onClick={() => openVariant(v, true)}>
                    แทนที่งานนี้
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="ให้ AI ปรับเลเยอร์ที่เลือก">
        <p className="muted small">เลือก {sel} เลเยอร์ · AI แก้ได้เฉพาะเลเยอร์ที่เลือก และไม่เปลี่ยนข้อความบังคับของลูกค้า</p>
        <PromptPicker target="edit" value={editText} onUse={(p) => setEditText(p.text)} />
        <textarea rows={2} value={editText} lang="th" onChange={(e) => setEditText(e.target.value)} placeholder="เช่น ทำหัวข้อให้ใหญ่ขึ้นและเป็นสีทอง เพิ่มเส้นขอบขาว" />
        <button className="btn" disabled={!sel || !editText.trim() || !layout?.configured} onClick={() => void editSelected()}>
          ปรับด้วย AI
        </button>
      </Section>

      <Section key={bgKey} title="สร้างพื้นหลังด้วย AI" defaultOpen={bgKey > 0}>
        <PromptPicker target="background" value={bgPrompt} onUse={(p) => setBgPrompt(p.text)} />
        <textarea rows={2} value={bgPrompt} lang="th" onChange={(e) => setBgPrompt(e.target.value)} placeholder="เช่น ลายผ้าไหมไทยสีทองบนพื้นน้ำเงินเข้ม นุ่มนวล" />
        <button className="btn" disabled={!bgPrompt.trim() || !status?.imageProvider.configured || !ed} onClick={() => void makeBackground()}>
          สร้างพื้นหลัง (ไม่มีตัวอักษร)
        </button>
      </Section>
    </div>
  );
}

function dedupe(list: Picked[]) {
  const seen = new Set<string>();
  return list.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
}

function Thumbs(props: { title: string; items: Picked[]; onAdd: () => void; onRemove: (id: string) => void }) {
  return (
    <div className="thumbs">
      <div className="row">
        <span className="field-label">
          {props.title} ({props.items.length})
        </span>
        <span className="spacer" />
        <button className="btn small" onClick={props.onAdd}>
          + เพิ่ม
        </button>
      </div>
      <div className="thumb-list">
        {props.items.map((p) => (
          <div className="thumb" key={p.id} title={p.name}>
            <img src={p.thumb} alt={p.name} />
            <button className="x" onClick={() => props.onRemove(p.id)} aria-label="เอาออก">
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export { ApiError };
