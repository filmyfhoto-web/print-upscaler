import { useEffect, useState } from 'react';
import type { Layer, TextLayer, ShapeLayer, ImageLayer, TextStroke, Shadow, ImageAdjust, ImageProcessOp, PortraitAiTask } from '@natta/shared';
import { effectiveDpi, findOrphanMarks, normalizeThai, formatLength, scaleForTargetDpi, upscaledSize, maxUpscaleStrength, clampUpscaleStrength, defaultUpscaleStrength, exceedsUpscaleOutput, AI_UPSCALE_MAX_SCALE, AI_UPSCALE_MAX_TOTAL, AI_UPSCALE_MAX_OUTPUT_MP, TEXT_STYLE_PRESETS, TEXT_STYLE_GROUPS, textStyleValues, type TextStylePreset, type TextStyleGroup, fillToCss, captureTextStyle, savedTextStyleValues, newId, portraitAiOutfits, type SavedTextStyle } from '@natta/shared';
import { useEditor } from '../hooks';
import { fonts } from '../editor/fonts';
import { Field, NumberInput, ColorInput, FillEditor, Section } from './ui';
import { useApp, reportError, runBusy } from '../store/app';
import { processAsset, aiImageEdit, aiPortraitAsset, assetIdFromSrc } from '../lib/imagetools';
import { setBackgroundFromFile } from '../commands';
import { MaskPainter } from '../dialogs/MaskPainter';
import { addSavedStyle, loadSavedStyles, onSavedStylesChange, removeSavedStyle } from '../lib/textstyles';

const WEIGHT_LABEL: Record<number, string> = { 100: 'บางมาก', 200: 'บาง', 300: 'เบา', 400: 'ปกติ', 500: 'กลาง', 600: 'กึ่งหนา', 700: 'หนา', 800: 'หนามาก', 900: 'ดำ' };

function useFontList() {
  const [list, setList] = useState(fonts.families());
  useEffect(() => fonts.onChange(() => setList(fonts.families())) as () => void, []);
  return list;
}

export function PropertiesPanel() {
  const { ed, v } = useEditor();
  if (!ed) return <div className="empty">ยังไม่มีงานที่เปิดอยู่</div>;
  void v;
  const sel = ed.selectedObjects();
  if (ed.cropping) return <CropPanel />;
  if (sel.length === 0) return <DocumentPanel />;
  const layer = ed.selectedLayer();
  return (
    <div className="props">
      {sel.length > 1 && <MultiPanel count={sel.length} />}
      {layer && <GeometrySection layer={layer} />}
      {layer?.type === 'text' && <TextSection layer={layer} />}
      {layer?.type === 'shape' && <ShapeSection layer={layer} />}
      {layer?.type === 'image' && <ImageSection layer={layer} />}
      {layer && <EffectsSection layer={layer} />}
      {layer?.type === 'group' && (
        <Section title="กลุ่ม">
          <button className="btn" onClick={() => ed.ungroup()}>
            แยกกลุ่ม (Ctrl+Shift+G)
          </button>
        </Section>
      )}
    </div>
  );
}

function CropPanel() {
  const { ed } = useEditor();
  return (
    <div className="props">
      <Section title="ครอปภาพ">
        <p className="muted">ลากกรอบสีส้มเพื่อเลือกพื้นที่ที่ต้องการ แล้วกด "ใช้การครอป"</p>
        <div className="row">
          <button className="btn primary" onClick={() => ed?.finishCrop(true)}>
            ใช้การครอป (Enter)
          </button>
          <button className="btn" onClick={() => ed?.finishCrop(false)}>
            ยกเลิก (Esc)
          </button>
        </div>
      </Section>
    </div>
  );
}

function MultiPanel({ count }: { count: number }) {
  const { ed } = useEditor();
  if (!ed) return null;
  return (
    <Section title={`เลือก ${count} วัตถุ`}>
      <AlignButtons />
      <div className="row">
        <button className="btn small" disabled={count < 3} onClick={() => ed.distribute('h')} title="กระจายระยะห่างเท่ากันแนวนอน">
          ⇔ กระจายแนวนอน
        </button>
        <button className="btn small" disabled={count < 3} onClick={() => ed.distribute('v')} title="กระจายระยะห่างเท่ากันแนวตั้ง">
          ⇕ กระจายแนวตั้ง
        </button>
      </div>
      <div className="row">
        <button className="btn small" onClick={() => ed.group()}>
          จัดกลุ่ม (Ctrl+G)
        </button>
        <button className="btn small" onClick={() => ed.toggleLock()}>
          ล็อก/ปลดล็อก
        </button>
      </div>
    </Section>
  );
}

function AlignButtons() {
  const { ed } = useEditor();
  const [to, setTo] = useState<'selection' | 'page'>('page');
  if (!ed) return null;
  const n = ed.selectedObjects().length;
  const target = n > 1 ? to : 'page';
  const b = (k: Parameters<typeof ed.align>[0], label: string, icon: string) => (
    <button className="icon-btn" title={label} onClick={() => ed.align(k, target)}>
      {icon}
    </button>
  );
  return (
    <div className="align">
      {n > 1 && (
        <div className="seg small">
          <button className={to === 'page' ? 'on' : ''} onClick={() => setTo('page')}>
            เทียบหน้างาน
          </button>
          <button className={to === 'selection' ? 'on' : ''} onClick={() => setTo('selection')}>
            เทียบกันเอง
          </button>
        </div>
      )}
      <div className="row tight">
        {b('left', 'ชิดซ้าย', '⫷')}
        {b('hcenter', 'กึ่งกลางแนวนอน', '⇹')}
        {b('right', 'ชิดขวา', '⫸')}
        {b('top', 'ชิดบน', '⊤')}
        {b('vcenter', 'กึ่งกลางแนวตั้ง', '⇳')}
        {b('bottom', 'ชิดล่าง', '⊥')}
      </div>
    </div>
  );
}

function GeometrySection({ layer }: { layer: Layer }) {
  const { ed } = useEditor();
  const [lockRatio, setLockRatio] = useState(true);
  if (!ed) return null;
  const ratio = layer.width / layer.height;
  return (
    <Section
      title="ตำแหน่งและขนาด"
      right={
        <span className="row tight">
          <button className="icon-btn" title={layer.locked ? 'ปลดล็อก' : 'ล็อก'} onClick={() => ed.toggleLock()}>
            {layer.locked ? '🔒' : '🔓'}
          </button>
        </span>
      }
    >
      <AlignButtons />
      <div className="grid2">
        <Field label="X (มม.)" inline>
          <NumberInput value={layer.x} onChange={(x) => ed.updateGeometry({ x })} disabled={layer.locked} />
        </Field>
        <Field label="Y (มม.)" inline>
          <NumberInput value={layer.y} onChange={(y) => ed.updateGeometry({ y })} disabled={layer.locked} />
        </Field>
        <Field label="กว้าง" inline>
          <NumberInput value={layer.width} min={0.1} onChange={(w) => ed.updateGeometry(lockRatio || layer.type === 'text' ? { width: w, height: w / ratio } : { width: w })} disabled={layer.locked} />
        </Field>
        <Field label="สูง" inline>
          <NumberInput value={layer.height} min={0.1} onChange={(h) => ed.updateGeometry(lockRatio || layer.type === 'text' ? { height: h, width: h * ratio } : { height: h })} disabled={layer.locked} />
        </Field>
        <Field label="หมุน" inline>
          <NumberInput value={layer.rotation} onChange={(r) => ed.updateGeometry({ rotation: r })} suffix="°" disabled={layer.locked} />
        </Field>
        <label className="check">
          <input type="checkbox" checked={lockRatio} onChange={(e) => setLockRatio(e.target.checked)} disabled={layer.type === 'text'} /> ล็อกสัดส่วน
        </label>
      </div>
      <div className="muted small">
        ขนาดจริง {formatLength(layer.width, 'cm')} × {formatLength(layer.height, 'cm')}
      </div>
      <div className="row">
        <button className="btn small" onClick={() => ed.flip('x')}>
          ⇋ พลิกซ้าย-ขวา
        </button>
        <button className="btn small" onClick={() => ed.flip('y')}>
          ⇵ พลิกบน-ล่าง
        </button>
      </div>
      <div className="row">
        <button className="btn small" onClick={() => ed.zOrder('front')} title="Ctrl+Shift+]">
          ไว้หน้าสุด
        </button>
        <button className="btn small" onClick={() => ed.zOrder('forward')} title="Ctrl+]">
          เลื่อนขึ้น
        </button>
        <button className="btn small" onClick={() => ed.zOrder('backward')} title="Ctrl+[">
          เลื่อนลง
        </button>
        <button className="btn small" onClick={() => ed.zOrder('back')} title="Ctrl+Shift+[">
          ไว้หลังสุด
        </button>
      </div>
      <Field label="บทบาทเลเยอร์ (ใช้กับ AI และการตรวจงาน)" inline>
        <select value={layer.role} onChange={(e) => ed.setRole(e.target.value as Layer['role'])}>
          <option value="background">พื้นหลัง</option>
          <option value="photo">ภาพบุคคล/ภาพถ่าย</option>
          <option value="logo">โลโก้</option>
          <option value="text">ข้อความ</option>
          <option value="frame">กรอบ</option>
          <option value="graphic">กราฟิก</option>
        </select>
      </Field>
    </Section>
  );
}

/** สไตล์ที่ผู้ใช้บันทึกเอง: บันทึกจากข้อความที่เลือก → กดใช้กับข้อความอื่นได้ทุกงาน */
function SavedStyles({ layer }: { layer: TextLayer }) {
  const { ed } = useEditor();
  const [list, setList] = useState<SavedTextStyle[]>(loadSavedStyles);
  const [naming, setNaming] = useState<string | null>(null);
  useEffect(() => onSavedStylesChange(() => setList(loadSavedStyles())), []);
  if (!ed) return null;
  const toast = useApp.getState().toast;
  const save = () => {
    const name = (naming ?? '').trim();
    if (!name) return toast('error', 'ตั้งชื่อสไตล์ก่อนบันทึก');
    try {
      if (!addSavedStyle(captureTextStyle(layer, name, newId('ts')))) return toast('error', 'บันทึกได้สูงสุด 24 สไตล์ — ลบสไตล์ที่ไม่ใช้ก่อน');
    } catch (e) {
      return reportError(e);
    }
    setNaming(null);
    toast('success', `บันทึกสไตล์ "${name}" แล้ว (ใช้ได้ทุกงานในเครื่องนี้)`);
  };
  const apply = (st: SavedTextStyle) => {
    const v = savedTextStyleValues(st, layer.fontSize);
    void ed
      .updateText({ fontFamily: v.fontFamily, fontWeight: v.fontWeight, fontStyle: v.fontStyle, charSpacing: v.charSpacing, lineHeight: v.lineHeight, fill: v.fill, strokes: v.strokes })
      .then(() => ed.updateAppearance({ shadow: v.shadow }))
      .catch(reportError);
  };
  return (
    <div className="saved-styles">
      <div className="muted small">สไตล์ของฉัน</div>
      {list.length > 0 && (
        <div className="saved-style-list">
          {list.map((st) => (
            <span key={st.id} className="saved-style">
              <button
                title={`ใช้สไตล์ "${st.label}" — ฟอนต์ ${st.fontFamily} + สี + เส้นขอบ + เงา + ระยะตัวอักษร`}
                onClick={() => apply(st)}
                style={{
                  fontFamily: st.fontFamily,
                  fontWeight: st.fontWeight as number,
                  backgroundImage: typeof st.fill === 'string' ? undefined : fillToCss(st.fill),
                  color: typeof st.fill === 'string' ? st.fill : 'transparent',
                  WebkitTextStroke: st.strokes[0] ? `1px ${st.strokes[0].color}` : undefined,
                }}
              >
                {st.label}
              </button>
              <button className="x" title={`ลบสไตล์ "${st.label}"`} aria-label={`ลบสไตล์ ${st.label}`} onClick={() => removeSavedStyle(st.id)}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {naming === null ? (
        <button className="btn small" onClick={() => setNaming('')}>
          ＋ บันทึกสไตล์ของข้อความนี้
        </button>
      ) : (
        <div className="row">
          <input
            type="text"
            autoFocus
            maxLength={40}
            placeholder="ชื่อสไตล์ เช่น ป้ายร้านทอง"
            value={naming}
            onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => (e.key === 'Enter' ? save() : e.key === 'Escape' && setNaming(null))}
          />
          <button className="btn small primary" onClick={save}>
            บันทึก
          </button>
          <button className="btn small" onClick={() => setNaming(null)}>
            ยกเลิก
          </button>
        </div>
      )}
    </div>
  );
}

/** การ์ดตัวอย่างสไตล์: เส้นขอบชั้นนอก/ใน + เงา ตามค่าจริงของสไตล์ (ย่อส่วน) */
export function StyleSample({ p, size = 24 }: { p: Pick<TextStylePreset, 'fill' | 'strokes' | 'shadow'>; size?: number }) {
  const outer = p.strokes[0];
  const inner = p.strokes[1];
  const sw = (r: number) => Math.max(1, Math.min(size * 0.22, r * size * 1.6));
  const filter = p.shadow ? `drop-shadow(${(p.shadow.offsetX * size).toFixed(1)}px ${(p.shadow.offsetY * size).toFixed(1)}px ${(p.shadow.blur * size).toFixed(1)}px ${p.shadow.color})` : undefined;
  const stroke = inner ?? outer;
  return (
    <span className="ts-sample-wrap" style={{ fontSize: size, filter }}>
      {inner && outer && (
        <span className="ts-sample ts-under" aria-hidden style={{ color: outer.color, WebkitTextStroke: `${sw(outer.ratio)}px ${outer.color}` }}>
          สวย
        </span>
      )}
      <span
        className="ts-sample"
        style={{
          backgroundImage: typeof p.fill === 'string' ? undefined : fillToCss(p.fill),
          color: typeof p.fill === 'string' ? p.fill : 'transparent',
          WebkitTextStroke: stroke ? `${sw(stroke.ratio)}px ${stroke.color}` : undefined,
        }}
      >
        สวย
      </span>
    </span>
  );
}

/** สไตล์สำเร็จรูป (กรองตามหมวด) — กดครั้งเดียวได้สี + เส้นขอบหลายชั้น + เงา เป็นค่าจริงที่แก้ต่อได้ */
function PresetStyles({ layer }: { layer: TextLayer }) {
  const { ed } = useEditor();
  const [group, setGroup] = useState<TextStyleGroup | 'all'>('all');
  if (!ed) return null;
  const list = group === 'all' ? TEXT_STYLE_PRESETS : TEXT_STYLE_PRESETS.filter((p) => p.group === group);
  return (
    <>
      <div className="ts-groups">
        <button className={group === 'all' ? 'on' : ''} onClick={() => setGroup('all')}>
          ทั้งหมด {TEXT_STYLE_PRESETS.length}
        </button>
        {TEXT_STYLE_GROUPS.map((g) => (
          <button key={g.id} className={group === g.id ? 'on' : ''} onClick={() => setGroup(g.id)}>
            {g.label}
          </button>
        ))}
      </div>
      <div className="text-styles">
        {list.map((p) => (
          <button
            key={p.id}
            title={`ใช้สไตล์ ${p.label} (สี + เส้นขอบ ${p.strokes.length} ชั้น${p.shadow ? ' + เงา' : ''} — แก้ต่อได้ / ย้อนกลับ Ctrl+Z)`}
            style={{ background: p.tile }}
            onClick={() => {
              const v = textStyleValues(p, layer.fontSize);
              void ed.updateText({ fill: v.fill, strokes: v.strokes }).then(() => ed.updateAppearance({ shadow: v.shadow }));
            }}
          >
            <StyleSample p={p} />
            <small style={{ color: isLightTile(p.tile) ? '#1A1A1A' : '#FFFFFF' }}>{p.label}</small>
          </button>
        ))}
      </div>
    </>
  );
}

function isLightTile(hex: string): boolean {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

function TextSection({ layer }: { layer: TextLayer }) {
  const { ed } = useEditor();
  const families = useFontList();
  const [draft, setDraft] = useState(layer.text);
  useEffect(() => setDraft(layer.text), [layer.id, layer.text]);
  if (!ed) return null;
  const weights = fonts.weights(layer.fontFamily);
  const orphans = findOrphanMarks(layer.text);
  const needsFix = normalizeThai(layer.text) !== layer.text;
  const fontOk = fonts.has(layer.fontFamily);
  return (
    <>
      <Section title="ข้อความ">
        <textarea
          className="text-edit"
          value={draft}
          rows={Math.min(6, draft.split('\n').length + 1)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft !== layer.text && ed.updateText({ text: draft })}
          lang="th"
        />
        {(orphans.length > 0 || needsFix) && (
          <div className="warn">
            ⚠ พบสระ/วรรณยุกต์ผิดตำแหน่ง{orphans.length ? ` ${orphans.length} จุด` : ''}
            {needsFix && (
              <button className="btn small" onClick={() => useApp.getState().toast('info', `แก้ไข ${ed.fixThaiOrder()} ข้อความ`)}>
                แก้ลำดับอัตโนมัติ
              </button>
            )}
          </div>
        )}
        <Field label="ฟอนต์">
          <select value={layer.fontFamily} onChange={(e) => void ed.updateText({ fontFamily: e.target.value })} style={{ fontFamily: layer.fontFamily }}>
            {!fontOk && <option value={layer.fontFamily}>{layer.fontFamily} (ไม่พบฟอนต์!)</option>}
            {families.map((f) => (
              <option key={f} value={f} style={{ fontFamily: f }}>
                {f}
                {fonts.isBundled(f) ? '' : ' (อัปโหลด)'}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid2">
          <Field label="ขนาด (pt)" inline>
            <NumberInput value={layer.fontSize} min={1} max={5000} onChange={(s) => void ed.updateText({ fontSize: s })} />
          </Field>
          <Field label="น้ำหนัก" inline>
            <select value={String(layer.fontWeight)} onChange={(e) => void ed.updateText({ fontWeight: Number(e.target.value) })}>
              {weights.map((w) => (
                <option key={w} value={w}>
                  {w} {WEIGHT_LABEL[w] ?? ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="ระยะตัวอักษร" inline>
            <NumberInput value={layer.charSpacing} step={10} digits={0} onChange={(c) => void ed.updateText({ charSpacing: c })} />
          </Field>
          <Field label="ระยะบรรทัด" inline>
            <NumberInput value={layer.lineHeight} step={0.05} digits={2} min={0.5} max={4} onChange={(h) => void ed.updateText({ lineHeight: h })} />
          </Field>
        </div>
        <div className="row">
          <div className="seg small">
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={layer.textAlign === a ? 'on' : ''} onClick={() => void ed.updateText({ textAlign: a })}>
                {a === 'left' ? 'ชิดซ้าย' : a === 'center' ? 'กึ่งกลาง' : 'ชิดขวา'}
              </button>
            ))}
          </div>
          <button className={`icon-btn ${layer.fontStyle === 'italic' ? 'on' : ''}`} title="ตัวเอียง" onClick={() => void ed.updateText({ fontStyle: layer.fontStyle === 'italic' ? 'normal' : 'italic' })}>
            <i>I</i>
          </button>
          <button className={`icon-btn ${layer.underline ? 'on' : ''}`} title="ขีดเส้นใต้" onClick={() => void ed.updateText({ underline: !layer.underline })}>
            <u>U</u>
          </button>
        </div>
        <Field label={`ข้อความโค้ง (${layer.curve})`}>
          <input type="range" min={-100} max={100} value={layer.curve} onChange={(e) => void ed.updateText({ curve: Number(e.target.value) })} disabled={layer.text.includes('\n')} />
        </Field>
        {layer.text.includes('\n') && layer.curve === 0 && <div className="muted small">ข้อความโค้งใช้ได้กับข้อความบรรทัดเดียว</div>}
      </Section>
      <Section title="สไตล์สำเร็จรูป">
        <PresetStyles layer={layer} />
        <SavedStyles layer={layer} />
      </Section>
      <Section title="สีตัวอักษร">
        <FillEditor value={layer.fill} onChange={(f) => f && void ed.updateText({ fill: f })} />
      </Section>
      <StrokesSection strokes={layer.strokes} onChange={(s) => void ed.updateText({ strokes: s })} fontSizePt={layer.fontSize} />
    </>
  );
}

function StrokesSection({ strokes, onChange, fontSizePt }: { strokes: TextStroke[]; onChange: (s: TextStroke[]) => void; fontSizePt: number }) {
  const defaultWidth = Math.max(0.2, Math.round(fontSizePt * 0.3528 * 0.06 * 10) / 10);
  return (
    <Section
      title={`เส้นขอบตัวอักษร (${strokes.length} ชั้น)`}
      right={
        strokes.length < 6 && (
          <button className="btn small" onClick={() => onChange([...strokes, { color: strokes.length % 2 ? '#102A43' : '#FFFFFF', width: (strokes[strokes.length - 1]?.width ?? 0) + defaultWidth }].sort((a, b) => b.width - a.width))}>
            + เพิ่มชั้น
          </button>
        )
      }
    >
      {strokes.length === 0 && <div className="muted small">ไม่มีเส้นขอบ — กด "เพิ่มชั้น" เพื่อเพิ่มเส้นขอบหลายชั้น</div>}
      {strokes.map((s, i) => (
        <div className="row" key={i}>
          <span className="muted small">ชั้น {i + 1}</span>
          <ColorInput value={s.color} onChange={(c) => onChange(strokes.map((x, j) => (j === i ? { ...x, color: c } : x)))} />
          <NumberInput value={s.width} min={0} step={0.1} digits={2} suffix="มม." onChange={(w) => onChange(strokes.map((x, j) => (j === i ? { ...x, width: w } : x)).sort((a, b) => b.width - a.width))} />
          <button className="icon-btn" title="ลบชั้นนี้" onClick={() => onChange(strokes.filter((_, j) => j !== i))}>
            −
          </button>
        </div>
      ))}
      {strokes.length > 1 && <div className="muted small">ชั้นที่ 1 อยู่นอกสุด (กว้างที่สุด)</div>}
    </Section>
  );
}

function ShapeSection({ layer }: { layer: ShapeLayer }) {
  const { ed } = useEditor();
  if (!ed) return null;
  return (
    <Section title="รูปทรง">
      {layer.shape !== 'line' && (
        <Field label="สีพื้น">
          <FillEditor value={layer.fill} allowNone onChange={(f) => ed.updateAppearance({ fill: f })} />
        </Field>
      )}
      <div className="grid2">
        <Field label="สีเส้น" inline>
          <span className="row tight">
            <input type="checkbox" checked={!!layer.stroke} onChange={(e) => ed.updateAppearance({ stroke: e.target.checked ? '#102A43' : null, strokeWidth: Math.max(layer.strokeWidth, 0.5) })} />
            {layer.stroke && <ColorInput value={layer.stroke} onChange={(c) => ed.updateAppearance({ stroke: c })} />}
          </span>
        </Field>
        {layer.stroke && (
          <Field label="ความหนาเส้น" inline>
            <NumberInput value={layer.strokeWidth} min={0} step={0.1} digits={2} suffix="มม." onChange={(w) => ed.updateAppearance({ strokeWidth: w })} />
          </Field>
        )}
        {layer.stroke && (
          <Field label="เส้นประ" inline>
            <select value={layer.strokeDash ? 'dash' : 'solid'} onChange={(e) => ed.updateAppearance({ strokeDash: e.target.value === 'dash' ? [layer.strokeWidth * 3, layer.strokeWidth * 2] : null })}>
              <option value="solid">เส้นทึบ</option>
              <option value="dash">เส้นประ</option>
            </select>
          </Field>
        )}
        {layer.shape === 'rect' && (
          <Field label="มุมโค้ง" inline>
            <NumberInput value={layer.cornerRadius} min={0} suffix="มม." onChange={(r) => ed.updateAppearance({ cornerRadius: r })} />
          </Field>
        )}
      </div>
    </Section>
  );
}

/** ขยายภาพ: AI (Real-ESRGAN ในเครื่อง) หรือคำนวณ (Lanczos) — เลือกอัตราขยายเองหรือให้ได้ DPI ของงาน */
function UpscaleSection({ layer, dpi, run }: { layer: ImageLayer; dpi: number; run: (label: string, ops: ImageProcessOp[]) => Promise<unknown> | void }) {
  const { ed } = useEditor();
  const [method, setMethod] = useState<'ai' | 'lanczos'>('ai');
  const [choice, setChoice] = useState<'auto' | number>('auto');
  const [strength, setStrength] = useState(() => defaultUpscaleStrength(layer.preserveOriginal));
  if (!ed) return null;
  const docDpi = ed.doc.size.dpi;
  // AI: ขยายด้วยโมเดล ×4 แล้วขยายต่อแบบคำนวณได้ถึง ×16 (งานป้าย) · ภาพบุคคลที่รักษาใบหน้า จำกัด ×4 · Lanczos สูงสุด ×8
  const maxScale = method === 'lanczos' ? 8 : layer.preserveOriginal ? AI_UPSCALE_MAX_SCALE : AI_UPSCALE_MAX_TOTAL;
  const auto = scaleForTargetDpi(dpi, docDpi, maxScale);
  const scale = choice === 'auto' ? auto : Math.min(maxScale, choice);
  const options = [1.5, 2, 3, 4, 6, 8, 12, 16].filter((f) => f <= maxScale);
  const overOutput = method === 'ai' && exceedsUpscaleOutput(layer.naturalWidth, layer.naturalHeight, scale);
  const out = upscaledSize(layer.naturalWidth, layer.naturalHeight, scale);
  const maxS = maxUpscaleStrength(layer.preserveOriginal);
  const k = clampUpscaleStrength(strength, layer.preserveOriginal);
  const label = method === 'ai' ? `กำลังขยายภาพด้วย AI ×${scale}…` : `กำลังขยายภาพ ×${scale}…`;
  return (
    <Section title="ขยายภาพ (เพิ่มความละเอียด)" defaultOpen={dpi < docDpi}>
      <div className="muted small">
        ตอนนี้ {dpi} DPI บนงาน · งานตั้งไว้ {docDpi} DPI
      </div>
      <Field label="วิธีขยาย">
        <div className="seg">
          <button className={method === 'ai' ? 'on' : ''} onClick={() => setMethod('ai')}>
            AI (แนะนำ)
          </button>
          <button className={method === 'lanczos' ? 'on' : ''} onClick={() => setMethod('lanczos')}>
            คำนวณ (Lanczos)
          </button>
        </div>
      </Field>
      <Field label="อัตราขยาย">
        <select value={String(choice)} onChange={(e) => setChoice(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}>
          <option value="auto">{auto > 1 ? `ให้ได้ ${docDpi} DPI (×${auto})` : `ละเอียดพอแล้ว (${docDpi} DPI)`}</option>
          {options.map((f) => (
            <option key={f} value={f}>
              ×{f}
            </option>
          ))}
        </select>
      </Field>
      <div className="muted small">
        ผลลัพธ์ {out.width}×{out.height} px ≈ {Math.round(dpi * scale)} DPI
        {choice === 'auto' && auto >= maxScale && Math.round(dpi * maxScale) < docDpi && ` — ภาพเล็กมาก ขยายสูงสุด ×${maxScale} ยังไม่ถึง DPI ของงาน`}
        {method === 'ai' && scale > AI_UPSCALE_MAX_SCALE && ` · เกิน ×${AI_UPSCALE_MAX_SCALE}: AI ขยาย ×${AI_UPSCALE_MAX_SCALE} แล้วขยายต่อแบบคำนวณ`}
      </div>
      {overOutput && <div className="warn-text small">ภาพหลังขยายเกิน {AI_UPSCALE_MAX_OUTPUT_MP} ล้านพิกเซล — ลดอัตราขยาย หรือลด DPI ของงาน (ป้ายที่ดูจากไกลใช้ 72–100 DPI ได้)</div>}
      {method === 'ai' && (
        <>
          <Field label={`ความแรง AI: ${Math.round(k * 100)}%`} hint="ต่ำ = ใกล้ภาพเดิม (นุ่ม) · สูง = คมขึ้น แต่ AI เติมรายละเอียดมากขึ้น">
            <input type="range" min={0} max={Math.round(maxS * 100)} value={Math.round(k * 100)} onChange={(e) => setStrength(Number(e.target.value) / 100)} />
          </Field>
          {layer.preserveOriginal && (
            <div className="warn-text small">ภาพนี้ตั้งเป็น "รักษาภาพบุคคลต้นฉบับ" — จำกัดความแรง AI ไม่เกิน {Math.round(maxS * 100)}% เพื่อไม่ให้ใบหน้าเปลี่ยน</div>
          )}
        </>
      )}
      <div className="row">
        <button
          className="btn small primary"
          disabled={scale <= 1 || overOutput}
          onClick={() => void run(label, method === 'ai' ? [{ op: 'upscaleAi', scale, strength: k }] : [{ op: 'upscale', factor: scale }])}
        >
          ขยายภาพ
        </button>
        {method === 'ai' && (
          <button
            className="btn small"
            title="ลบรอยแตก JPEG/ขอบเบลอ โดยไม่เปลี่ยนขนาดภาพ — เหมาะกับป้าย/โลโก้ที่ละเอียดพอแล้วแต่ไม่คม"
            onClick={() => void run('กำลังปรับชัดด้วย AI…', [{ op: 'upscaleAi', scale: 1, strength: k }])}
          >
            ปรับชัด (ไม่ขยาย)
          </button>
        )}
      </div>
      <div className="muted small">
        {method === 'ai'
          ? 'AI (Real-ESRGAN) รันในเครื่อง/เซิร์ฟเวอร์ของร้าน ไม่ส่งรูปออกภายนอก ไม่มีค่าใช้จ่าย — AI เติมรายละเอียดที่ไม่มีในภาพเดิม ตรวจผลก่อนพิมพ์ (Ctrl+Z ย้อนได้) · ภาพเกิน 4 ล้านพิกเซลให้ใช้แบบคำนวณ'
          : 'ขยายแบบคำนวณ ไม่สร้างรายละเอียดใหม่ ใบหน้าไม่เปลี่ยน แต่ภาพจะนุ่มลง'}
      </div>
    </Section>
  );
}

function ImageSection({ layer }: { layer: ImageLayer }) {
  const { ed } = useEditor();
  const [tol, setTol] = useState(30);
  const [ext, setExt] = useState({ top: 0, right: 0, bottom: 0, left: 0, mode: 'mirror' as 'mirror' | 'edge' | 'blur' | 'color' });
  const [aiPrompt, setAiPrompt] = useState('');
  const [painting, setPainting] = useState(false);
  const [pConsent, setPConsent] = useState(false);
  const [pOutfit, setPOutfit] = useState('suit-navy');
  const [pExtra, setPExtra] = useState('');
  const [pSubject, setPSubject] = useState('');
  if (!ed) return null;
  const dpi = Math.round(effectiveDpi(layer));
  const assetId = assetIdFromSrc(layer.src);
  const adjust: ImageAdjust = { brightness: 0, contrast: 0, saturation: 0, blur: 0, grayscale: false, ...(ed.selectedMeta()?.adjust ?? {}) };
  const dpiClass = dpi >= 150 ? 'ok' : dpi >= 100 ? 'warn' : 'bad';

  const run = (label: string, ops: Parameters<typeof processAsset>[1], keepCrop = true) =>
    runBusy(label, async () => {
      if (!assetId) throw new Error('ภาพนี้ไม่ได้อยู่ในคลัง');
      const a = await processAsset(assetId, ops, `${layer.name} (${label.replace('กำลัง', '').replace('…', '')})`);
      await ed.replaceImageSource(layer.id, a, keepCrop);
      useApp.getState().toast('success', `${label.replace('กำลัง', '').replace('…', '')} เสร็จแล้ว (${a.width}×${a.height} px)`);
    });

  // แปลงระยะขยาย มม. → พิกเซลของภาพ
  const pxPerMm = (layer.crop?.width ?? layer.naturalWidth) / layer.width;

  return (
    <>
      <Section title="รูปภาพ">
        <div className={`dpi-badge ${dpiClass}`}>
          ความละเอียดจริงบนงาน: {Math.round(dpi)} DPI ({layer.naturalWidth}×{layer.naturalHeight} px)
          {dpi < 100 && ' — ต่ำเกินไปสำหรับงานพิมพ์ระยะใกล้'}
        </div>
        <label className="check">
          <input type="checkbox" checked={layer.preserveOriginal} onChange={(e) => ed.updateImage({ preserveOriginal: e.target.checked })} />
          รักษาภาพบุคคลต้นฉบับ (ห้าม AI สร้าง/แก้ใบหน้าใหม่)
        </label>
        <Field label="ทรงภาพ" inline>
          <select value={layer.mask} onChange={(e) => ed.updateImage({ mask: e.target.value as ImageLayer['mask'] })}>
            <option value="none">สี่เหลี่ยม</option>
            <option value="circle">วงกลม</option>
            <option value="ellipse">วงรี</option>
          </select>
        </Field>
        {layer.mask === 'none' && (
          <Field label="มุมโค้ง" inline>
            <NumberInput value={layer.cornerRadius} min={0} suffix="มม." onChange={(r) => ed.updateAppearance({ cornerRadius: r })} />
          </Field>
        )}
        <div className="row">
          <button
            className="btn small"
            onClick={() => {
              const err = ed.startCrop();
              if (err) useApp.getState().toast('warning', err);
            }}
          >
            ✂ ครอป
          </button>
          <button className="btn small" onClick={() => void setBackgroundFromFile()}>
            ตั้งภาพอื่นเป็นพื้นหลัง
          </button>
        </div>
        <button
          className="btn small"
          title="ข้อความในภาพแตก/เบลอ หรือ AI ขยายแล้วเพี้ยน — แทนด้วยตัวอักษรจริง คมทุกขนาดและถูกต้องทุกตัว"
          onClick={() => useApp.getState().openDialog('textReplace', { layerId: layer.id })}
        >
          Aa แทนข้อความในภาพด้วยตัวอักษรจริง
        </button>
        <button
          className="btn small"
          title="โลโก้/กราฟิกสีเรียบ → SVG เวกเตอร์จริง ขยายได้ไม่แตก (ลากเส้นในเครื่อง)"
          onClick={() => useApp.getState().openDialog('vectorize', { layerId: layer.id })}
        >
          ⟁ แปลงเป็นเวกเตอร์ (SVG)
        </button>
        <button
          className="btn small"
          title="เส้นตัดรอบภาพสำหรับสติกเกอร์ไดคัท (ขยายจากขอบโปร่งใสของภาพ) พร้อมขอบขาว"
          onClick={() => useApp.getState().openDialog('diecut', { layerId: layer.id })}
        >
          ✂ สร้างเส้นไดคัท (สติกเกอร์)
        </button>
        <button
          className="btn small"
          title="ลบฝุ่น/รอยขีด แก้ภาพซีด/อมเหลือง ลดเกรน ปรับชัด — ทำในเครื่อง ไม่สร้างใบหน้าใหม่"
          onClick={() => useApp.getState().openDialog('restore', { layerId: layer.id })}
        >
          🩹 ซ่อมภาพเก่า
        </button>
      </Section>
      <Section title="ปรับแสงและสี (แก้ไขย้อนกลับได้)">
        {(['brightness', 'contrast', 'saturation'] as const).map((k) => (
          <Field key={k} label={`${{ brightness: 'ความสว่าง', contrast: 'คอนทราสต์', saturation: 'ความอิ่มสี' }[k]} (${Math.round(adjust[k] * 100)})`}>
            <input type="range" min={-100} max={100} value={Math.round(adjust[k] * 100)} onChange={(e) => ed.updateImage({ adjust: { ...adjust, [k]: Number(e.target.value) / 100 } })} />
          </Field>
        ))}
        <Field label={`เบลอ (${Math.round(adjust.blur * 100)})`}>
          <input type="range" min={0} max={100} value={Math.round(adjust.blur * 100)} onChange={(e) => ed.updateImage({ adjust: { ...adjust, blur: Number(e.target.value) / 100 } })} />
        </Field>
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={adjust.grayscale} onChange={(e) => ed.updateImage({ adjust: { ...adjust, grayscale: e.target.checked } })} /> ขาวดำ
          </label>
          <button className="btn small" onClick={() => ed.updateImage({ adjust: { brightness: 0, contrast: 0, saturation: 0, blur: 0, grayscale: false } })}>
            รีเซ็ต
          </button>
        </div>
      </Section>
      <UpscaleSection layer={layer} dpi={dpi} run={run} />
      <Section title="ประมวลผลภาพ (ทำในเครื่อง — ไม่เปลี่ยนใบหน้า)" defaultOpen={false}>
        <p className="muted small">สร้างไฟล์ภาพใหม่แทนที่ภาพเดิมบนงาน (ย้อนกลับได้ด้วย Ctrl+Z)</p>
        <div className="row">
          <button className="btn small" onClick={() => void run('กำลังเพิ่มความคมชัด…', [{ op: 'sharpen', sigma: 1, amount: 1 }])}>
            เพิ่มความคม
          </button>
          <button className="btn small" onClick={() => void run('กำลังลดนอยส์…', [{ op: 'denoise', strength: 1 }])}>
            ลดนอยส์
          </button>
          <button className="btn small" onClick={() => void run('กำลังปรับแสงอัตโนมัติ…', [{ op: 'autoLevels' }])}>
            ปรับแสงอัตโนมัติ
          </button>
        </div>
        <div className="row">
          <span className="muted small">ความคลาดเคลื่อนสี</span>
          <NumberInput value={tol} min={1} max={200} digits={0} onChange={setTol} />
          <button className="btn small" onClick={() => void run('กำลังลบพื้นหลัง…', [{ op: 'removeBackgroundColor', tolerance: tol, feather: 1 }])}>
            ลบพื้นหลังสีเรียบ
          </button>
        </div>
        <div className="muted small">ลบพื้นหลังที่เป็นสีเดียวต่อเนื่องจากขอบภาพ (เช่น ฉากถ่ายรูป) — ไม่เหมาะกับพื้นหลังที่ซับซ้อน</div>
        <div className="row">
          <button className="btn small" onClick={() => void run('กำลังตัดคนออกจากฉากด้วย AI…', [{ op: 'removeBackgroundAi' }])}>
            ตัดคนออกจากฉาก (AI)
          </button>
        </div>
        <div className="muted small">โมเดล AI ตัดคน (MODNet) รันในเครื่อง/เซิร์ฟเวอร์ของร้าน ไม่ส่งรูปออกภายนอก — เหมาะกับภาพบุคคล ไม่เหมาะกับภาพสินค้า/สิ่งของ</div>
        <h4>ขยายพื้นหลัง (มม.)</h4>
        <div className="grid4">
          {(['top', 'right', 'bottom', 'left'] as const).map((k) => (
            <Field key={k} label={{ top: 'บน', right: 'ขวา', bottom: 'ล่าง', left: 'ซ้าย' }[k]} inline>
              <NumberInput value={ext[k]} min={0} onChange={(val) => setExt({ ...ext, [k]: val })} />
            </Field>
          ))}
        </div>
        <div className="row">
          <select value={ext.mode} onChange={(e) => setExt({ ...ext, mode: e.target.value as typeof ext.mode })}>
            <option value="mirror">สะท้อนขอบ</option>
            <option value="edge">ยืดสีขอบ</option>
            <option value="blur">ขอบเบลอ</option>
          </select>
          <button
            className="btn small"
            disabled={!ext.top && !ext.right && !ext.bottom && !ext.left}
            onClick={() =>
              void runBusy('กำลังขยายพื้นหลัง…', async () => {
                if (!assetId) return;
                const a = await processAsset(assetId, [{ op: 'extendCanvas', top: ext.top * pxPerMm, right: ext.right * pxPerMm, bottom: ext.bottom * pxPerMm, left: ext.left * pxPerMm, mode: ext.mode }], `${layer.name} (ขยายพื้นหลัง)`);
                await applyExtended(layer, a, ext);
              })
            }
          >
            ขยาย (ไม่ใช้ AI)
          </button>
        </div>
      </Section>
      <Section title="AI แต่งภาพบุคคล / สินค้า (ใบหน้าเดิม)" defaultOpen={false}>
        <p className="muted small">ใช้ AI ของร้าน (มีค่าใช้จ่ายตามงบ AI) — ศีรษะและใบหน้าเป็นพิกเซลเดิมเสมอ ไม่สร้างหน้าใหม่</p>
        <label className="check">
          <input type="checkbox" checked={pConsent} onChange={(e) => setPConsent(e.target.checked)} /> ยินยอมส่งรูปนี้ให้ AI
        </label>
        <Field label="ชุด">
          <select value={pOutfit} onChange={(e) => setPOutfit(e.target.value)}>
            {portraitAiOutfits().map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="รายละเอียดเพิ่ม (ถ้ามี)">
          <input type="text" value={pExtra} onChange={(e) => setPExtra(e.target.value)} placeholder="เช่น แถบครุยสีชมพู, เนคไทสีแดง" />
        </Field>
        <div className="row">
          <button className="btn small" disabled={!pConsent} onClick={() => void portraitAi('outfit', 'AI กำลังเปลี่ยนชุด…')}>
            👔 เปลี่ยนชุดด้วย AI
          </button>
          <button className="btn small" disabled={!pConsent} onClick={() => void portraitAi('colorize', 'AI กำลังลงสีภาพ…')}>
            🎨 ลงสีภาพขาวดำ
          </button>
        </div>
        <Field label="สิ่งของที่จะตัด (ถ้ามี)">
          <input type="text" value={pSubject} onChange={(e) => setPSubject(e.target.value)} placeholder="เช่น ขวดน้ำ, กล่องสินค้า, รถยนต์" />
        </Field>
        <button className="btn small" disabled={!pConsent} onClick={() => void portraitAi('cutout', 'AI กำลังตัดสิ่งของออกจากฉาก…')}>
          ✂ ตัดสิ่งของ/สินค้าออกจากฉาก (AI)
        </button>
        <div className="muted small">เปลี่ยนชุด: AI วาดเฉพาะลำตัวใต้คอ · ลงสี: ใช้เฉพาะสีจาก AI ความสว่างเป็นของเดิม · ตัดสิ่งของ: AI หาขอบ แล้วตัดจากพิกเซลต้นฉบับ</div>
      </Section>
      <Section title="AI แก้ไขภาพ (มีค่าใช้จ่าย)" defaultOpen={false}>
        <Field label="คำสั่ง (ภาษาไทยได้)">
          <input type="text" value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} placeholder="เช่น เปลี่ยนท้องฟ้าเป็นสีส้มยามเย็น" />
        </Field>
        <div className="row">
          <button
            className="btn small"
            disabled={layer.preserveOriginal}
            title={layer.preserveOriginal ? 'ภาพนี้ตั้งเป็นรักษาภาพต้นฉบับ' : ''}
            onClick={() => setPainting(true)}
          >
            แก้บางส่วน (ระบายพื้นที่)
          </button>
          <button
            className="btn small"
            disabled={!ext.top && !ext.right && !ext.bottom && !ext.left}
            onClick={() =>
              void runBusy('AI กำลังขยายฉากหลัง…', async () => {
                if (!assetId) return;
                const a = await aiImageEdit(assetId, { mode: 'outpaint', prompt: aiPrompt, extend: { top: ext.top * pxPerMm, right: ext.right * pxPerMm, bottom: ext.bottom * pxPerMm, left: ext.left * pxPerMm }, preserveOriginal: layer.preserveOriginal });
                await applyExtended(layer, a, ext);
              })
            }
          >
            AI ขยายฉากหลังตามระยะด้านบน
          </button>
        </div>
        <div className="muted small">AI ขยายฉากหลัง: ภาพต้นฉบับความละเอียดเต็มถูกวางทับกลับตรงกลาง บุคคลจึงเป็นของจริง 100%</div>
        {layer.preserveOriginal && <div className="muted small">ภาพนี้ตั้งเป็น "รักษาภาพบุคคลต้นฉบับ" จึงปิดการแก้บางส่วนด้วย AI</div>}
      </Section>
      {painting && assetId && (
        <MaskPainter
          assetId={assetId}
          onClose={() => setPainting(false)}
          onApply={(mask) =>
            void runBusy('AI กำลังแก้ไขภาพบางส่วน…', async () => {
              setPainting(false);
              const a = await aiImageEdit(assetId, { mode: 'inpaint', prompt: aiPrompt || 'เติมพื้นที่ให้กลมกลืนกับภาพ', mask, preserveOriginal: layer.preserveOriginal });
              await ed.replaceImageSource(layer.id, a);
            })
          }
        />
      )}
    </>
  );

  async function portraitAi(task: PortraitAiTask, label: string) {
    await runBusy(label, async () => {
      if (!assetId) throw new Error('ภาพนี้ไม่ได้อยู่ในคลัง');
      if (!ed) return;
      const r = await aiPortraitAsset(assetId, { task, outfitId: task === 'outfit' ? pOutfit : undefined, extra: task === 'outfit' ? pExtra : undefined, subject: task === 'cutout' ? pSubject : undefined, sendPhotosToAi: pConsent });
      await ed.replaceImageSource(layer.id, r.asset, true);
      useApp.getState().toast('success', `${label.replace('AI กำลัง', '').replace('…', '')}เสร็จแล้ว — ${r.notes[0] ?? 'ตรวจผลก่อนใช้งาน'}`);
    });
  }

  async function applyExtended(l: ImageLayer, a: Awaited<ReturnType<typeof processAsset>>, e: typeof ext) {
    if (!ed) return;
    // ขยายกรอบตามระยะ มม. ที่เพิ่ม (คงตำแหน่งภาพเดิม)
    await ed.replaceImageSource(l.id, a, false);
    const moved = ed.selectedLayer();
    if (moved) ed.updateGeometry({ x: l.x - e.left, y: l.y - e.top, width: l.width + e.left + e.right, height: l.height + e.top + e.bottom });
  }
}

function EffectsSection({ layer }: { layer: Layer }) {
  const { ed } = useEditor();
  if (!ed) return null;
  const sh: Shadow = layer.shadow ?? { color: '#00000080', blur: 2, offsetX: 1, offsetY: 1 };
  return (
    <Section title="เอฟเฟกต์" defaultOpen={!!layer.shadow || layer.opacity < 1}>
      <Field label={`ความทึบ (${Math.round(layer.opacity * 100)}%)`}>
        <input type="range" min={0} max={100} value={Math.round(layer.opacity * 100)} onChange={(e) => ed.updateAppearance({ opacity: Number(e.target.value) / 100 })} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={!!layer.shadow} onChange={(e) => ed.updateAppearance({ shadow: e.target.checked ? sh : null })} /> เงา
      </label>
      {layer.shadow && (
        <div className="grid2">
          <Field label="สีเงา" inline>
            <ColorInput value={sh.color.length === 9 || sh.color.length === 7 ? sh.color : '#00000080'} onChange={(c) => ed.updateAppearance({ shadow: { ...sh, color: c } })} />
          </Field>
          <Field label="ความเบลอ" inline>
            <NumberInput value={sh.blur} min={0} step={0.5} suffix="มม." onChange={(b) => ed.updateAppearance({ shadow: { ...sh, blur: b } })} />
          </Field>
          <Field label="ระยะ X" inline>
            <NumberInput value={sh.offsetX} step={0.5} suffix="มม." onChange={(x) => ed.updateAppearance({ shadow: { ...sh, offsetX: x } })} />
          </Field>
          <Field label="ระยะ Y" inline>
            <NumberInput value={sh.offsetY} step={0.5} suffix="มม." onChange={(y) => ed.updateAppearance({ shadow: { ...sh, offsetY: y } })} />
          </Field>
        </div>
      )}
    </Section>
  );
}

function DocumentPanel() {
  const { ed } = useEditor();
  if (!ed) return null;
  const d = ed.doc;
  return (
    <div className="props">
      <Section title="งานออกแบบ">
        <Field label="ชื่องาน">
          <input type="text" value={d.name} onChange={(e) => ed.updateDocumentSettings({ name: e.target.value || 'งานออกแบบ' })} />
        </Field>
        <div className="doc-size-chip">
          <b>
            {formatLength(d.size.widthMm, 'cm')} × {formatLength(d.size.heightMm, 'cm')}
          </b>
          <span>{d.size.dpi} DPI</span>
        </div>
        <div className="grid3">
          <Field label="ตัดตก" inline>
            <NumberInput value={d.bleedMm} min={0} max={100} suffix="มม." onChange={(b) => ed.updateDocumentSettings({ bleedMm: b })} />
          </Field>
          <Field label="Safe Zone" inline>
            <NumberInput value={d.safeMm} min={0} max={500} suffix="มม." onChange={(s) => ed.updateDocumentSettings({ safeMm: s })} />
          </Field>
          <Field label="DPI" inline>
            <NumberInput value={d.size.dpi} min={72} max={1200} digits={0} onChange={(dpi) => ed.updateDocumentSettings({ size: { ...d.size, dpi } })} />
          </Field>
        </div>
      </Section>
      <Section title="สีพื้นหลัง">
        <FillEditor value={d.background} allowNone onChange={(f) => ed.updateDocumentSettings({ background: f })} />
        {!d.background && <div className="muted small">ไม่มีพื้นหลัง = โปร่งใส (ส่งออก PNG โปร่งใสได้)</div>}
        <button className="btn small" onClick={() => void setBackgroundFromFile()}>
          ใช้รูปภาพเป็นพื้นหลัง…
        </button>
      </Section>
      <RequiredTexts />
      <Section title="การแสดงผล">
        <ViewToggles />
      </Section>
    </div>
  );
}

function RequiredTexts() {
  const { ed } = useEditor();
  const [text, setText] = useState('');
  useEffect(() => setText((ed?.doc.requiredTexts ?? []).join('\n')), [ed]);
  if (!ed) return null;
  return (
    <Section title="ข้อความบังคับของลูกค้า" defaultOpen={ed.doc.requiredTexts.length > 0}>
      <p className="muted small">บรรทัดละ 1 ข้อความ — ระบบจะตรวจว่ามีครบทุกตัวอักษรก่อนส่งออก และ AI ห้ามเปลี่ยน</p>
      <textarea
        rows={4}
        value={text}
        lang="th"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          try {
            ed.updateDocumentSettings({ requiredTexts: text.split('\n').map((s) => s.trim()).filter(Boolean) });
          } catch (e) {
            reportError(e);
          }
        }}
      />
    </Section>
  );
}

export function ViewToggles() {
  const { ed } = useEditor();
  if (!ed) return null;
  return (
    <div className="toggles">
      <label className="check">
        <input type="checkbox" checked={ed.showGrid} onChange={(e) => ed.setView({ showGrid: e.target.checked })} /> กริด
      </label>
      <label className="check">
        <input type="checkbox" checked={ed.snapEnabled} onChange={(e) => ed.setView({ snapEnabled: e.target.checked })} /> Snap
      </label>
      <label className="check">
        <input type="checkbox" checked={ed.showBleed} onChange={(e) => ed.setView({ showBleed: e.target.checked })} /> เส้นตัด
      </label>
      <label className="check">
        <input type="checkbox" checked={ed.showSafe} onChange={(e) => ed.setView({ showSafe: e.target.checked })} /> Safe Zone
      </label>
      <label className="check">
        <input type="checkbox" checked={ed.showGuides} onChange={(e) => ed.setView({ showGuides: e.target.checked })} /> เส้นไกด์
      </label>
      {ed.showGrid && (
        <div className="toggles-wide">
          <NumberInput value={ed.gridMm} min={1} max={1000} suffix="มม." title="ระยะกริด" onChange={(g) => ed.setView({ gridMm: g })} />
        </div>
      )}
      {ed.doc.guides.length > 0 && (
        <button className="btn small" onClick={() => ed.clearGuides()}>
          ลบเส้นไกด์ทั้งหมด
        </button>
      )}
    </div>
  );
}
