import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MENU_THEMES,
  SIZE_PRESETS,
  buildMenuDocument,
  buildMenuLayers,
  defaultSafeMm,
  parseMenuText,
  presetMargins,
  type MenuLayoutInput,
} from '@natta/shared';
import { Modal } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { useEditor } from '../hooks';
import { renderPreview } from '../editor/export';

interface MenuSize {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  dpi: number;
  bleedMm: number;
  safeMm: number;
  columns: 1 | 2 | 3;
}

const fromPreset = (id: string, label: string, columns: 1 | 2 | 3): MenuSize => {
  const p = SIZE_PRESETS.find((x) => x.id === id)!;
  return { id, label, widthMm: p.widthMm, heightMm: p.heightMm, dpi: p.defaultDpi, columns, ...presetMargins(p) };
};

const SIZES: MenuSize[] = [
  fromPreset('a4', 'A4 ตั้ง', 1),
  fromPreset('a3', 'A3 ตั้ง', 2),
  fromPreset('a2', 'A2 ตั้ง', 2),
  { id: 'board60x90', label: 'บอร์ด 60×90 ซม.', widthMm: 600, heightMm: 900, dpi: 150, bleedMm: 3, safeMm: defaultSafeMm(600, 900), columns: 2 },
  fromPreset('v120x240', 'ไวนิลตั้ง 120×240 ซม.', 2),
  fromPreset('v240x120', 'ไวนิล 240×120 ซม.', 3),
];

const FONTS = ['Kanit', 'Prompt', 'Sarabun', 'Krub'];

const EXAMPLE = `# กาแฟ
อเมริกาโน่ 45
ลาเต้ 50
คาปูชิโน่ 50
มอคค่า 55
# ชา / นม
ชาไทย 45
ชาเขียวนม 50
โกโก้ 45
นมสดคาราเมล 50
# ของหวาน
บิงซูสตรอว์เบอร์รี | 89 บาท
โทสต์เนยน้ำผึ้ง ..... 65`;

/** ป้ายเมนู / ราคา: พิมพ์รายการ บรรทัดละ 1 เมนู → จัดคอลัมน์ ราคาชิดขวา เท่ากันทุกแถว → งานที่แก้ต่อได้ */
export function MenuDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const toast = useApp((s) => s.toast);
  const { ed } = useEditor();
  const [title, setTitle] = useState('');
  const [items, setItems] = useState('');
  const [footer, setFooter] = useState('');
  const [sizeId, setSizeId] = useState('a3');
  const [target, setTarget] = useState<'new' | 'current'>('new');
  const [columns, setColumns] = useState<1 | 2 | 3>(2);
  const [fontFamily, setFontFamily] = useState('Kanit');
  const [themeId, setThemeId] = useState(MENU_THEMES[0]!.id);
  const [separators, setSeparators] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);

  const parsed = useMemo(() => parseMenuText(items), [items]);
  const itemCount = parsed.entries.filter((e) => e.kind === 'item').length;
  const theme = MENU_THEMES.find((t) => t.id === themeId) ?? MENU_THEMES[0]!;
  const size = SIZES.find((s) => s.id === sizeId) ?? SIZES[0]!;
  const cur = target === 'current' && ed ? ed.getDocument() : null;

  const input = (): MenuLayoutInput => ({
    widthMm: cur ? cur.size.widthMm : size.widthMm,
    heightMm: cur ? cur.size.heightMm : size.heightMm,
    safeMm: cur ? cur.safeMm : size.safeMm,
    title,
    footer,
    entries: parsed.entries,
    columns,
    fontFamily,
    theme,
    separators,
  });

  const build = () =>
    cur
      ? { ...cur, background: theme.background, layers: [...cur.layers, ...buildMenuLayers(input()).layers] }
      : buildMenuDocument({ ...input(), name: title.trim() || 'ป้ายเมนู', dpi: size.dpi, bleedMm: size.bleedMm });

  const seq = useRef(0);
  useEffect(() => {
    if (!itemCount) return setPreview(null);
    const my = ++seq.current;
    const t = setTimeout(() => {
      void renderPreview(build(), 640)
        .then((url) => {
          if (my === seq.current) setPreview((old) => (old && URL.revokeObjectURL(old), url));
        })
        .catch(() => undefined);
    }, 300);
    return () => clearTimeout(t);
  }, [items, title, footer, sizeId, target, columns, fontFamily, themeId, separators]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    try {
      if (cur && ed) {
        const { layers, requiredTexts } = buildMenuLayers(input());
        await ed.addLayers(layers);
        ed.updateDocumentSettings({ background: theme.background, requiredTexts: [...new Set([...cur.requiredTexts, ...requiredTexts])] });
        toast('success', `ใส่เมนู ${itemCount} รายการลงงานแล้ว — แก้ชื่อ/ราคาได้ทุกตัว (ย้อนกลับ Ctrl+Z)`);
      } else {
        openTab(build());
        toast('success', `สร้างป้ายเมนู ${itemCount} รายการแล้ว — แก้ชื่อ/ราคา/ตำแหน่งได้ทุกชิ้น`);
      }
      close();
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <Modal
      title="ป้ายเมนู / ราคา — จัดหน้าอัตโนมัติ"
      onClose={close}
      width={1100}
      footer={
        <>
          <span className="muted small" style={{ marginRight: 'auto' }}>
            {itemCount
              ? `${itemCount} รายการ · ${cur ? `ใส่ในงานที่เปิดอยู่ (${Math.round(cur.size.widthMm / 10)}×${Math.round(cur.size.heightMm / 10)} ซม.)` : `${size.label} · ${size.dpi} DPI`} · ข้อความตรงตามที่พิมพ์ทุกตัว`
              : 'พิมพ์รายการเมนู บรรทัดละ 1 รายการ'}
          </span>
          <button className="btn" onClick={close}>
            ปิด
          </button>
          <button className="btn primary" disabled={!itemCount} onClick={() => void create()}>
            {cur ? 'ใส่ลงงาน' : 'สร้างงาน'}
          </button>
        </>
      }
    >
      <div className="portrait menu-dlg">
        <div className="portrait-view">
          {preview ? (
            <img src={preview} alt="ตัวอย่างป้ายเมนู" />
          ) : (
            <div className="portrait-wait">
              <b>ยังไม่มีรายการ</b>
              <span className="muted small">พิมพ์ทางขวา หรือกด "ใส่ตัวอย่าง" เพื่อดูหน้าตา</span>
            </div>
          )}
        </div>
        <div className="portrait-side">
          <label className="muted small">ชื่อร้าน / หัวป้าย (ไม่ใส่ก็ได้)</label>
          <input type="text" value={title} maxLength={60} placeholder="เช่น ร้านบ้านกาแฟ" onChange={(e) => setTitle(e.target.value)} />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <label className="muted small">รายการ — บรรทัดละ 1 เมนู: ชื่อ แล้วตามด้วยราคา</label>
            <button className="btn small" onClick={() => setItems(EXAMPLE)}>
              ใส่ตัวอย่าง
            </button>
          </div>
          <textarea
            className="menu-items"
            rows={10}
            lang="th"
            value={items}
            placeholder={'# หมวด (ขึ้นต้นด้วย #)\nกาแฟเย็น 50\nชาไทย | 45 บาท\nข้าวผัด ..... 60/80'}
            onChange={(e) => setItems(e.target.value)}
          />
          {parsed.warnings.length > 0 && (
            <div className="warn small">
              {parsed.warnings.slice(0, 3).join(' · ')}
              {parsed.warnings.length > 3 ? ` และอีก ${parsed.warnings.length - 3} บรรทัด` : ''} — ใส่ราคาท้ายบรรทัด หรือปล่อยว่างได้
            </div>
          )}
          <label className="muted small">ข้อความท้ายป้าย (ไม่ใส่ก็ได้)</label>
          <input type="text" value={footer} maxLength={80} placeholder="เช่น โทร 08x-xxx-xxxx · เปิด 7:00–17:00" onChange={(e) => setFooter(e.target.value)} />

          <label className="muted small">ขนาดงาน</label>
          {ed && (
            <div className="seg">
              <button className={target === 'new' ? 'on' : ''} onClick={() => setTarget('new')}>
                สร้างงานใหม่
              </button>
              <button className={target === 'current' ? 'on' : ''} onClick={() => setTarget('current')}>
                ใส่ในงานที่เปิดอยู่
              </button>
            </div>
          )}
          {target === 'new' || !ed ? (
            <div className="chips">
              {SIZES.map((s) => (
                <button
                  key={s.id}
                  className={`chip${s.id === sizeId ? ' on' : ''}`}
                  onClick={() => {
                    setSizeId(s.id);
                    setColumns(s.columns);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          ) : (
            <span className="muted small">วางในพื้นที่ปลอดภัยของงานปัจจุบัน และเปลี่ยนสีพื้นตามธีม</span>
          )}

          <label className="muted small">จำนวนคอลัมน์</label>
          <div className="seg">
            {([1, 2, 3] as const).map((c) => (
              <button key={c} className={columns === c ? 'on' : ''} onClick={() => setColumns(c)}>
                {c} คอลัมน์
              </button>
            ))}
          </div>

          <label className="muted small">ฟอนต์</label>
          <div className="seg">
            {FONTS.map((f) => (
              <button key={f} className={fontFamily === f ? 'on' : ''} style={{ fontFamily: f }} onClick={() => setFontFamily(f)}>
                {f}
              </button>
            ))}
          </div>

          <label className="muted small">โทนสี</label>
          <div className="menu-themes">
            {MENU_THEMES.map((t) => (
              <button key={t.id} className={t.id === themeId ? 'on' : ''} style={{ background: t.background, color: t.text }} onClick={() => setThemeId(t.id)} title={t.label}>
                <span>เมนู</span>
                <b style={{ color: t.price }}>50</b>
                <small>{t.label}</small>
              </button>
            ))}
          </div>
          <label className="row small">
            <input type="checkbox" checked={separators} onChange={(e) => setSeparators(e.target.checked)} style={{ width: 'auto' }} /> เส้นประคั่นแต่ละรายการ
          </label>
          <p className="muted small">
            ขนาดตัวอักษรเท่ากันทุกรายการ ย่อให้ชื่อที่ยาวที่สุดพอดีคอลัมน์ ราคาชิดขวา · ชื่อและราคาเก็บตามที่พิมพ์ทุกตัวอักษร (ไม่แก้คำ) และถูกตรวจครบก่อนส่งออก
          </p>
        </div>
      </div>
    </Modal>
  );
}
