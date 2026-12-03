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
  external: ['sharp', 'pg', 'pg-native', 'bcryptjs'],
  banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
});
fs.cpSync('src/migrations', 'dist/migrations', { recursive: true });
console.log('built dist/index.js');
