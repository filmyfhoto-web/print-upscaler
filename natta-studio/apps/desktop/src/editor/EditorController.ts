import {
  ActiveSelection,
  FabricImage,
  FabricObject,
  Group,
  Point,
  Rect,
  Shadow,
  util,
  type TPointerEventInfo,
  type TPointerEvent,
} from 'fabric';
import {
  type DesignDocument,
  type Layer,
  type TextLayer,
  type ShapeLayer,
  type ImageLayer,
  type Guide,
  type Fill,
  type TextStroke,
  type ImageAdjust,
  parseDocument,
  newId,
  ptToMm,
  mmToPt,
  normalizeThai,
} from '@natta/shared';
import { NattaCanvas, type ArtboardInfo } from './NattaCanvas';
import { NattaText } from './NattaText';
import {
  layerToObject,
  objectToLayer,
  getMeta,
  setMeta,
  applyLock,
  toFabricFill,
  buildImageFilters,
  applyImageMask,
  type NattaMeta,
} from './convert';
import { fonts } from './fonts';
import { assets, type StoredAsset } from '../lib/assets';

export type Tool = 'select' | 'hand' | 'text' | 'rect' | 'ellipse' | 'triangle' | 'line';

export const SCREEN_PX_PER_MM = 96 / 25.4;

export interface LayerRow {
  id: string;
  name: string;
  type: Layer['type'];
  role: Layer['role'];
  visible: boolean;
  locked: boolean;
  selected: boolean;
  depth: number;
}

type Listener = () => void;

const HISTORY_LIMIT = 100;

/**
 * ตัวควบคุมแคนวาสของแต่ละแท็บงาน
 * หน่วยภายในแคนวาส: 1 หน่วย = 1 มม. ของงานจริง
 */
export class EditorController {
  canvas: NattaCanvas | null = null;
  private container: HTMLElement | null = null;
  private listeners = new Set<Listener>();
  version = 0;

  doc: DesignDocument;
  tool: Tool = 'select';
  gridMm = 10;
  snapEnabled = true;
  showGrid = false;
  showBleed = true;
  showSafe = true;
  showGuides = true;

  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private restoring = false;
  private loading = false;
  private historyTimer: ReturnType<typeof setTimeout> | null = null;
  private clipboard: Layer[] = [];
  private panState: { x: number; y: number } | null = null;
  private spaceDown = false;
  private guideDrag: { index: number } | null = null;
  private crop: { image: FabricImage; frame: Rect; saved: Record<string, unknown> } | null = null;
  private resizeObs: ResizeObserver | null = null;
  dirty = false;
  /** ย่อข้อความให้พอดีกรอบตอนเปิด (ผลจาก AI) */
  pendingFitText = false;
  /** เวลาแก้ไขล่าสุด (ใช้กับ autosave) */
  changedAt = 0;

  constructor(doc: DesignDocument) {
    this.doc = parseDocument(doc);
  }

  // ------------------------------------------------------------------
  // สมัครรับการเปลี่ยนแปลง (สำหรับ React)
  // ------------------------------------------------------------------
  subscribe = (fn: Listener) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  // ------------------------------------------------------------------
  // ติดตั้งแคนวาส
  // ------------------------------------------------------------------
  /** เลเยอร์ที่จะเลือกให้ทันทีหลังแคนวาสพร้อม (เช่น รูปที่เปิดจาก Photo Studio) */
  pendingSelect: string[] | null = null;

  async mount(el: HTMLCanvasElement, container: HTMLElement): Promise<void> {
    this.container = container;
    const canvas = new NattaCanvas(
      el,
      {
        width: container.clientWidth,
        height: container.clientHeight,
        backgroundColor: '#E8ECF1',
        preserveObjectStacking: true,
        stopContextMenu: true,
        fireMiddleClick: true,
        selectionColor: 'rgba(63,130,196,0.12)',
        selectionBorderColor: '#3F82C4',
        enableRetinaScaling: true,
      },
      this.artboardInfo(),
    );
    this.canvas = canvas;
    FabricObject.ownDefaults.borderColor = '#3F82C4';
    FabricObject.ownDefaults.cornerColor = '#FFFFFF';
    FabricObject.ownDefaults.cornerStrokeColor = '#3F82C4';
    FabricObject.ownDefaults.transparentCorners = false;
    FabricObject.ownDefaults.cornerSize = 9;
    FabricObject.ownDefaults.borderScaleFactor = 1.5;
    this.bindEvents(canvas);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    if (this.pendingFitText) {
      this.pendingFitText = false;
      this.doc = await fitTextsToBoxes(this.doc);
    }
    await this.renderDocument(this.doc);
    this.fit();
    this.undoStack = [JSON.stringify(this.doc)];
    this.redoStack = [];
    if (this.pendingSelect) {
      this.select(this.pendingSelect);
      this.pendingSelect = null;
    }
    this.emit();
  }

  unmount(): void {
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.canvas?.dispose();
    this.canvas = null;
  }

  private resize() {
    if (!this.canvas || !this.container) return;
    this.canvas.setDimensions({ width: this.container.clientWidth, height: this.container.clientHeight });
    this.canvas.requestRenderAll();
    this.emit();
  }

  private artboardInfo(): ArtboardInfo {
    return {
      widthMm: this.doc.size.widthMm,
      heightMm: this.doc.size.heightMm,
      bleedMm: this.doc.bleedMm,
      safeMm: this.doc.safeMm,
      background: this.doc.background,
      guides: this.doc.guides,
      showGrid: this.showGrid,
      gridMm: this.gridMm,
      showBleed: this.showBleed,
      showSafe: this.showSafe,
      showGuides: this.showGuides,
      snapLines: [],
    };
  }

  private syncArtboard() {
    if (!this.canvas) return;
    const snap = this.canvas.artboard?.snapLines ?? [];
    this.canvas.artboard = { ...this.artboardInfo(), snapLines: snap };
    this.canvas.requestRenderAll();
  }

  // ------------------------------------------------------------------
  // เอกสาร
  // ------------------------------------------------------------------

  /** สร้างวัตถุบนแคนวาสจากเอกสาร */
  private async renderDocument(doc: DesignDocument, selectIds: string[] = []) {
    const c = this.canvas;
    if (!c) return;
    this.loading = true;
    try {
      const objs = await Promise.all(
        doc.layers.map((l) =>
          layerToObject(l, assets.resolve).catch((e) => {
            console.error('โหลดเลเยอร์ไม่สำเร็จ', l.id, e);
            return null;
          }),
        ),
      );
      c.discardActiveObject();
      c.remove(...c.getObjects());
      for (const o of objs) if (o) c.add(o);
      this.syncArtboard();
      if (selectIds.length) this.select(selectIds);
      c.requestRenderAll();
    } finally {
      this.loading = false;
    }
    const failed = objs_failed(doc, c.getObjects());
    if (failed.length) this.onWarning?.(`โหลดเลเยอร์ไม่สำเร็จ ${failed.length} ชิ้น (ไฟล์ภาพอาจหายไป)`);
  }

  onWarning: ((msg: string) => void) | null = null;

  /** แทนที่เอกสารทั้งหมด (เช่น เปิดงาน, ผลจาก AI) */
  async replaceDocument(doc: DesignDocument, opts: { fitText?: boolean; keepHistory?: boolean } = {}) {
    let d = parseDocument(doc);
    if (opts.fitText) d = await fitTextsToBoxes(d);
    this.doc = d;
    await this.renderDocument(d);
    this.fit();
    if (opts.keepHistory) this.commit();
    else {
      this.undoStack = [JSON.stringify(this.getDocument())];
      this.redoStack = [];
    }
    this.emit();
  }

  /** อ่านเอกสารปัจจุบันจากแคนวาส */
  getDocument(): DesignDocument {
    const c = this.canvas;
    if (!c) return this.doc;
    const layers = c
      .getObjects()
      .map((o) => (this.crop && o === this.crop.frame ? null : objectToLayer(o)))
      .filter((l): l is Layer => !!l);
    this.doc = { ...this.doc, layers };
    return this.doc;
  }

  updateDocumentSettings(patch: Partial<Pick<DesignDocument, 'name' | 'bleedMm' | 'safeMm' | 'background' | 'requiredTexts' | 'size'>>) {
    this.doc = parseDocument({ ...this.getDocument(), ...patch });
    this.syncArtboard();
    this.commit();
  }

  // ------------------------------------------------------------------
  // ประวัติ (Undo/Redo)
  // ------------------------------------------------------------------

  /** บันทึกสถานะหลังแก้ไข (รวมการแก้ที่ต่อเนื่องกันเป็นครั้งเดียว) */
  commit = () => {
    if (this.restoring || this.loading) return;
    this.dirty = true;
    this.changedAt = Date.now();
    if (this.historyTimer) clearTimeout(this.historyTimer);
    this.historyTimer = setTimeout(() => {
      this.historyTimer = null;
      const snap = JSON.stringify(this.getDocument());
      if (snap !== this.undoStack[this.undoStack.length - 1]) {
        this.undoStack.push(snap);
        if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
        this.redoStack = [];
      }
      this.emit();
    }, 150);
    this.emit();
  };

  get canUndo() {
    return this.undoStack.length > 1;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  async undo() {
    this.flushHistory();
    if (this.undoStack.length <= 1) return;
    this.redoStack.push(this.undoStack.pop()!);
    await this.restore(this.undoStack[this.undoStack.length - 1]!);
  }

  async redo() {
    this.flushHistory();
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(s);
    await this.restore(s);
  }

  private flushHistory() {
    if (this.historyTimer) {
      clearTimeout(this.historyTimer);
      this.historyTimer = null;
      const snap = JSON.stringify(this.getDocument());
      if (snap !== this.undoStack[this.undoStack.length - 1]) {
        this.undoStack.push(snap);
        this.redoStack = [];
      }
    }
  }

  private async restore(json: string) {
    const sel = this.selectedIds();
    this.restoring = true;
    try {
      this.doc = parseDocument(JSON.parse(json));
      await this.renderDocument(this.doc, sel);
      this.dirty = true;
    } finally {
      this.restoring = false;
    }
    this.emit();
  }

  // ------------------------------------------------------------------
  // เหตุการณ์ของแคนวาส
  // ------------------------------------------------------------------
  private bindEvents(c: NattaCanvas) {
    c.on('object:modified', () => this.commit());
    c.on('text:changed', (e) => {
      const t = e.target as NattaText;
      if (t.curve) t.applyCurve();
      this.commit();
    });
    c.on('text:editing:exited', (e) => {
      const t = e.target as NattaText;
      if (!t.text.trim()) {
        c.remove(t);
      }
      this.commit();
    });
    c.on('selection:created', () => this.emit());
    c.on('selection:updated', () => this.emit());
    c.on('selection:cleared', () => this.emit());
    c.on('object:moving', (e) => this.handleSnap(e.target));
    c.on('object:scaling', () => this.emit());
    c.on('mouse:up', () => {
      if (this.canvas?.artboard.snapLines.length) {
        this.canvas.artboard.snapLines = [];
        this.canvas.requestRenderAll();
      }
    });

    c.on('mouse:wheel', (opt) => {
      const e = opt.e as WheelEvent;
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.pow(0.999, e.deltaY);
        this.zoomAt(c.getZoom() * factor, new Point(e.offsetX, e.offsetY));
      } else {
        const v = c.viewportTransform.slice() as typeof c.viewportTransform;
        v[4] -= e.shiftKey ? e.deltaY : e.deltaX;
        v[5] -= e.shiftKey ? 0 : e.deltaY;
        c.setViewportTransform(v);
        this.emit();
      }
    });

    c.on('mouse:down', (opt) => this.onMouseDown(opt));
    c.on('mouse:move', (opt) => {
      const e = opt.e as MouseEvent;
      if (this.panState) {
        const v = c.viewportTransform.slice() as typeof c.viewportTransform;
        v[4] += e.clientX - this.panState.x;
        v[5] += e.clientY - this.panState.y;
        this.panState = { x: e.clientX, y: e.clientY };
        c.setViewportTransform(v);
        this.emit();
        return;
      }
      if (this.guideDrag) {
        const p = c.getScenePoint(e);
        const g = this.doc.guides[this.guideDrag.index];
        if (g) {
          g.position = g.orientation === 'v' ? p.x : p.y;
          this.syncArtboard();
        }
      }
      this.pointer = c.getScenePoint(e);
      this.pointerListeners.forEach((l) => l());
    });
    c.on('mouse:up', () => {
      if (this.panState) {
        this.panState = null;
        c.selection = this.tool === 'select';
        c.setCursor(this.tool === 'hand' ? 'grab' : 'default');
      }
      this.endGuideDrag();
      const pc = this.pendingCreate;
      if (pc) {
        this.pendingCreate = null;
        this.setTool('select');
        if (pc.tool === 'text') void this.addText('พิมพ์ข้อความ', pc.p, true);
        else if (pc.tool !== 'hand' && pc.tool !== 'select') void this.addShape(pc.tool, pc.p);
      }
    });
  }

  private pendingCreate: { tool: Tool; p: Point } | null = null;

  pointer: Point = new Point(0, 0);
  private pointerListeners = new Set<Listener>();
  subscribePointer = (fn: Listener) => {
    this.pointerListeners.add(fn);
    return () => this.pointerListeners.delete(fn);
  };

  setSpaceDown(down: boolean) {
    this.spaceDown = down;
    if (this.canvas) this.canvas.defaultCursor = down || this.tool === 'hand' ? 'grab' : 'default';
  }

  private onMouseDown(opt: TPointerEventInfo<TPointerEvent>) {
    const c = this.canvas!;
    const e = opt.e as MouseEvent;
    if (this.tool === 'hand' || this.spaceDown || e.button === 1) {
      this.panState = { x: e.clientX, y: e.clientY };
      c.selection = false;
      c.discardActiveObject();
      c.setCursor('grabbing');
      return;
    }
    const p = c.getScenePoint(e);
    if (this.tool === 'select' && !opt.target && this.showGuides) {
      const tol = 5 / c.getZoom();
      const idx = this.doc.guides.findIndex((g) => Math.abs((g.orientation === 'v' ? p.x : p.y) - g.position) < tol);
      if (idx >= 0) {
        this.guideDrag = { index: idx };
        c.selection = false;
        setTimeout(() => (c.selection = true), 0);
        return;
      }
    }
    if (this.tool !== 'select') {
      // สร้างวัตถุตอนปล่อยเมาส์ (ถ้าสร้างตอนกด Fabric จะยกเลิกการเลือกเมื่อปล่อยเมาส์)
      this.pendingCreate = { tool: this.tool, p };
    }
  }

  setTool(t: Tool) {
    this.tool = t;
    if (this.canvas) {
      this.canvas.selection = t === 'select';
      this.canvas.defaultCursor = t === 'hand' ? 'grab' : t === 'select' ? 'default' : 'crosshair';
      this.canvas.skipTargetFind = t !== 'select';
    }
    this.emit();
  }

  // ------------------------------------------------------------------
  // Snap to grid / guides / ขอบงาน
  // ------------------------------------------------------------------
  private handleSnap(target: FabricObject | undefined) {
    const c = this.canvas;
    if (!c || !target || !this.snapEnabled) return;
    const tol = 6 / c.getZoom();
    const br = target.getBoundingRect();
    const xs = [br.left, br.left + br.width / 2, br.left + br.width];
    const ys = [br.top, br.top + br.height / 2, br.top + br.height];
    const W = this.doc.size.widthMm;
    const H = this.doc.size.heightMm;
    const tx: number[] = [0, W / 2, W, this.doc.safeMm, W - this.doc.safeMm];
    const ty: number[] = [0, H / 2, H, this.doc.safeMm, H - this.doc.safeMm];
    for (const g of this.doc.guides) (g.orientation === 'v' ? tx : ty).push(g.position);
    // ขอบ/กึ่งกลางของวัตถุอื่น
    const active = new Set(c.getActiveObjects());
    for (const o of c.getObjects()) {
      if (o === target || active.has(o) || !o.visible) continue;
      const b = o.getBoundingRect();
      tx.push(b.left, b.left + b.width / 2, b.left + b.width);
      ty.push(b.top, b.top + b.height / 2, b.top + b.height);
    }
    const best = (vals: number[], targets: number[]) => {
      let bd = Infinity;
      let delta = 0;
      let at = 0;
      for (const v of vals)
        for (const t of targets) {
          const d = Math.abs(t - v);
          if (d < bd) {
            bd = d;
            delta = t - v;
            at = t;
          }
        }
      return { bd, delta, at };
    };
    const lines: ArtboardInfo['snapLines'] = [];
    const bx = best(xs, tx);
    const by = best(ys, ty);
    let dx = 0;
    let dy = 0;
    if (bx.bd < tol) {
      dx = bx.delta;
      lines.push({ orientation: 'v', position: bx.at });
    } else if (this.showGrid && this.gridMm > 0) {
      dx = Math.round(br.left / this.gridMm) * this.gridMm - br.left;
      if (Math.abs(dx) > tol) dx = 0;
    }
    if (by.bd < tol) {
      dy = by.delta;
      lines.push({ orientation: 'h', position: by.at });
    } else if (this.showGrid && this.gridMm > 0) {
      dy = Math.round(br.top / this.gridMm) * this.gridMm - br.top;
      if (Math.abs(dy) > tol) dy = 0;
    }
    if (dx || dy) target.set({ left: target.left + dx, top: target.top + dy });
    c.artboard.snapLines = lines;
  }

  // ------------------------------------------------------------------
  // ซูมและเลื่อน
  // ------------------------------------------------------------------
  get zoom() {
    return this.canvas?.getZoom() ?? 1;
  }

  /** ซูมเป็นเปอร์เซ็นต์เทียบกับขนาดจริงบนจอ (96 DPI) */
  get zoomPercent() {
    return (this.zoom / SCREEN_PX_PER_MM) * 100;
  }

  zoomAt(value: number, point?: Point) {
    const c = this.canvas;
    if (!c) return;
    const z = Math.min(SCREEN_PX_PER_MM * 64, Math.max(SCREEN_PX_PER_MM * 0.002, value));
    c.zoomToPoint(point ?? new Point(c.getWidth() / 2, c.getHeight() / 2), z);
    this.emit();
  }

  setZoomPercent(pct: number) {
    this.zoomAt((pct / 100) * SCREEN_PX_PER_MM);
  }

  zoomIn() {
    this.zoomAt(this.zoom * 1.25);
  }
  zoomOut() {
    this.zoomAt(this.zoom / 1.25);
  }

  fit() {
    const c = this.canvas;
    if (!c) return;
    const pad = 48;
    const b = this.doc.bleedMm;
    const w = this.doc.size.widthMm + 2 * b;
    const h = this.doc.size.heightMm + 2 * b;
    const z = Math.min((c.getWidth() - pad * 2) / w, (c.getHeight() - pad * 2) / h);
    const zz = Math.max(z, 0.0001);
    c.setViewportTransform([zz, 0, 0, zz, (c.getWidth() - this.doc.size.widthMm * zz) / 2, (c.getHeight() - this.doc.size.heightMm * zz) / 2]);
    this.emit();
  }

  // ------------------------------------------------------------------
  // การเลือก
  // ------------------------------------------------------------------
  selectedObjects(): FabricObject[] {
    return this.canvas?.getActiveObjects() ?? [];
  }

  selectedIds(): string[] {
    return this.selectedObjects()
      .map((o) => getMeta(o)?.id)
      .filter((x): x is string => !!x);
  }

  findById(id: string): FabricObject | undefined {
    return this.canvas?.getObjects().find((o) => getMeta(o)?.id === id);
  }

  select(ids: string[]) {
    const c = this.canvas;
    if (!c) return;
    const objs = ids.map((id) => this.findById(id)).filter((o): o is FabricObject => !!o && o.visible);
    c.discardActiveObject();
    if (objs.length === 1) c.setActiveObject(objs[0]!);
    else if (objs.length > 1) c.setActiveObject(new ActiveSelection(objs, { canvas: c }));
    c.requestRenderAll();
    this.emit();
  }

  selectAll() {
    const c = this.canvas;
    if (!c) return;
    this.select(c.getObjects().filter((o) => !getMeta(o)?.locked && o.visible).map((o) => getMeta(o)!.id));
  }

  /** รายการเลเยอร์ (บนสุดก่อน) */
  layerRows(): LayerRow[] {
    const c = this.canvas;
    if (!c) return [];
    const sel = new Set(this.selectedObjects());
    const rows: LayerRow[] = [];
    const walk = (objs: FabricObject[], depth: number) => {
      for (let i = objs.length - 1; i >= 0; i--) {
        const o = objs[i]!;
        const m = getMeta(o);
        if (!m) continue;
        const label = m.name || (o instanceof NattaText ? o.text.replace(/\s+/g, ' ').slice(0, 30) : '') || defaultName(m);
        rows.push({ id: m.id, name: label, type: m.type, role: m.role, visible: o.visible, locked: m.locked, selected: sel.has(o), depth });
        if (o instanceof Group) walk(o.getObjects(), depth + 1);
      }
    };
    walk(c.getObjects(), 0);
    return rows;
  }

  // ------------------------------------------------------------------
  // เพิ่มวัตถุ
  // ------------------------------------------------------------------
  private center(): Point {
    return new Point(this.doc.size.widthMm / 2, this.doc.size.heightMm / 2);
  }

  private async addLayer(l: Layer, select = true): Promise<FabricObject> {
    const o = await layerToObject(l, assets.resolve);
    this.canvas!.add(o);
    if (select) {
      this.canvas!.setActiveObject(o);
    }
    this.canvas!.requestRenderAll();
    this.commit();
    return o;
  }

  /** เพิ่มหลายเลเยอร์ในครั้งเดียว (ย้อนกลับได้ในขั้นเดียว) แล้วเลือกเลเยอร์เหล่านั้น */
  async addLayers(layers: Layer[]) {
    for (const l of layers) this.canvas!.add(await layerToObject(l, assets.resolve));
    this.canvas!.requestRenderAll();
    this.commit();
    this.select(layers.map((l) => l.id));
  }

  async addText(text = 'ข้อความ', at?: Point, edit = false) {
    const W = this.doc.size.widthMm;
    const H = this.doc.size.heightMm;
    const fontMm = Math.max(3, Math.min(W, H) * 0.08);
    const p = at ?? this.center();
    const layer: TextLayer = {
      id: newId('txt'),
      // ไม่ตั้งชื่อ = แผงเลเยอร์แสดงข้อความจริง
      name: '',
      role: 'text',
      type: 'text',
      text,
      x: p.x - fontMm * 3,
      y: p.y - fontMm * 0.65,
      width: fontMm * 6,
      height: fontMm * 1.3,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
      shadow: null,
      fontFamily: 'Sarabun',
      fontSize: Math.round(mmToPt(fontMm)),
      fontWeight: 600,
      fontStyle: 'normal',
      fill: '#102A43',
      textAlign: 'center',
      lineHeight: 1.25,
      charSpacing: 0,
      underline: false,
      strokes: [],
      curve: 0,
    };
    const o = (await this.addLayer(layer)) as NattaText;
    if (edit) {
      o.enterEditing();
      o.selectAll();
    }
  }

  async addShape(kind: ShapeLayer['shape'], at?: Point) {
    const S = Math.min(this.doc.size.widthMm, this.doc.size.heightMm) * 0.25;
    const p = at ?? this.center();
    const w = kind === 'line' ? S * 1.5 : S;
    const h = kind === 'line' ? Math.max(0.5, S * 0.02) : S;
    const layer: ShapeLayer = {
      id: newId('shp'),
      name: { rect: 'สี่เหลี่ยม', ellipse: 'วงกลม', triangle: 'สามเหลี่ยม', line: 'เส้น', polygon: 'รูปหลายเหลี่ยม', path: 'รูปทรง' }[kind],
      role: 'graphic',
      type: 'shape',
      shape: kind,
      x: p.x - w / 2,
      y: p.y - h / 2,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
      shadow: null,
      fill: kind === 'line' ? null : '#3F82C4',
      stroke: kind === 'line' ? '#102A43' : null,
      strokeWidth: kind === 'line' ? h : 0,
      strokeDash: null,
      cornerRadius: 0,
    };
    await this.addLayer(layer);
  }

  /** วางรูปภาพ: ขนาดเริ่มต้นตามความละเอียดจริงที่ DPI ของงาน แต่ไม่เกินพื้นที่งาน */
  async addImage(asset: StoredAsset, role: ImageLayer['role'] = 'photo', at?: Point, preserveOriginal = role === 'photo') {
    const W = this.doc.size.widthMm;
    const H = this.doc.size.heightMm;
    let w = (asset.width / this.doc.size.dpi) * 25.4;
    let h = (asset.height / this.doc.size.dpi) * 25.4;
    const maxW = W * (role === 'logo' ? 0.3 : 0.8);
    const maxH = H * (role === 'logo' ? 0.3 : 0.8);
    const s = Math.min(1, maxW / w, maxH / h);
    w *= s;
    h *= s;
    const p = at ?? this.center();
    const layer: ImageLayer = {
      id: newId('img'),
      name: asset.name || (role === 'logo' ? 'โลโก้' : 'รูปภาพ'),
      role,
      type: 'image',
      src: `asset:${asset.id}`,
      naturalWidth: asset.width,
      naturalHeight: asset.height,
      crop: null,
      x: p.x - w / 2,
      y: p.y - h / 2,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
      shadow: null,
      preserveOriginal,
      cornerRadius: 0,
      mask: 'none',
    };
    await this.addLayer(layer);
  }

  /** ตั้งภาพเป็นพื้นหลังเต็มงาน (รวมระยะตัดตก) */
  async setBackgroundImage(asset: StoredAsset) {
    const b = this.doc.bleedMm;
    const W = this.doc.size.widthMm + 2 * b;
    const H = this.doc.size.heightMm + 2 * b;
    // cover: ครอปให้เต็มพื้นที่โดยไม่บิดสัดส่วน
    const ar = W / H;
    let cw = asset.width;
    let ch = asset.width / ar;
    if (ch > asset.height) {
      ch = asset.height;
      cw = asset.height * ar;
    }
    const layer: ImageLayer = {
      id: newId('bg'),
      name: 'พื้นหลัง',
      role: 'background',
      type: 'image',
      src: `asset:${asset.id}`,
      naturalWidth: asset.width,
      naturalHeight: asset.height,
      crop: { x: (asset.width - cw) / 2, y: (asset.height - ch) / 2, width: cw, height: ch },
      x: -b,
      y: -b,
      width: W,
      height: H,
      rotation: 0,
      opacity: 1,
      locked: true,
      visible: true,
      flipX: false,
      flipY: false,
      shadow: null,
      preserveOriginal: false,
      cornerRadius: 0,
      mask: 'none',
    };
    // ลบพื้นหลังภาพเดิม
    for (const o of this.canvas!.getObjects()) if (getMeta(o)?.role === 'background' && o instanceof FabricImage) this.canvas!.remove(o);
    const o = await this.addLayer(layer, false);
    this.canvas!.sendObjectToBack(o);
    this.commit();
  }

  /** เพิ่มเส้นไดคัท (เหนือภาพ) และขอบขาว (ใต้ภาพ) ให้ภาพ id — ย้อนกลับได้ในขั้นเดียว */
  async addDieCut(imageId: string, cut: Layer, backing: Layer | null) {
    const img = this.findById(imageId);
    if (!img) throw new Error('ไม่พบภาพที่เลือก');
    const c = this.canvas!;
    const cutObj = await layerToObject(cut, assets.resolve);
    const backObj = backing ? await layerToObject(backing, assets.resolve) : null;
    const idx = c.getObjects().indexOf(img);
    c.insertAt(idx + 1, cutObj);
    if (backObj) c.insertAt(idx, backObj);
    c.setActiveObject(cutObj);
    c.requestRenderAll();
    this.commit();
  }

  /** แทนที่ไฟล์ภาพของเลเยอร์เดิม (หลังปรับภาพ/ลบพื้นหลัง/ขยาย) โดยคงตำแหน่งและขนาด */
  async replaceImageSource(id: string, asset: StoredAsset, keepCropRatio = true, fit: 'keep' | 'cover' = 'keep') {
    const l = this.getDocument().layers.find((x) => x.id === id);
    if (!l || l.type !== 'image') return;
    const sx = asset.width / l.naturalWidth;
    const sy = asset.height / l.naturalHeight;
    const next: ImageLayer = {
      ...l,
      src: `asset:${asset.id}`,
      naturalWidth: asset.width,
      naturalHeight: asset.height,
      crop: l.crop && keepCropRatio && Math.abs(sx - sy) < 0.01 ? { x: l.crop.x * sx, y: l.crop.y * sy, width: l.crop.width * sx, height: l.crop.height * sy } : null,
    };
    if (fit === 'cover' && !(l.crop && keepCropRatio && Math.abs(sx - sy) < 0.01)) {
      // คงกรอบเดิมบนงาน (เช่น ฉากหลังเต็มป้าย) — ครอปกลางภาพใหม่ให้เต็มกรอบโดยไม่ยืด
      const frame = l.width / l.height;
      if (asset.width / asset.height > frame) {
        const cw = asset.height * frame;
        next.crop = { x: (asset.width - cw) / 2, y: 0, width: cw, height: asset.height };
      } else {
        const ch = asset.width / frame;
        next.crop = { x: 0, y: (asset.height - ch) / 2, width: asset.width, height: ch };
      }
    }
    if (!next.crop) {
      // ภาพถูกขยายฉาก: ปรับกรอบตามสัดส่วนใหม่ (ความสูงเท่าเดิม)
      const ar = asset.width / asset.height;
      const cx = l.x + l.width / 2;
      next.width = l.height * ar;
      next.x = cx - next.width / 2;
    }
    const old = this.findById(id)!;
    const idx = this.canvas!.getObjects().indexOf(old);
    const o = await layerToObject(next, assets.resolve);
    this.canvas!.remove(old);
    this.canvas!.insertAt(idx, o);
    this.canvas!.setActiveObject(o);
    this.canvas!.requestRenderAll();
    this.commit();
  }

  // ------------------------------------------------------------------
  // แก้ไขคุณสมบัติ
  // ------------------------------------------------------------------

  /** ข้อมูลเลเยอร์ของวัตถุที่เลือก (ตัวแรก) */
  selectedLayer(): Layer | null {
    const objs = this.selectedObjects();
    if (objs.length !== 1) return null;
    return objectToLayer(objs[0]!);
  }

  updateGeometry(patch: Partial<Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation'>>) {
    const o = this.selectedObjects()[0];
    if (!o || this.selectedObjects().length !== 1) return;
    const l = objectToLayer(o)!;
    const next = { ...l, ...patch };
    if (patch.width !== undefined || patch.height !== undefined) {
      if (o instanceof NattaText) {
        const ratio = (patch.width !== undefined ? patch.width / l.width : patch.height! / l.height) || 1;
        o.set({ scaleX: o.scaleX * ratio, scaleY: o.scaleY * ratio });
      } else {
        o.set({ scaleX: (next.width / l.width) * o.scaleX, scaleY: (next.height / l.height) * o.scaleY });
      }
    }
    const nl = objectToLayer(o)!;
    const cx = (patch.x !== undefined ? patch.x : nl.x) + nl.width / 2;
    const cy = (patch.y !== undefined ? patch.y : nl.y) + nl.height / 2;
    o.setPositionByOrigin(new Point(cx, cy), 'center', 'center');
    if (patch.rotation !== undefined) o.rotate(patch.rotation);
    o.setCoords();
    this.canvas!.requestRenderAll();
    this.commit();
  }

  /** แก้ข้อความ/ฟอนต์ของข้อความที่เลือกทั้งหมด */
  async updateText(patch: Partial<Pick<TextLayer, 'text' | 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'textAlign' | 'lineHeight' | 'charSpacing' | 'underline' | 'curve'>> & { fill?: Fill; strokes?: TextStroke[] }) {
    const texts = this.selectedObjects().filter((o): o is NattaText => o instanceof NattaText);
    for (const t of texts) {
      if (patch.fontFamily || patch.fontWeight) await fonts.ensure(patch.fontFamily ?? t.fontFamily, (patch.fontWeight ?? t.fontWeight) as number);
      const props: Record<string, unknown> = {};
      if (patch.text !== undefined) props.text = patch.text;
      if (patch.fontFamily) props.fontFamily = patch.fontFamily;
      if (patch.fontSize) props.fontSize = ptToMm(patch.fontSize) / (t.scaleY || 1);
      if (patch.fontWeight) props.fontWeight = patch.fontWeight;
      if (patch.fontStyle) props.fontStyle = patch.fontStyle;
      if (patch.textAlign) props.textAlign = patch.textAlign;
      if (patch.lineHeight) props.lineHeight = patch.lineHeight;
      if (patch.charSpacing !== undefined) props.charSpacing = patch.charSpacing;
      if (patch.underline !== undefined) props.underline = patch.underline;
      if (patch.fill) props.fill = toFabricFill(patch.fill);
      t.set(props);
      if (patch.strokes) t.setStrokes(patch.strokes.map((s) => ({ ...s, width: s.width / (t.scaleY || 1) })));
      if (patch.curve !== undefined) t.setCurve(patch.curve);
      else if (t.curve && (patch.text !== undefined || patch.fontFamily || patch.fontSize || patch.charSpacing !== undefined)) t.applyCurve();
      t.initDimensions();
      t.setCoords();
      t.dirty = true;
    }
    this.canvas?.requestRenderAll();
    this.commit();
  }

  /** แก้ไขลำดับสระ/วรรณยุกต์ไทยในข้อความที่เลือก */
  fixThaiOrder(): number {
    let n = 0;
    for (const o of this.selectedObjects().length ? this.selectedObjects() : this.canvas?.getObjects() ?? []) {
      if (o instanceof NattaText) {
        const fixed = normalizeThai(o.text);
        if (fixed !== o.text) {
          o.set({ text: fixed });
          o.initDimensions();
          n++;
        }
      }
    }
    if (n) {
      this.canvas?.requestRenderAll();
      this.commit();
    }
    return n;
  }

  updateAppearance(patch: { fill?: Fill | null; stroke?: string | null; strokeWidth?: number; opacity?: number; cornerRadius?: number; shadow?: Layer['shadow']; strokeDash?: number[] | null }) {
    for (const o of this.selectedObjects()) {
      const m = getMeta(o);
      if (patch.opacity !== undefined) o.set({ opacity: patch.opacity });
      if (patch.shadow !== undefined) o.set({ shadow: patch.shadow ? new Shadow({ ...patch.shadow, affectStroke: true }) : null });
      if (o instanceof NattaText) {
        if (patch.fill) o.set({ fill: toFabricFill(patch.fill) });
        o.applyStrokes();
      } else if (o instanceof FabricImage) {
        if (patch.cornerRadius !== undefined && m) {
          m.cornerRadius = patch.cornerRadius;
          applyImageMask(o, m.mask ?? 'none', patch.cornerRadius);
        }
      } else if (m?.type === 'shape') {
        if (patch.fill !== undefined && m.shape !== 'line') o.set({ fill: toFabricFill(patch.fill) ?? '' });
        if (patch.stroke !== undefined) o.set({ stroke: patch.stroke ?? undefined, strokeWidth: patch.stroke ? (patch.strokeWidth ?? (o.strokeWidth || 1)) : 0 });
        else if (patch.strokeWidth !== undefined) o.set({ strokeWidth: patch.strokeWidth });
        if (patch.strokeDash !== undefined) {
          o.set({ strokeDashArray: patch.strokeDash });
          m.strokeDash = patch.strokeDash;
        }
        if (patch.cornerRadius !== undefined && o instanceof Rect) {
          const s = Math.min(o.scaleX, o.scaleY) || 1;
          o.set({ rx: patch.cornerRadius / s, ry: patch.cornerRadius / s });
        }
      }
      o.dirty = true;
    }
    this.canvas?.requestRenderAll();
    this.commit();
  }

  updateImage(patch: { adjust?: ImageAdjust; preserveOriginal?: boolean; mask?: ImageLayer['mask'] }) {
    for (const o of this.selectedObjects()) {
      if (!(o instanceof FabricImage)) continue;
      const m = getMeta(o)!;
      if (patch.adjust) {
        m.adjust = patch.adjust;
        o.filters = buildImageFilters(patch.adjust);
        o.applyFilters();
      }
      if (patch.preserveOriginal !== undefined) m.preserveOriginal = patch.preserveOriginal;
      if (patch.mask) {
        m.mask = patch.mask;
        applyImageMask(o, patch.mask, m.cornerRadius ?? 0);
      }
    }
    this.canvas?.requestRenderAll();
    this.commit();
  }

  renameLayer(id: string, name: string) {
    const o = this.findById(id);
    const m = o && getMeta(o);
    if (m) {
      m.name = name;
      this.commit();
    }
  }

  setRole(role: Layer['role']) {
    for (const o of this.selectedObjects()) {
      const m = getMeta(o);
      if (m) m.role = role;
    }
    this.commit();
  }

  // ------------------------------------------------------------------
  // คำสั่งจัดการวัตถุ
  // ------------------------------------------------------------------
  toggleLock(id?: string) {
    const objs = id ? [this.findById(id)].filter(Boolean) as FabricObject[] : this.selectedObjects();
    if (!objs.length) return;
    const lock = !getMeta(objs[0]!)?.locked;
    for (const o of objs) {
      const m = getMeta(o);
      if (!m) continue;
      m.locked = lock;
      applyLock(o, lock);
    }
    this.canvas?.requestRenderAll();
    this.commit();
  }

  toggleVisible(id?: string) {
    const objs = id ? [this.findById(id)].filter(Boolean) as FabricObject[] : this.selectedObjects();
    if (!objs.length) return;
    const vis = !objs[0]!.visible;
    for (const o of objs) o.set({ visible: vis });
    if (!vis) this.canvas?.discardActiveObject();
    this.canvas?.requestRenderAll();
    this.commit();
  }

  deleteSelected() {
    const c = this.canvas;
    if (!c) return;
    const objs = this.selectedObjects().filter((o) => !getMeta(o)?.locked);
    if (!objs.length) return;
    c.discardActiveObject();
    c.remove(...objs);
    c.requestRenderAll();
    this.commit();
  }

  copy() {
    this.clipboard = this.selectedObjects()
      .map((o) => objectToLayer(o))
      .filter((l): l is Layer => !!l);
    return this.clipboard.length;
  }

  copyCount() {
    return this.clipboard.length;
  }

  cut() {
    const n = this.copy();
    this.deleteSelected();
    return n;
  }

  async paste(offsetMm?: number) {
    if (!this.clipboard.length) return;
    const off = offsetMm ?? Math.min(this.doc.size.widthMm, this.doc.size.heightMm) * 0.02;
    const ids: string[] = [];
    for (const l of this.clipboard) {
      const copy = reId(structuredClone(l));
      shift(copy, off);
      copy.locked = false;
      const o = await layerToObject(copy, assets.resolve);
      this.canvas!.add(o);
      ids.push(copy.id);
    }
    // ครั้งถัดไปวางเลื่อนต่อ
    this.clipboard = this.clipboard.map((l) => {
      const c = structuredClone(l);
      shift(c, off);
      return c;
    });
    this.select(ids);
    this.commit();
  }

  async duplicate() {
    this.copy();
    await this.paste();
  }

  nudge(dx: number, dy: number) {
    const a = this.canvas?.getActiveObject();
    if (!a || getMeta(a)?.locked) return;
    a.set({ left: a.left + dx, top: a.top + dy });
    a.setCoords();
    this.canvas!.requestRenderAll();
    this.commit();
  }

  group() {
    const c = this.canvas;
    const a = c?.getActiveObject();
    if (!c || !(a instanceof ActiveSelection) || a.size() < 2) return;
    const objs = a.removeAll();
    c.discardActiveObject();
    const idxs = objs.map((o) => c.getObjects().indexOf(o));
    const insertAt = Math.max(...idxs);
    c.remove(...objs);
    const g = new Group(objs, { subTargetCheck: false, interactive: false });
    setMeta(g, { id: newId('grp'), name: 'กลุ่ม', role: 'graphic', type: 'group', locked: false });
    c.insertAt(Math.min(insertAt - objs.length + 1, c.getObjects().length), g);
    c.setActiveObject(g);
    c.requestRenderAll();
    this.commit();
  }

  ungroup() {
    const c = this.canvas;
    const g = c?.getActiveObject();
    if (!c || !(g instanceof Group) || g instanceof ActiveSelection) return;
    const idx = c.getObjects().indexOf(g);
    const objs = g.removeAll();
    c.remove(g);
    objs.forEach((o, i) => c.insertAt(idx + i, o));
    c.setActiveObject(new ActiveSelection(objs, { canvas: c }));
    c.requestRenderAll();
    this.commit();
  }

  zOrder(action: 'front' | 'back' | 'forward' | 'backward') {
    const c = this.canvas;
    if (!c) return;
    for (const o of this.selectedObjects()) {
      if (action === 'front') c.bringObjectToFront(o);
      if (action === 'back') c.sendObjectToBack(o);
      if (action === 'forward') c.bringObjectForward(o);
      if (action === 'backward') c.sendObjectBackwards(o);
    }
    c.requestRenderAll();
    this.commit();
  }

  /** ย้ายเลเยอร์ไปตำแหน่งใหม่ในรายการ (index นับจากบนสุด) */
  moveLayer(id: string, toRowIndexFromTop: number) {
    const c = this.canvas;
    const o = this.findById(id);
    if (!c || !o) return;
    const n = c.getObjects().length;
    const target = Math.max(0, Math.min(n - 1, n - 1 - toRowIndexFromTop));
    c.moveObjectTo(o, target);
    c.requestRenderAll();
    this.commit();
  }

  align(kind: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom', to: 'page' | 'selection' = 'selection') {
    const c = this.canvas;
    if (!c) return;
    const objs = this.selectedObjects().filter((o) => !getMeta(o)?.locked);
    if (!objs.length) return;
    const active = c.getActiveObject();
    // ทำงานในพิกัดจริง: ยกเลิก ActiveSelection ชั่วคราว
    const ids = this.selectedIds();
    c.discardActiveObject();
    const boxes = objs.map((o) => o.getBoundingRect());
    let ref: { left: number; top: number; width: number; height: number };
    if (to === 'page' || objs.length === 1) {
      ref = { left: 0, top: 0, width: this.doc.size.widthMm, height: this.doc.size.heightMm };
    } else {
      const l = Math.min(...boxes.map((b) => b.left));
      const t = Math.min(...boxes.map((b) => b.top));
      const r = Math.max(...boxes.map((b) => b.left + b.width));
      const btm = Math.max(...boxes.map((b) => b.top + b.height));
      ref = { left: l, top: t, width: r - l, height: btm - t };
    }
    objs.forEach((o, i) => {
      const b = boxes[i]!;
      let dx = 0;
      let dy = 0;
      if (kind === 'left') dx = ref.left - b.left;
      if (kind === 'hcenter') dx = ref.left + ref.width / 2 - (b.left + b.width / 2);
      if (kind === 'right') dx = ref.left + ref.width - (b.left + b.width);
      if (kind === 'top') dy = ref.top - b.top;
      if (kind === 'vcenter') dy = ref.top + ref.height / 2 - (b.top + b.height / 2);
      if (kind === 'bottom') dy = ref.top + ref.height - (b.top + b.height);
      o.set({ left: o.left + dx, top: o.top + dy });
      o.setCoords();
    });
    if (active) this.select(ids);
    c.requestRenderAll();
    this.commit();
  }

  /** จัดระยะห่างเท่ากันอัตโนมัติ */
  distribute(axis: 'h' | 'v') {
    const c = this.canvas;
    if (!c) return;
    const objs = this.selectedObjects().filter((o) => !getMeta(o)?.locked);
    if (objs.length < 3) return;
    const ids = this.selectedIds();
    c.discardActiveObject();
    const items = objs.map((o) => ({ o, b: o.getBoundingRect() }));
    items.sort((a, b) => (axis === 'h' ? a.b.left - b.b.left : a.b.top - b.b.top));
    const first = items[0]!.b;
    const last = items[items.length - 1]!.b;
    const total = items.reduce((s, i) => s + (axis === 'h' ? i.b.width : i.b.height), 0);
    const span = axis === 'h' ? last.left + last.width - first.left : last.top + last.height - first.top;
    const gap = (span - total) / (items.length - 1);
    let pos = axis === 'h' ? first.left : first.top;
    for (const it of items) {
      const d = pos - (axis === 'h' ? it.b.left : it.b.top);
      it.o.set(axis === 'h' ? { left: it.o.left + d } : { top: it.o.top + d });
      it.o.setCoords();
      pos += (axis === 'h' ? it.b.width : it.b.height) + gap;
    }
    this.select(ids);
    c.requestRenderAll();
    this.commit();
  }

  flip(axis: 'x' | 'y') {
    for (const o of this.selectedObjects()) o.set(axis === 'x' ? { flipX: !o.flipX } : { flipY: !o.flipY });
    this.canvas?.requestRenderAll();
    this.commit();
  }

  // ------------------------------------------------------------------
  // เส้นไกด์
  // ------------------------------------------------------------------
  addGuide(orientation: Guide['orientation'], position: number) {
    this.doc.guides.push({ orientation, position });
    this.syncArtboard();
    this.commit();
    return this.doc.guides.length - 1;
  }

  startGuideDrag(index: number) {
    this.guideDrag = { index };
  }

  /** จบการลากเส้นไกด์: ลากออกนอกพื้นที่งาน = ลบเส้นไกด์ */
  endGuideDrag() {
    if (!this.guideDrag) return;
    const g = this.doc.guides[this.guideDrag.index];
    if (g) {
      const max = g.orientation === 'v' ? this.doc.size.widthMm : this.doc.size.heightMm;
      if (g.position < -this.doc.bleedMm || g.position > max + this.doc.bleedMm) this.doc.guides.splice(this.guideDrag.index, 1);
    }
    this.guideDrag = null;
    if (this.canvas) this.canvas.selection = this.tool === 'select';
    this.syncArtboard();
    this.commit();
  }

  clearGuides() {
    this.doc.guides = [];
    this.syncArtboard();
    this.commit();
  }

  setView(patch: Partial<Pick<EditorController, 'showGrid' | 'showBleed' | 'showSafe' | 'showGuides' | 'snapEnabled' | 'gridMm'>>) {
    Object.assign(this, patch);
    this.syncArtboard();
    this.emit();
  }

  // ------------------------------------------------------------------
  // ครอปภาพแบบลาก
  // ------------------------------------------------------------------
  get cropping() {
    return !!this.crop;
  }

  startCrop(): string | null {
    const c = this.canvas;
    const img = this.selectedObjects()[0];
    if (!c || !(img instanceof FabricImage) || this.selectedObjects().length !== 1) return 'กรุณาเลือกรูปภาพ 1 รูป';
    if (Math.abs(img.angle % 360) > 0.01) return 'ครอปแบบลากใช้กับภาพที่ไม่ได้หมุน (ตั้งมุมเป็น 0 ก่อน)';
    if (img.clipPath) return 'ภาพที่มีกรอบวงกลม/มุมโค้ง กรุณาตั้งทรงเป็นปกติก่อนครอป';
    const m = getMeta(img)!;
    const s = { x: img.scaleX, y: img.scaleY };
    const vis = img.getBoundingRect();
    const natW = m.naturalWidth ?? img.getOriginalSize().width;
    const natH = m.naturalHeight ?? img.getOriginalSize().height;
    const saved = { cropX: img.cropX, cropY: img.cropY, width: img.width, height: img.height, left: img.left, top: img.top, opacity: img.opacity };
    const fullLeft = vis.left - img.cropX * s.x;
    const fullTop = vis.top - img.cropY * s.y;
    img.set({ cropX: 0, cropY: 0, width: natW, height: natH, opacity: 0.4, selectable: false, evented: false });
    img.setPositionByOrigin(new Point(fullLeft + (natW * s.x) / 2, fullTop + (natH * s.y) / 2), 'center', 'center');
    img.setCoords();
    const frame = new Rect({
      left: vis.left + vis.width / 2,
      top: vis.top + vis.height / 2,
      width: vis.width,
      height: vis.height,
      fill: 'rgba(255,255,255,0.01)',
      stroke: '#F59F00',
      strokeWidth: 2,
      strokeUniform: true,
      strokeDashArray: [6, 4],
      lockRotation: true,
      cornerColor: '#F59F00',
    });
    frame.setControlVisible('mtr', false);
    const bound = () => {
      const fl = fullLeft, ft = fullTop, fr = fullLeft + natW * s.x, fb = fullTop + natH * s.y;
      let w = frame.width * frame.scaleX;
      let h = frame.height * frame.scaleY;
      w = Math.min(w, fr - fl);
      h = Math.min(h, fb - ft);
      let l = frame.left - w / 2;
      let t = frame.top - h / 2;
      l = Math.max(fl, Math.min(l, fr - w));
      t = Math.max(ft, Math.min(t, fb - h));
      frame.set({ width: w, height: h, scaleX: 1, scaleY: 1, left: l + w / 2, top: t + h / 2 });
      frame.setCoords();
    };
    frame.on('moving', bound);
    frame.on('scaling', bound);
    c.add(frame);
    c.setActiveObject(frame);
    this.crop = { image: img, frame, saved: { ...saved, fullLeft, fullTop, sx: s.x, sy: s.y } };
    c.requestRenderAll();
    this.emit();
    return null;
  }

  finishCrop(apply: boolean) {
    const c = this.canvas;
    if (!c || !this.crop) return;
    const { image: img, frame, saved } = this.crop;
    const sv = saved as { cropX: number; cropY: number; width: number; height: number; left: number; top: number; opacity: number; fullLeft: number; fullTop: number; sx: number; sy: number };
    c.remove(frame);
    if (apply) {
      const w = frame.width * frame.scaleX;
      const h = frame.height * frame.scaleY;
      const l = frame.left - w / 2;
      const t = frame.top - h / 2;
      const cropX = (l - sv.fullLeft) / sv.sx;
      const cropY = (t - sv.fullTop) / sv.sy;
      img.set({ cropX, cropY, width: w / sv.sx, height: h / sv.sy, opacity: sv.opacity, selectable: true, evented: true });
      img.setPositionByOrigin(new Point(l + w / 2, t + h / 2), 'center', 'center');
      const m = getMeta(img)!;
      m.crop = { x: cropX, y: cropY, width: w / sv.sx, height: h / sv.sy };
    } else {
      img.set({ cropX: sv.cropX, cropY: sv.cropY, width: sv.width, height: sv.height, left: sv.left, top: sv.top, opacity: sv.opacity, selectable: true, evented: true });
    }
    img.setCoords();
    this.crop = null;
    c.setActiveObject(img);
    c.requestRenderAll();
    if (apply) this.commit();
    this.emit();
  }

  /** ข้อความที่แสดงผลจริงบนแคนวาส (ใช้ตรวจสอบก่อนส่งออก) */
  renderedTexts(): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (objs: FabricObject[]) => {
      for (const o of objs) {
        const m = getMeta(o);
        if (o instanceof NattaText && m) out[m.id] = o._textLines.map((l) => l.join('')).join('\n');
        if (o instanceof Group) walk(o.getObjects());
      }
    };
    walk(this.canvas?.getObjects() ?? []);
    return out;
  }

  /** เลเยอร์ที่ถูกเลือกเป็นข้อมูลเมตา */
  selectedMeta(): NattaMeta | undefined {
    const o = this.selectedObjects()[0];
    return o ? getMeta(o) : undefined;
  }

  /** ภาพย่อของงาน (JPEG data URL) */
  thumbnail(maxSide = 480): string | null {
    const c = this.canvas;
    if (!c) return null;
    const W = this.doc.size.widthMm;
    const H = this.doc.size.heightMm;
    const scale = maxSide / Math.max(W, H);
    const saved = c.viewportTransform.slice() as typeof c.viewportTransform;
    const active = c.getActiveObject();
    c.discardActiveObject();
    c.setViewportTransform([1, 0, 0, 1, 0, 0]);
    const art = c.artboard;
    c.artboard = { ...art, showGrid: false, showBleed: false, showSafe: false, showGuides: false, snapLines: [], bleedMm: 0 };
    const el = c.toCanvasElement(scale, { left: 0, top: 0, width: W, height: H });
    c.artboard = art;
    c.setViewportTransform(saved);
    if (active) c.setActiveObject(active);
    c.requestRenderAll();
    // วาดพื้นหลังงานใต้ภาพ
    const out = document.createElement('canvas');
    out.width = el.width;
    out.height = el.height;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(el, 0, 0);
    return out.toDataURL('image/jpeg', 0.82);
  }
}

// ----------------------------------------------------------------------
// ฟังก์ชันช่วย
// ----------------------------------------------------------------------

function defaultName(m: NattaMeta) {
  return { text: 'ข้อความ', image: 'รูปภาพ', shape: 'รูปทรง', group: 'กลุ่ม' }[m.type];
}

function objs_failed(doc: DesignDocument, objs: FabricObject[]): string[] {
  const have = new Set(objs.map((o) => getMeta(o)?.id));
  return doc.layers.filter((l) => !have.has(l.id)).map((l) => l.id);
}

function reId(l: Layer): Layer {
  l.id = newId(l.type === 'text' ? 'txt' : l.type === 'image' ? 'img' : l.type === 'group' ? 'grp' : 'shp');
  if (l.type === 'group') l.children = l.children.map(reId);
  return l;
}

function shift(l: Layer, d: number) {
  l.x += d;
  l.y += d;
  if (l.type === 'group') l.children.forEach((c) => shift(c, d));
}

/** ย่อขนาดตัวอักษรของข้อความให้พอดีกรอบที่ AI กำหนด (วัดด้วยฟอนต์จริง) */
export async function fitTextsToBoxes(doc: DesignDocument): Promise<DesignDocument> {
  const out = structuredClone(doc);
  for (const l of out.layers) {
    if (l.type !== 'text') continue;
    await fonts.ensure(l.fontFamily, l.fontWeight);
    const t = new NattaText(l.text, { fontFamily: l.fontFamily, fontSize: ptToMm(l.fontSize), fontWeight: l.fontWeight, lineHeight: l.lineHeight, charSpacing: l.charSpacing, strokes: l.strokes });
    const w = t.width + (t.strokeWidth || 0);
    const h = t.height + (t.strokeWidth || 0);
    const s = Math.min(1, l.width / w, (l.height * 1.15) / h);
    if (s < 0.999) {
      l.fontSize = Math.max(4, Math.round(l.fontSize * s * 10) / 10);
      l.strokes = l.strokes.map((st) => ({ ...st, width: st.width * s }));
    }
    // ให้กรอบเท่าขนาดข้อความจริง แต่คงจุดกึ่งกลางเดิม
    const cx = l.x + l.width / 2;
    const cy = l.y + l.height / 2;
    l.width = Math.max(1, w * Math.min(s, 1));
    l.height = Math.max(1, h * Math.min(s, 1));
    l.x = cx - l.width / 2;
    l.y = cy - l.height / 2;
    void util;
  }
  return out;
}
