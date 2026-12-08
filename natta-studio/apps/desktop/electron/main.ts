/**
 * NATTA AI DESIGN STUDIO — Electron main process
 * - หน้าต่างโปรแกรม + เมนูภาษาไทย
 * - เปิด/บันทึกไฟล์งาน .natta
 * - ประกอบและเข้ารหัสไฟล์งานพิมพ์ด้วย libvips (sharp) ในเครื่อง: PNG/JPG/TIFF/PDF, CMYK + ICC
 * - ปรับภาพแบบไม่ใช้ AI ในเครื่อง (ภาพลูกค้าไม่ออกนอกเครื่อง)
 * ไม่มี API Key ใด ๆ อยู่ในแอปเดสก์ท็อป — AI เรียกผ่าน Backend เท่านั้น
 */
import { app, BrowserWindow, Menu, dialog, ipcMain, shell, type MenuItemConstructorOptions } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { stitchTiles, encodeRaster, buildRasterPdf, applyOps, validateIcc, parseFont, weightFromSubfamily, detectFileType, setModelDir, analyzeTextRegion, detectTextRegions, vectorizeImage, type ImageOp } from '@natta/engine';

const isMac = process.platform === 'darwin';
const MAX_PROJECT_BYTES = 1024 * 1024 * 1024; // 1 GB
let win: BrowserWindow | null = null;
let dirty = false;
let pendingOpen: string | null = null;

function send(channel: string, ...args: unknown[]) {
  win?.webContents.send(channel, ...args);
}

function projectArg(argv: string[]): string | null {
  return argv.slice(1).find((a) => a.toLowerCase().endsWith('.natta')) ?? null;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    title: 'NATTA AI DESIGN STUDIO',
    backgroundColor: '#FAF9F6',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win?.show());

  const devUrl = process.env.NATTA_DEV_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  // ห้ามเปิดหน้าต่าง/นำทางไปเว็บอื่นภายในแอป — เปิดด้วยเบราว์เซอร์ของระบบแทน
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (devUrl && url.startsWith(devUrl)) return;
    e.preventDefault();
  });

  win.on('close', (e) => {
    if (!dirty) return;
    const r = dialog.showMessageBoxSync(win!, {
      type: 'warning',
      buttons: ['ปิดโดยไม่บันทึก', 'ยกเลิก'],
      defaultId: 1,
      cancelId: 1,
      title: 'ยังไม่ได้บันทึกงาน',
      message: 'มีงานที่ยังไม่ได้บันทึก ต้องการปิดโปรแกรมหรือไม่?',
      detail: 'งานที่ยังไม่ได้บันทึกจะถูกเก็บสำเนากู้คืนไว้ แต่ควรบันทึกเป็นไฟล์ .natta ก่อนปิด',
    });
    if (r === 1) e.preventDefault();
  });
  win.webContents.on('did-finish-load', () => {
    if (pendingOpen) {
      send('open-file', pendingOpen);
      pendingOpen = null;
    }
  });
}

function buildMenu() {
  const m = (label: string, action: string, accelerator?: string): MenuItemConstructorOptions => ({ label, accelerator, click: () => send('menu', action) });
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ label: 'NATTA AI DESIGN STUDIO', submenu: [{ role: 'about' as const, label: 'เกี่ยวกับ' }, { type: 'separator' as const }, { role: 'hide' as const, label: 'ซ่อน' }, { role: 'quit' as const, label: 'ออกจากโปรแกรม' }] }] : []),
    {
      label: 'ไฟล์',
      submenu: [
        m('งานใหม่…', 'new', 'CmdOrCtrl+N'),
        m('เปิดไฟล์งาน…', 'open', 'CmdOrCtrl+O'),
        m('เปิดงานจากเซิร์ฟเวอร์…', 'projects'),
        m('เลือกเทมเพลต…', 'templates'),
        m('ออกแบบป้ายด้วย AI…', 'aiSign'),
        m('ทำอะไรกับภาพนี้ (เริ่มจากภาพ)…', 'imageHub'),
        { type: 'separator' },
        m('จัดหน้าพิมพ์ (หลายชิ้นต่อแผ่น)…', 'imposition'),
        m('ประมวลผลหลายภาพ…', 'batch'),
        m('สร้างตรายาง…', 'stamp'),
        m('คลังกรอบรูป / ฉากหลัง…', 'library'),
        { type: 'separator' },
        m('บันทึก', 'save', 'CmdOrCtrl+S'),
        m('บันทึกเป็นไฟล์ใหม่…', 'saveAs', 'CmdOrCtrl+Shift+S'),
        m('บันทึกขึ้นเซิร์ฟเวอร์', 'saveCloud'),
        m('บันทึกเป็นเทมเพลต…', 'saveTemplate'),
        { type: 'separator' },
        m('ส่งออกไฟล์งานพิมพ์…', 'export', 'CmdOrCtrl+E'),
        ...(isMac ? [] : [{ type: 'separator' as const }, { role: 'quit' as const, label: 'ออกจากโปรแกรม' }]),
      ],
    },
    {
      label: 'แก้ไข',
      submenu: [
        // ใช้ role ของระบบเพื่อให้ช่องพิมพ์ข้อความ (รวมภาษาไทย) ทำงานตามปกติ — แคนวาสรับคีย์ลัดเอง
        { role: 'undo', label: 'เลิกทำ' },
        { role: 'redo', label: 'ทำซ้ำ' },
        { type: 'separator' },
        { role: 'cut', label: 'ตัด' },
        { role: 'copy', label: 'คัดลอก' },
        { role: 'paste', label: 'วาง' },
        { role: 'selectAll', label: 'เลือกทั้งหมด' },
        { type: 'separator' },
        m('ทำสำเนา', 'duplicate', 'CmdOrCtrl+D'),
        m('จัดกลุ่ม', 'group', 'CmdOrCtrl+G'),
        m('แยกกลุ่ม', 'ungroup', 'CmdOrCtrl+Shift+G'),
        m('แก้ลำดับสระ/วรรณยุกต์ไทย', 'fixThai'),
      ],
    },
    {
      label: 'มุมมอง',
      submenu: [
        m('ซูมเข้า', 'zoomIn', 'CmdOrCtrl+='),
        m('ซูมออก', 'zoomOut', 'CmdOrCtrl+-'),
        m('พอดีหน้าจอ', 'fit', 'CmdOrCtrl+0'),
        m('ขนาดจริง 100%', 'actual', 'CmdOrCtrl+1'),
        { type: 'separator' },
        m('แสดง/ซ่อนกริด', 'grid', "CmdOrCtrl+'"),
        m('แสดง/ซ่อนเส้นไกด์', 'guides', 'CmdOrCtrl+;'),
        m('เปิด/ปิด Snap', 'snap'),
        m('แสดง/ซ่อนเส้นตัด', 'bleed'),
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'เต็มหน้าจอ' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const, label: 'Developer Tools' }]),
      ],
    },
    {
      label: 'ช่วยเหลือ',
      submenu: [m('คีย์ลัด', 'shortcuts'), m('ตั้งค่าเซิร์ฟเวอร์และบัญชี', 'settings'), m('เกี่ยวกับโปรแกรม', 'about')],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function toBuf(data: ArrayBuffer | Uint8Array): Buffer {
  return Buffer.from(data instanceof Uint8Array ? data : new Uint8Array(data));
}

// ---------- สิทธิ์เข้าถึงไฟล์ ----------
// หน้าโปรแกรม (renderer) อ่าน/เขียนได้เฉพาะไฟล์และโฟลเดอร์ที่ผู้ใช้เลือกเองผ่านหน้าต่างระบบ
// หรือเปิดด้วยการดับเบิลคลิกไฟล์ .natta เท่านั้น — ป้องกันการเขียนทับไฟล์อื่นในเครื่อง
const grantedFiles = new Set<string>();
const grantedFolders = new Set<string>();
const norm = (p: string) => (isMac || process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
function grantFile(p: string) {
  grantedFiles.add(norm(p));
  return p;
}
function isGrantedFile(p: string) {
  return grantedFiles.has(norm(p));
}
function assertGrantedFolder(folder: string) {
  if (!path.isAbsolute(folder) || !grantedFolders.has(norm(folder))) throw new Error('ไม่มีสิทธิ์เขียนโฟลเดอร์นี้ กรุณาเลือกโฟลเดอร์ใหม่');
}

function safeFileName(name: string): string {
  return path.basename(name).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').slice(0, 180) || 'file';
}

async function readProject(p: string) {
  if (!p.toLowerCase().endsWith('.natta')) throw new Error('ไม่ใช่ไฟล์งาน .natta');
  const st = await fs.stat(p);
  if (st.size > MAX_PROJECT_BYTES) throw new Error('ไฟล์งานใหญ่เกิน 1 GB');
  return { path: p, content: await fs.readFile(p, 'utf8') };
}

interface RasterReq {
  width: number;
  height: number;
  tiles: Array<{ x: number; y: number; data: ArrayBuffer }>;
  format: 'png' | 'jpg' | 'tiff' | 'pdf';
  dpi: number;
  colorMode: 'rgb' | 'cmyk';
  transparent: boolean;
  jpegQuality: number;
  iccPath?: string | null;
  pdf?: { trimWidthMm: number; trimHeightMm: number; bleedMm: number; cropMarks: boolean; title: string; slug?: string; cutPaths?: Array<Array<{ op: 'M' | 'L' | 'C' | 'Z'; p: number[] }>> };
}

const FILTERS: Record<string, Electron.FileFilter> = {
  png: { name: 'PNG', extensions: ['png'] },
  jpg: { name: 'JPEG', extensions: ['jpg', 'jpeg'] },
  tiff: { name: 'TIFF', extensions: ['tif', 'tiff'] },
  pdf: { name: 'PDF', extensions: ['pdf'] },
};

function registerIpc() {
  ipcMain.handle('project:open', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'เปิดไฟล์งาน', filters: [{ name: 'ไฟล์งาน NATTA', extensions: ['natta'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return readProject(grantFile(r.filePaths[0]));
  });
  ipcMain.handle('project:openPath', async (_e, p: string) => {
    if (!isGrantedFile(String(p))) throw new Error('ไม่มีสิทธิ์เปิดไฟล์นี้ กรุณาเปิดผ่านเมนู "เปิด"');
    return readProject(String(p));
  });
  ipcMain.handle('project:save', async (_e, content: string, suggested: string, existing?: string | null) => {
    // บันทึกทับได้เฉพาะไฟล์ที่ผู้ใช้เปิด/บันทึกเองในรอบนี้ — นอกนั้นถามตำแหน่งใหม่
    let target = existing && existing.toLowerCase().endsWith('.natta') && isGrantedFile(existing) ? existing : null;
    if (!target) {
      const r = await dialog.showSaveDialog(win!, { title: 'บันทึกไฟล์งาน', defaultPath: safeFileName(suggested || 'งานออกแบบ.natta'), filters: [{ name: 'ไฟล์งาน NATTA', extensions: ['natta'] }] });
      if (r.canceled || !r.filePath) return null;
      target = grantFile(r.filePath.toLowerCase().endsWith('.natta') ? r.filePath : `${r.filePath}.natta`);
    }
    // เขียนไฟล์ชั่วคราวก่อนแล้วค่อยแทนที่ ป้องกันไฟล์เสียถ้าเครื่องดับระหว่างบันทึก
    const tmp = `${target}.saving`;
    await fs.writeFile(tmp, content, 'utf8');
    await fs.rename(tmp, target);
    return target;
  });
  ipcMain.handle('file:save', async (_e, data: ArrayBuffer, name: string, filterName: string, exts: string[]) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: safeFileName(name), filters: [{ name: filterName, extensions: exts }] });
    if (r.canceled || !r.filePath) return null;
    await fs.writeFile(r.filePath, toBuf(data));
    return r.filePath;
  });
  ipcMain.handle('folder:choose', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'เลือกโฟลเดอร์สำหรับบันทึก', properties: ['openDirectory', 'createDirectory'] });
    const f = r.canceled ? null : (r.filePaths[0] ?? null);
    if (f) grantedFolders.add(norm(f));
    return f;
  });
  ipcMain.handle('folder:write', async (_e, folder: string, name: string, data: ArrayBuffer) => {
    assertGrantedFolder(String(folder));
    const p = path.join(folder, safeFileName(name));
    await fs.writeFile(p, toBuf(data));
    return p;
  });

  ipcMain.handle('export:raster', async (_e, req: RasterReq, suggested: string) => {
    if (req.format === 'png' && req.colorMode === 'cmyk') throw new Error('PNG ไม่รองรับ CMYK');
    // path แบบเต็ม = บันทึกลงโฟลเดอร์ที่เลือกไว้แล้ว (ส่งออกแยกเลเยอร์)
    let target: string;
    if (path.isAbsolute(suggested)) {
      assertGrantedFolder(path.dirname(suggested));
      target = path.join(path.dirname(suggested), safeFileName(suggested));
    } else {
      const r = await dialog.showSaveDialog(win!, { title: 'บันทึกไฟล์งานพิมพ์', defaultPath: safeFileName(suggested), filters: [FILTERS[req.format]!] });
      if (r.canceled || !r.filePath) return null;
      target = r.filePath;
    }
    const stitched = await stitchTiles({ width: req.width, height: req.height, tiles: req.tiles.map((t) => ({ x: t.x, y: t.y, data: toBuf(t.data) })), transparent: req.transparent && req.format === 'png' });
    if (req.iccPath) validateIcc(await fs.readFile(req.iccPath));
    let out: Buffer;
    let colorSpace: string;
    if (req.format === 'pdf') {
      if (!req.pdf) throw new Error('ไม่มีข้อมูลขนาดสำหรับ PDF');
      const img = await encodeRaster(stitched, { format: 'jpg', dpi: req.dpi, colorMode: req.colorMode, jpegQuality: req.jpegQuality, iccProfilePath: req.iccPath ?? null });
      out = await buildRasterPdf({ image: img.data, ...req.pdf });
      colorSpace = img.colorSpace;
    } else {
      const enc = await encodeRaster(stitched, { format: req.format, dpi: req.dpi, colorMode: req.colorMode, jpegQuality: req.jpegQuality, iccProfilePath: req.iccPath ?? null, transparent: req.transparent });
      out = enc.data;
      colorSpace = enc.colorSpace;
    }
    await fs.writeFile(target, out);
    return { path: target, colorSpace, width: req.width, height: req.height };
  });

  ipcMain.handle('icc:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'เลือก ICC Profile (CMYK) ของโรงพิมพ์', filters: [{ name: 'ICC Profile', extensions: ['icc', 'icm'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const info = validateIcc(await fs.readFile(r.filePaths[0]));
    return { path: r.filePaths[0], description: info.description || path.basename(r.filePaths[0]) };
  });

  ipcMain.handle('image:process', async (_e, data: ArrayBuffer, ops: ImageOp[]) => {
    const buf = toBuf(data);
    const t = detectFileType(buf);
    if (!t || t.kind !== 'image' || t.mime === 'image/svg+xml') throw new Error('ไฟล์ภาพไม่รองรับ');
    if (!Array.isArray(ops) || ops.length === 0 || ops.length > 10) throw new Error('คำสั่งปรับภาพไม่ถูกต้อง');
    const r = await applyOps(buf, ops);
    return r.data;
  });

  ipcMain.handle('image:text', async (_e, data: ArrayBuffer, rect?: { x: number; y: number; width: number; height: number }) => {
    const buf = toBuf(data);
    const t = detectFileType(buf);
    if (!t || t.kind !== 'image' || t.mime === 'image/svg+xml') throw new Error('ไฟล์ภาพไม่รองรับ');
    const ok = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    if (rect && !(ok(rect.x) && ok(rect.y) && ok(rect.width) && ok(rect.height))) throw new Error('กรอบไม่ถูกต้อง');
    return rect ? [await analyzeTextRegion(buf, rect)] : detectTextRegions(buf);
  });

  ipcMain.handle('image:vectorize', async (_e, data: ArrayBuffer, o: { colors?: unknown; detail?: unknown; removeBackground?: unknown; aiPrep?: unknown }) => {
    const buf = toBuf(data);
    const t = detectFileType(buf);
    if (!t || t.kind !== 'image' || t.mime === 'image/svg+xml') throw new Error('ไฟล์ภาพไม่รองรับ');
    const colors = typeof o?.colors === 'number' && Number.isFinite(o.colors) ? Math.max(0, Math.min(16, Math.round(o.colors))) : 0;
    const detail = o?.detail === 'low' || o?.detail === 'high' ? o.detail : 'medium';
    return vectorizeImage(buf, { colors, detail, removeBackground: o?.removeBackground === true, aiPrep: o?.aiPrep !== false });
  });

  ipcMain.handle('font:parse', async (_e, data: ArrayBuffer) => {
    const buf = toBuf(data);
    const t = detectFileType(buf);
    if (!t || (t.mime !== 'font/ttf' && t.mime !== 'font/otf')) throw new Error('รองรับเฉพาะไฟล์ฟอนต์ TTF/OTF');
    const info = parseFont(buf);
    if (info.embedding === 'restricted') throw new Error(`ฟอนต์ "${info.family}" ตั้งค่าลิขสิทธิ์ห้ามฝัง (Restricted License) กรุณาใช้ฟอนต์ที่ได้รับอนุญาต`);
    return { family: info.family, weight: weightFromSubfamily(info.subfamily), italic: /italic|oblique/i.test(info.subfamily), thai: info.supportsThai, mime: t.mime };
  });

  ipcMain.on('app:dirty', (_e, d: boolean) => {
    dirty = !!d;
    win?.setDocumentEdited?.(dirty);
  });
}

// อนุญาตให้เปิดโปรแกรมได้หน้าต่างเดียว (ดับเบิลคลิกไฟล์ .natta ส่งเข้าหน้าต่างเดิม)
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const p = projectArg(argv);
    if (p) send('open-file', grantFile(p));
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.on('open-file', (e, p) => {
    e.preventDefault();
    grantFile(p);
    if (win && !win.webContents.isLoading()) send('open-file', p);
    else pendingOpen = p;
  });
  void app.whenReady().then(() => {
    // โมเดลตัดฉาก (MODNet) เก็บในโฟลเดอร์ข้อมูลของแอป ดาวน์โหลดครั้งแรกที่ใช้
    setModelDir(path.join(app.getPath('userData'), 'models'));
    pendingOpen = pendingOpen ?? projectArg(process.argv);
    if (pendingOpen) grantFile(pendingOpen);
    registerIpc();
    buildMenu();
    createWindow();
    app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
  });
  app.on('window-all-closed', () => {
    if (!isMac) app.quit();
  });
}
