// รวมโค้ด backend (รวม @natta/shared และ @natta/engine) เป็นไฟล์เดียวสำหรับ deploy
import { build } from 'esbuild';
import fs from 'node:fs';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: 'dist/index.js',
  sourcemap: true,
  // แพ็กเกจที่มี native binary หรือโหลดไฟล์เอง ไม่ bundle
  external: ['sharp', 'pg', 'pg-native', 'bcryptjs', 'onnxruntime-node'],
  banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
});
fs.cpSync('src/migrations', 'dist/migrations', { recursive: true });
// สคริปต์ดาวน์โหลดโมเดลตัดฉากล่วงหน้า (ไม่ทำให้ build ล้มถ้าไม่มีอินเทอร์เน็ต)
await build({ entryPoints: ['src/fetch-model.ts'], bundle: true, platform: 'node', target: 'node20', format: 'esm', outfile: 'dist/fetch-model.js', external: ['sharp', 'onnxruntime-node'] });
if (process.env.NATTA_SKIP_MODEL_FETCH !== '1') {
  const { execFileSync } = await import('node:child_process');
  try {
    execFileSync(process.execPath, ['dist/fetch-model.js'], { stdio: 'inherit' });
  } catch {
    console.warn('[natta] ข้ามการดาวน์โหลดโมเดลตอน build');
  }
}
console.log('built dist/index.js');
