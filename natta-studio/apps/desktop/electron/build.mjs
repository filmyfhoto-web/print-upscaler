// รวมโค้ด Electron main/preload เป็นไฟล์ CommonJS (sharp เป็น native module จึงไม่รวมเข้าไป)
import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', target: 'node22', format: 'cjs', sourcemap: true, logLevel: 'info' };
await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.cjs', external: ['electron', 'sharp', 'onnxruntime-node', 'tesseract.js'] });
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.cjs', external: ['electron'] });
