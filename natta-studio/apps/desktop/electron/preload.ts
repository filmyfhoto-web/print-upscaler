/** ส่วนเชื่อมระหว่างหน้าโปรแกรมกับระบบไฟล์ (เปิดเฉพาะฟังก์ชันที่จำเป็น ผ่าน contextBridge) */
import { contextBridge, ipcRenderer } from 'electron';

const api = {
  isElectron: true as const,
  platform: process.platform,
  openProject: () => ipcRenderer.invoke('project:open'),
  openProjectPath: (p: string) => ipcRenderer.invoke('project:openPath', p),
  saveProject: (content: string, suggestedName: string, path?: string | null) => ipcRenderer.invoke('project:save', content, suggestedName, path ?? null),
  saveFile: (data: ArrayBuffer, name: string, filterName: string, exts: string[]) => ipcRenderer.invoke('file:save', data, name, filterName, exts),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  writeFileInFolder: (folder: string, name: string, data: ArrayBuffer) => ipcRenderer.invoke('folder:write', folder, name, data),
  exportRaster: (req: unknown, suggestedName: string) => ipcRenderer.invoke('export:raster', req, suggestedName),
  pickIccProfile: () => ipcRenderer.invoke('icc:pick'),
  processImage: async (data: ArrayBuffer, ops: unknown[]) => {
    const out: Uint8Array = await ipcRenderer.invoke('image:process', data, ops);
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  },
  vectorize: (data: ArrayBuffer, opts: unknown) => ipcRenderer.invoke('image:vectorize', data, opts),
  analyzeText: (data: ArrayBuffer, rect?: { x: number; y: number; width: number; height: number }) => ipcRenderer.invoke('image:text', data, rect),
  parseFont: (data: ArrayBuffer) => ipcRenderer.invoke('font:parse', data),
  onMenu: (cb: (action: string) => void) => {
    const h = (_e: unknown, a: string) => cb(a);
    ipcRenderer.on('menu', h);
    return () => ipcRenderer.removeListener('menu', h);
  },
  onOpenFile: (cb: (path: string) => void) => {
    const h = (_e: unknown, p: string) => cb(p);
    ipcRenderer.on('open-file', h);
    return () => ipcRenderer.removeListener('open-file', h);
  },
  setDirty: (d: boolean) => ipcRenderer.send('app:dirty', d),
};

contextBridge.exposeInMainWorld('natta', api);
