import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Fill, Gradient } from '@natta/shared';

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Esc ปิดเฉพาะหน้าต่างบนสุด (กรณีเปิดหน้าต่างซ้อน เช่น คลังพร้อมท์ในหน้าออกแบบป้าย)
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const all = document.querySelectorAll('.modal-backdrop');
      if (all[all.length - 1] === ref.current) props.onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [props]);
  return (
    <div ref={ref} className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" style={{ width: props.width ?? 560 }} role="dialog" aria-label={props.title}>
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button className="icon-btn" onClick={props.onClose} aria-label="ปิด">
            ✕
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

export function Field(props: { label: string; children: ReactNode; hint?: string; inline?: boolean }) {
  return (
    <label className={`field ${props.inline ? 'inline' : ''}`}>
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span className="field-hint">{props.hint}</span>}
    </label>
  );
}

/** ช่องตัวเลขที่ยืนยันค่าเมื่อกด Enter หรือออกจากช่อง */
export function NumberInput(props: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; digits?: number; suffix?: string; disabled?: boolean; title?: string }) {
  const digits = props.digits ?? 1;
  const fmt = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 10 ** digits) / 10 ** digits) : '');
  const [text, setText] = useState(fmt(props.value));
  useEffect(() => setText(fmt(props.value)), [props.value]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => {
    let v = Number(text.replace(',', '.'));
    if (!Number.isFinite(v)) return setText(fmt(props.value));
    if (props.min !== undefined) v = Math.max(props.min, v);
    if (props.max !== undefined) v = Math.min(props.max, v);
    if (Math.abs(v - props.value) > 1e-9) props.onChange(v);
    setText(fmt(v));
  };
  return (
    <span className="num-input" title={props.title}>
      <input
        type="text"
        inputMode="decimal"
        value={text}
        disabled={props.disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const st = (props.step ?? 1) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
            let v = props.value + st;
            if (props.min !== undefined) v = Math.max(props.min, v);
            if (props.max !== undefined) v = Math.min(props.max, v);
            props.onChange(v);
          }
        }}
      />
      {props.suffix && <span className="suffix">{props.suffix}</span>}
    </span>
  );
}

export function ColorInput(props: { value: string; onChange: (v: string) => void; title?: string }) {
  const [text, setText] = useState(props.value);
  useEffect(() => setText(props.value), [props.value]);
  return (
    <span className="color-input" title={props.title}>
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(props.value) ? props.value : '#000000'} onChange={(e) => props.onChange(e.target.value.toUpperCase())} />
      <input
        type="text"
        value={text}
        maxLength={9}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => (/^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(text) ? props.onChange(text.toUpperCase()) : setText(props.value))}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </span>
  );
}

export const BRAND_SWATCHES = ['#102A43', '#3F82C4', '#FFFFFF', '#FAF9F6', '#000000', '#C9A227', '#D7263D', '#2B8A3E', '#F59F00', '#7048E8'];

/** แก้ไขสีพื้น: สีเดียว หรือไล่สี (linear/radial) */
export function FillEditor(props: { value: Fill | null; onChange: (v: Fill | null) => void; allowNone?: boolean }) {
  const v = props.value;
  const mode = v === null ? 'none' : typeof v === 'string' ? 'solid' : v.type;
  const grad: Gradient = typeof v === 'object' && v ? v : { type: 'linear', angle: 90, stops: [{ offset: 0, color: typeof v === 'string' ? v : '#102A43' }, { offset: 1, color: '#3F82C4' }] };
  return (
    <div className="fill-editor">
      <div className="seg">
        {props.allowNone && (
          <button className={mode === 'none' ? 'on' : ''} onClick={() => props.onChange(null)}>
            ไม่มี
          </button>
        )}
        <button className={mode === 'solid' ? 'on' : ''} onClick={() => props.onChange(typeof v === 'string' ? v : grad.stops[0]!.color)}>
          สีเดียว
        </button>
        <button className={mode === 'linear' ? 'on' : ''} onClick={() => props.onChange({ ...grad, type: 'linear' })}>
          ไล่สีเส้นตรง
        </button>
        <button className={mode === 'radial' ? 'on' : ''} onClick={() => props.onChange({ ...grad, type: 'radial' })}>
          ไล่สีวงกลม
        </button>
      </div>
      {mode === 'solid' && typeof v === 'string' && (
        <div className="row">
          <ColorInput value={v} onChange={props.onChange} />
        </div>
      )}
      {mode === 'solid' && typeof v === 'string' && (
        <div className="swatches">
          {BRAND_SWATCHES.map((c) => (
            <button key={c} className="swatch" style={{ background: c }} title={c} onClick={() => props.onChange(c)} />
          ))}
        </div>
      )}
      {(mode === 'linear' || mode === 'radial') && (
        <div className="grad">
          <div className="grad-preview" style={{ background: `${mode === 'linear' ? `linear-gradient(${grad.angle + 90}deg` : 'radial-gradient(circle'}, ${grad.stops.map((s) => `${s.color} ${s.offset * 100}%`).join(', ')})` }} />
          {mode === 'linear' && (
            <Field label="มุม" inline>
              <NumberInput value={grad.angle} onChange={(a) => props.onChange({ ...grad, type: 'linear', angle: a })} suffix="°" digits={0} min={-360} max={360} />
            </Field>
          )}
          {grad.stops.map((s, i) => (
            <div className="row" key={i}>
              <ColorInput value={s.color} onChange={(c) => props.onChange({ ...grad, type: mode, stops: grad.stops.map((x, j) => (j === i ? { ...x, color: c } : x)) })} />
              <NumberInput value={s.offset * 100} onChange={(o) => props.onChange({ ...grad, type: mode, stops: grad.stops.map((x, j) => (j === i ? { ...x, offset: o / 100 } : x)).sort((a, b) => a.offset - b.offset) })} suffix="%" digits={0} min={0} max={100} />
              {grad.stops.length > 2 && (
                <button className="icon-btn" title="ลบจุดสี" onClick={() => props.onChange({ ...grad, type: mode, stops: grad.stops.filter((_, j) => j !== i) })}>
                  −
                </button>
              )}
            </div>
          ))}
          {grad.stops.length < 6 && (
            <button className="btn small" onClick={() => props.onChange({ ...grad, type: mode, stops: [...grad.stops, { offset: 0.5, color: '#FFFFFF' }].sort((a, b) => a.offset - b.offset) })}>
              + เพิ่มจุดสี
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** หัวข้อที่ผู้ใช้พับ/กางไว้ — จำไว้ในเครื่อง เปิดครั้งต่อไปเป็นแบบเดิม */
const SECTION_KEY = 'natta.sections';
function sectionMemory(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(SECTION_KEY) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function Section(props: { title: string; children: ReactNode; right?: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpenState] = useState(() => sectionMemory()[props.title] ?? props.defaultOpen ?? true);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    localStorage.setItem(SECTION_KEY, JSON.stringify({ ...sectionMemory(), [props.title]: v }));
  };
  return (
    <section className="panel-section">
      <header onClick={() => setOpen(!open)}>
        <span className="caret">{open ? '▾' : '▸'}</span>
        <h3>{props.title}</h3>
        <span className="spacer" />
        <span onClick={(e) => e.stopPropagation()}>{props.right}</span>
      </header>
      {open && <div className="panel-section-body">{props.children}</div>}
    </section>
  );
}
