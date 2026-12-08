import { useState } from 'react';
import { CHATGPT_URL, layerEditPrompt, pickBackgroundTarget, signElementPrompt, type ImageLayer, type LayerEditKind } from '@natta/shared';
import { useEditor } from '../hooks';
import { useApp, reportError } from '../store/app';
import { api } from '../lib/api';
import { assets } from '../lib/assets';
import { assetIdFromSrc, ensureServerAsset, processAsset } from '../lib/imagetools';
import { copyText, readClipboardImage } from '../lib/clipboard';
import { pickFile } from '../lib/platform';
import { useAiStatus, remainingToday } from '../lib/aistatus';

/**
 * แถบ "AI ปรับงาน" ใต้พื้นที่ออกแบบ — สั่ง AI ปรับฉากหลัง / องค์ประกอบ / ข้อความ ของงานที่เปิดอยู่
 * - AI ของร้าน (มี API Key ที่ Backend): ภาพใหม่แทนที่ในเลเยอร์เดิม ตำแหน่ง/ขนาดเท่าเดิม (Ctrl+Z ย้อนได้) ใช้เครดิตผ่านระบบจำกัดงบ
 * - ไม่มี Key: คัดลอกคำสั่ง + ภาพไป ChatGPT (ฟรี) แล้ววางผลกลับมาแทนที่เลเยอร์เดิม
 * กฎร้าน: ภาพที่ตั้ง "รักษาภาพบุคคลต้นฉบับ" ห้าม AI วาดใหม่ · ไม่เติมตัวอักษรลงภาพ (ตัวอักษรเป็นเลเยอร์จริงเสมอ)
 */

type Tab = 'background' | 'element' | 'text';
const TAB_LABEL: Record<Tab, string> = { background: 'พื้นหลัง', element: 'องค์ประกอบ', text: 'ข้อความ AI' };
const CHIPS: Record<Tab, string[]> = {
  background: ['เปลี่ยนโทนเป็นแดง-ทอง', 'สว่างและสดใสขึ้น', 'ฉากตลาดนัดกลางคืน มีไฟประดับ', 'พื้นไม้อบอุ่น สไตล์ร้านกาแฟ', 'หรูหรา ดำ-ทอง'],
  element: ['ทำให้ดูน่ากินขึ้น มีควันร้อน', 'เพิ่มผักเคียงสด', 'เปลี่ยนเป็นจานสีขาว', 'มุมมองด้านบน', 'สีสดขึ้น'],
  text: ['ทำให้หัวเรื่องเด่นและใหญ่ขึ้น', 'จัดให้อ่านง่ายจากระยะไกล', 'โทนสีให้เข้ากับฉากหลัง'],
};

export function AiLayerBar() {
  const { ed } = useEditor();
  const toast = useApp((s) => s.toast);
  const user = useApp((s) => s.user);
  const { status, refresh } = useAiStatus();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('background');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<{ tab: Tab; text: string; layerId: string | null } | null>(null);
  const [waitingPaste, setWaitingPaste] = useState<string | null>(null);
  if (!ed) return null;

  const doc = ed.getDocument();
  const sel = ed.selectedLayer();
  const selImage = sel?.type === 'image' ? sel : null;
  // พื้นหลัง: เลเยอร์พื้นหลังจริง → ภาพที่คลุมหน้างาน (เช่นภาพป้ายทั้งใบที่วางเข้ามา) → ภาพที่เลือกอยู่
  const bgPick = pickBackgroundTarget(doc.layers, doc.size.widthMm, doc.size.heightMm, sel);
  const target: ImageLayer | null = tab === 'background' ? (bgPick?.layer ?? null) : tab === 'element' ? (selImage && selImage.role !== 'background' ? selImage : null) : null;
  const flatImage = tab === 'background' && !!bgPick && bgPick.via !== 'role';
  const selTexts = ed.selectedIds().filter((id) => doc.layers.find((l) => l.id === id)?.type === 'text');
  const imageReady = !!status?.imageProvider.configured;
  const layoutReady = !!(status?.layout?.configured ?? status?.claude.configured);
  const left = remainingToday(status);
  const protectedPhoto = !!target?.preserveOriginal;
  const kind: LayerEditKind = tab === 'element' ? 'element' : 'background';

  const replaceTarget = async (layerId: string, file: Blob, name: string) => {
    const a = await assets.addLocal(file, name);
    await ed.replaceImageSource(layerId, a, true, 'cover');
  };

  const runAi = async (again?: typeof last) => {
    const t = again?.tab ?? tab;
    const instruction = (again?.text ?? text).trim();
    if (instruction.length < 2) return toast('info', 'พิมพ์สิ่งที่ต้องการให้ AI ปรับก่อน');
    try {
      if (t === 'text') {
        if (!selTexts.length) throw new Error('เลือกเลเยอร์ข้อความบนงานก่อน (คลิก หรือ Shift+คลิกหลายชิ้น)');
        setBusy('AI กำลังปรับข้อความที่เลือก…');
        const r = await api.aiEdit(ed.getDocument(), selTexts, instruction);
        await ed.replaceDocument(r.document, { keepHistory: true });
        ed.select(selTexts);
        toast('success', r.summary || 'ปรับแล้ว');
        for (const w of r.warnings) toast('warning', w);
        setLast({ tab: t, text: instruction, layerId: null });
        return;
      }
      const layer = again?.layerId ? (ed.getDocument().layers.find((l) => l.id === again.layerId) as ImageLayer | undefined) ?? null : target;
      if (!layer) throw new Error(t === 'element' ? 'เลือกภาพองค์ประกอบบนงานก่อน หรือกด "สร้างองค์ประกอบใหม่"' : 'งานนี้ยังไม่มีภาพพื้นหลัง — ใช้ "สร้างพื้นหลังใหม่"');
      const srcId = assetIdFromSrc(layer.src);
      if (!srcId) throw new Error('เลเยอร์นี้ไม่ใช่ภาพ');
      setBusy('AI กำลังปรับภาพ… (ประมาณ 20–60 วินาที)');
      const serverId = await ensureServerAsset(srcId);
      const info = await api.aiLayerEdit({ assetId: serverId, prompt: instruction, preserveOriginal: layer.preserveOriginal, kind: t === 'element' ? 'element' : 'background' });
      let a = await assets.load(info.id);
      if (t === 'element') {
        try {
          a = await processAsset(a.id, [{ op: 'removeBackgroundColor', tolerance: 40, feather: 1 }], 'องค์ประกอบ-AI.png');
        } catch {
          /* ตัดพื้นไม่ได้ (ไม่ได้ใช้แอปเดสก์ท็อป/เซิร์ฟเวอร์) — ใช้ภาพพื้นขาวไปก่อน */
        }
      }
      await ed.replaceImageSource(layer.id, a, true, 'cover');
      toast('success', 'AI ปรับแล้ว — ภาพใหม่อยู่ในเลเยอร์เดิม (Ctrl+Z ย้อนกลับได้)');
      setLast({ tab: t, text: instruction, layerId: layer.id });
    } catch (e) {
      reportError(e, 'AI ปรับไม่สำเร็จ');
    } finally {
      setBusy(null);
      refresh();
    }
  };

  /** สร้างใหม่ทั้งชิ้น (ไม่ต้องมีภาพเดิม) */
  const createNew = async () => {
    const instruction = text.trim();
    if (instruction.length < 2) return toast('info', tab === 'element' ? 'พิมพ์ว่าอยากได้องค์ประกอบอะไร เช่น "ข้าวมันไก่ 1 จาน"' : 'พิมพ์ว่าอยากได้ฉากหลังแบบไหน');
    try {
      if (tab === 'background') {
        setBusy('AI กำลังสร้างพื้นหลัง (ไม่มีตัวอักษร)…');
        const info = await api.aiBackground(instruction, doc.size.widthMm, doc.size.heightMm);
        await ed.setBackgroundImage(await assets.load(info.id));
      } else {
        setBusy('AI กำลังสร้างองค์ประกอบ…');
        const res = await api.aiSignDesign({ prompt: signElementPrompt(instruction), widthMm: 100, heightMm: 100, referenceAssetIds: [], sendReferences: false });
        let a = await assets.load(res.asset.id);
        try {
          a = await processAsset(a.id, [{ op: 'removeBackgroundColor', tolerance: 40, feather: 1 }], `องค์ประกอบ-${instruction.slice(0, 20)}.png`);
        } catch {
          /* ใช้ภาพพื้นขาวไปก่อน */
        }
        await ed.addImage(a, 'graphic', undefined, false);
      }
      toast('success', 'สร้างแล้ว — ลากย้าย/ย่อขยายได้');
    } catch (e) {
      reportError(e, 'AI สร้างไม่สำเร็จ');
    } finally {
      setBusy(null);
      refresh();
    }
  };

  /** ทางฟรี: คัดลอกคำสั่ง + ภาพของเลเยอร์ไป ChatGPT แล้วรอวางผลกลับ */
  const viaChatGpt = async () => {
    const instruction = text.trim();
    if (instruction.length < 2) return toast('info', 'พิมพ์สิ่งที่ต้องการให้ AI ปรับก่อน');
    if (!target) return toast('info', tab === 'element' ? 'เลือกภาพองค์ประกอบบนงานก่อน' : 'งานนี้ยังไม่มีภาพพื้นหลัง');
    const srcId = assetIdFromSrc(target.src);
    if (!srcId) return;
    const prompt = layerEditPrompt(instruction, kind);
    let imageCopied = false;
    try {
      const a = await assets.load(srcId);
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const png = a.mime === 'image/png' ? a.blob : await toPng(a.url);
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        imageCopied = true;
      }
    } catch {
      imageCopied = false;
    }
    // ภาพอยู่ในคลิปบอร์ด → วางภาพใน ChatGPT ก่อน แล้วค่อยคัดลอกคำสั่ง (ปุ่มด้านล่าง)
    if (!imageCopied) await copyText(prompt);
    window.open(CHATGPT_URL, '_blank', 'noopener');
    setWaitingPaste(target.id);
    toast('info', imageCopied ? 'คัดลอกภาพแล้ว — วาง (Ctrl+V) ใน ChatGPT แล้วกด "คัดลอกคำสั่ง" มาวางต่อ' : 'คัดลอกคำสั่งแล้ว — แนบภาพของเลเยอร์ (คลิกขวา > บันทึกภาพ) ใน ChatGPT แล้ววางคำสั่ง');
  };

  const pasteBack = async (fromFile: boolean) => {
    if (!waitingPaste) return;
    try {
      let f: File | null = null;
      if (fromFile) f = (await pickFile('image/png,image/jpeg,image/webp', false))[0] ?? null;
      else f = await readClipboardImage();
      if (!f) return toast('info', fromFile ? 'ยังไม่ได้เลือกไฟล์' : 'ไม่พบภาพในคลิปบอร์ด — ใน ChatGPT คลิกขวาที่ภาพ > คัดลอกรูปภาพ');
      await replaceTarget(waitingPaste, f, 'ภาพจาก ChatGPT.png');
      setWaitingPaste(null);
      toast('success', 'แทนที่ภาพในเลเยอร์เดิมแล้ว (Ctrl+Z ย้อนกลับได้)');
    } catch (e) {
      reportError(e, 'วางภาพกลับไม่สำเร็จ');
    }
  };

  if (!open) {
    return (
      <button className="ailb-pill" onClick={() => setOpen(true)} title="สั่ง AI ปรับพื้นหลัง องค์ประกอบ หรือข้อความของงานนี้">
        ✨ AI ปรับงาน
      </button>
    );
  }

  const aiOk = tab === 'text' ? layoutReady : imageReady;
  return (
    <div className="ailb" role="region" aria-label="AI ปรับงาน">
      <div className="ailb-head">
        <div className="ailb-tabs" role="tablist">
          {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {TAB_LABEL[t]}
            </button>
          ))}
        </div>
        <span className="ailb-target">
          {tab === 'text'
            ? selTexts.length
              ? `ข้อความที่เลือก ${selTexts.length} ชิ้น`
              : 'เลือกข้อความบนงานก่อน'
            : target
              ? `ปรับ: ${target.name || 'ภาพ'}${bgPick?.via === 'cover' && tab === 'background' ? ' (ภาพเต็มหน้างาน)' : ''}`
              : tab === 'element'
                ? 'คลิกเลือกภาพบนงาน หรือสร้างใหม่'
                : 'ยังไม่มีภาพพื้นหลัง — คลิกเลือกภาพบนงาน หรือสร้างใหม่'}
        </span>
        {left !== null && aiOk && <span className="ailb-budget">งบวันนี้เหลือ ${left.toFixed(2)}</span>}
        <button className="ailb-x" title="ย่อแถบ" onClick={() => setOpen(false)}>
          ✕
        </button>
      </div>
      <div className="ailb-body">
        <textarea lang="th" rows={2} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} placeholder={tab === 'background' ? 'เช่น เปลี่ยนเป็นฉากร้านอาหารยามเย็น โทนส้มอบอุ่น' : tab === 'element' ? 'เช่น ทำให้ไก่ดูน่ากินขึ้น มีควันร้อน' : 'เช่น ทำให้หัวเรื่องเด่นขึ้น ใช้สีแดงขอบขาว'} />
        <div className="ailb-actions">
          <button className="btn primary" disabled={!!busy || !aiOk || protectedPhoto || (tab === 'text' ? !selTexts.length : !target)} onClick={() => void runAi()} title={!aiOk ? 'ต้องเข้าสู่ระบบและตั้ง API Key ที่ Backend' : ''}>
            {busy ? 'กำลังทำ…' : '✨ ให้ AI ปรับ (ใช้เครดิต)'}
          </button>
          {tab !== 'text' && (
            <>
              <button className="btn" disabled={!!busy || !imageReady} onClick={() => void createNew()}>
                {tab === 'background' ? 'สร้างพื้นหลังใหม่' : 'สร้างองค์ประกอบใหม่'}
              </button>
              <button className="btn" disabled={!!busy || !target || protectedPhoto} onClick={() => void viaChatGpt()}>
                ส่งไปปรับที่ ChatGPT (ฟรี)
              </button>
            </>
          )}
          {last && (
            <button className="btn" disabled={!!busy || !aiOk} onClick={() => void runAi(last)} title={`"${last.text}"`}>
              ↻ สร้างใหม่ด้วยคำสั่งเดิม
            </button>
          )}
        </div>
      </div>
      <div className="ailb-chips">
        {CHIPS[tab].map((c) => (
          <button key={c} onClick={() => setText(c)}>
            {c}
          </button>
        ))}
      </div>
      {waitingPaste && (
        <div className="ailb-paste">
          <span>ได้ภาพจาก ChatGPT แล้ว → นำกลับมาแทนที่เลเยอร์เดิม:</span>
          <button className="btn small" onClick={() => void copyText(layerEditPrompt(text, kind)).then((ok) => toast(ok ? 'success' : 'warning', ok ? 'คัดลอกคำสั่งแล้ว' : 'คัดลอกไม่ได้'))}>
            ⧉ คัดลอกคำสั่ง
          </button>
          <button className="btn small primary" onClick={() => void pasteBack(false)}>
            วางจากคลิปบอร์ด
          </button>
          <button className="btn small" onClick={() => void pasteBack(true)}>
            เลือกไฟล์
          </button>
          <button className="linklike" onClick={() => setWaitingPaste(null)}>
            ยกเลิก
          </button>
        </div>
      )}
      {!busy && !protectedPhoto && (tab === 'text' ? !selTexts.length : !target) && (
        <div className="ailb-note">
          {tab === 'text'
            ? 'ปุ่ม "ให้ AI ปรับ" ใช้ได้เมื่อเลือกเลเยอร์ข้อความบนงาน (คลิก หรือ Shift+คลิกหลายชิ้น)'
            : tab === 'element'
              ? 'ปุ่ม "ให้ AI ปรับ" และ "ส่งไปปรับที่ ChatGPT" ใช้ได้เมื่อคลิกเลือกภาพบนงานก่อน — หรือกด "สร้างองค์ประกอบใหม่"'
              : 'งานนี้ยังไม่มีภาพพื้นหลัง — คลิกเลือกภาพบนงานก่อน หรือกด "สร้างพื้นหลังใหม่"'}
        </div>
      )}
      {flatImage && !protectedPhoto && (
        <div className="ailb-note warn">
          ภาพนี้ไม่ได้แยกเลเยอร์ — ถ้ามีตัวหนังสืออยู่ในภาพ AI จะวาดใหม่ทั้งภาพและตัวหนังสือไทยมักเพี้ยน/หายได้ แนะนำใช้ "แก้ข้อความในภาพ" แยกตัวหนังสือเป็นเลเยอร์จริงก่อน แล้วค่อยปรับพื้นหลัง (Ctrl+Z ย้อนได้เสมอ)
        </div>
      )}
      {protectedPhoto && target && (
        <div className="ailb-note warn">
          ภาพนี้ตั้ง "รักษาภาพบุคคลต้นฉบับ" (ภาพที่วางเข้ามาจะตั้งให้อัตโนมัติ) — AI จึงไม่วาดใหม่ ·{' '}
          <button
            className="linklike"
            title="ใช้กับภาพกราฟิก/ป้าย/การ์ตูนที่ไม่มีใบหน้าคนจริงเท่านั้น"
            onClick={() => {
              ed.select([target.id]);
              ed.updateImage({ preserveOriginal: false });
              toast('info', 'ปิด "รักษาภาพบุคคลต้นฉบับ" ของภาพนี้แล้ว — AI ปรับได้ (เปิดคืนได้ที่แผงขวา)');
            }}
          >
            ภาพนี้ไม่มีใบหน้าคนจริง — อนุญาตให้ AI ปรับ
          </button>
        </div>
      )}
      {!user ? (
        <div className="ailb-note">เข้าสู่ระบบเซิร์ฟเวอร์ของร้านเพื่อใช้ AI ในโปรแกรม — หรือใช้ "ส่งไปปรับที่ ChatGPT" ได้ฟรี</div>
      ) : status && !aiOk ? (
        <div className="ailb-note">
          {tab === 'text' ? 'ยังไม่ได้เชื่อมต่อ AI จัดข้อความ' : 'ยังไม่ได้เชื่อมต่อ AI สร้างภาพ'} — ผู้ดูแลใส่ API Key ได้ที่ "ตั้งค่า AI" (แถบบน) · ระหว่างนี้ใช้ทางฟรีผ่าน ChatGPT ได้
        </div>
      ) : null}
      {busy && <div className="ailb-note">{busy}</div>}
    </div>
  );
}

async function toPng(url: string): Promise<Blob> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext('2d')!.drawImage(img, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('แปลงภาพไม่ได้'))), 'image/png'));
}
