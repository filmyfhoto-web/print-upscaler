# CHANGELOG — NATTA AI DESIGN STUDIO

## V4.0 Phase 1 — โครงเมนูรวม Design / Photo / Print Studio (กำลังพัฒนา)

จุดสำรองก่อนแก้ไข: Git tag `checkpoint/pre-v4` (commit `e42c4ec`)

### เพิ่ม
- **เมนูหลักแบบแถบด้านข้าง** (หน้าแรก) จัดกลุ่ม DESIGN STUDIO / PHOTO STUDIO / PRINT STUDIO / ASSET LIBRARY / MANAGEMENT
  พร้อมการ์ดโมดูลที่บอกสถานะตามจริง: `พร้อมใช้` / `ใช้ได้บางส่วน` / `กำลังพัฒนา · Phase N` (ปุ่มของส่วนที่ยังไม่มีจะถูกปิด)
- **ทะเบียนโมดูล** `packages/shared/src/modules.ts` — แหล่งข้อมูลเดียวของเมนู สถานะ และคำสั่งที่ผูกกับฟังก์ชันจริง
- **Feature Flags**: ตัวแปร `DISABLED_MODULES` ที่ Backend + `GET /api/features` (ไม่มีข้อมูลลับ ไม่ต้องเข้าสู่ระบบ)
- **Photo Studio → แต่งภาพ AI / ตัดฉากหลัง / ขยายภาพ**: เลือกรูป → สร้างงานขนาดเท่ารูปจริงที่ 300 DPI → เลือกรูปให้ทันที และเปิดเครื่องมือในแถบคุณสมบัติ
  (รูปตั้งค่า "รักษาภาพบุคคลต้นฉบับ" ไว้เป็นค่าเริ่มต้น)
- ทางลัด **สติกเกอร์ / ภาพหน้าศพ** เปิดหน้าเทมเพลตที่หมวดนั้นโดยตรง

### แก้ไขไฟล์
- `packages/shared/src/modules.ts` (ใหม่), `packages/shared/src/index.ts`, `packages/shared/test/modules.test.ts` (ใหม่)
- `apps/server/src/config.ts`, `apps/server/src/app.ts`, `apps/server/test/api.test.ts`
- `apps/desktop/src/components/StudioHome.tsx` (ใหม่), `apps/desktop/src/App.tsx`, `apps/desktop/src/commands.ts`,
  `apps/desktop/src/editor/EditorController.ts`, `apps/desktop/src/dialogs/TemplatesDialog.tsx`, `apps/desktop/src/lib/api.ts`, `apps/desktop/src/styles.css`

### ไม่เปลี่ยน
- ฐานข้อมูล (ไม่มี migration ใน Phase นี้), ระบบเข้าสู่ระบบ, การส่งออก, Deployment (`render.yaml`), ระบบ print-upscaler เดิม

### สถานะโมดูล (ตามจริง)
| โมดูล | สถานะ |
|---|---|
| ออกแบบป้าย, Canvas Editor, กำหนดขนาดงาน, ระบบ DPI, ส่งออก PDF (raster), คลังแม่แบบ, คลังฟอนต์, ประวัติงาน, จัดการโปรเจกต์, ตั้งค่าโปรแกรม | ✅ พร้อมใช้ (ของเดิม) |
| สติกเกอร์ (ยังไม่มีไดคัท), แต่งภาพ AI, ภาพหน้าศพ (มีแค่เทมเพลต), ตัดฉากหลัง (เฉพาะพื้นสีเรียบ), ขยายภาพ (Lanczos ไม่ใช่ AI), ตั้งค่า AI | 🟡 บางส่วน |
| เปลี่ยนชุด, ภาพรับปริญญา, คลังชุด, คลังฉากหลัง, คลังกรอบรูป | ⏳ Phase 2 |
| รูปติดบัตร | 🟡 บางส่วน (Phase 2 เริ่มแล้ว — ดูด้านล่าง) |
| ตรายาง, แปลงเวกเตอร์, จัดหน้าพิมพ์, ประมวลผลหลายภาพ | ⏳ Phase 3 |
| ซ่อมภาพเก่า, คลังพร้อมท์ AI / GPT Assisted Mode | ⏳ Phase 4 (ต้องใช้ Image Provider หรือติดตั้งโมเดลเพิ่ม) |
| เชื่อมต่อ natta.print | ⏳ Phase 5 (รอข้อมูล URL/API ของระบบ) |

## แก้ไขการ Deploy บน Render
- `render.yaml`: ใช้ `npm ci --include=dev` ทั้ง API และเว็บ (Render ตั้ง `NODE_ENV=production` ทำให้ `npm ci` ข้าม devDependencies เช่น esbuild/vite แล้ว build ล้ม)
- `apps/server/package.json`: ย้าย `esbuild` เป็น dependency ของเซิร์ฟเวอร์ (ใช้ใน `build.mjs`) เพื่อให้ build ได้แม้คำสั่ง build เดิม (`npm ci` ไม่มี `--include=dev`) ยังค้างอยู่ใน Render
- ทดสอบจำลอง: ติดตั้งใหม่ + build + `npm start` โหมด production → migration, สร้าง admin, `/api/health`, `/api/features`, login ผ่าน; เมื่อไม่มี `OPENAI_API_KEY` เซิร์ฟเวอร์ยังเปิดได้ และแสดงว่า AI ยังไม่ตั้งค่า

## แก้ปัญหาเข้าสู่ระบบบน Render
- `ADMIN_RESET_PASSWORD=true` (ใหม่): ตั้งรหัสผ่านของ `ADMIN_USERNAME` ใหม่จาก `ADMIN_PASSWORD` ตอนเริ่มเซิร์ฟเวอร์ — เดิม `ADMIN_PASSWORD` ใช้เฉพาะตอนสร้าง admin ครั้งแรก แก้ทีหลังไม่มีผล (`apps/server/src/auth.ts`, `config.ts`, `index.ts`)
- `CORS_ORIGINS` ไม่สนใจ `/` ท้ายลิงก์แล้ว (เดิมใส่ `https://...onrender.com/` จะเชื่อมต่อไม่ได้)
- เทสต์ใหม่ใน `apps/server/test/api.test.ts`
- หน้าเข้าสู่ระบบ: ถ้าเซิร์ฟเวอร์ทำงานอยู่แต่ CORS ไม่อนุญาต จะบอกชัดว่าต้องใส่ลิงก์ไหนใน `CORS_ORIGINS` (`apps/desktop/src/lib/net-error.ts` + เทสต์)

## V4.0 Phase 2 — รูปติดบัตร (เริ่ม)
ใช้งานได้จริง:
- เมนู PHOTO STUDIO → **รูปติดบัตร** เปิดหน้าต่างใหม่ (`apps/desktop/src/dialogs/IdPhotoDialog.tsx`)
- ครอปตามสัดส่วนรูปจริง: ลากเลื่อน/ซูม มีเส้นช่วยวางใบหน้า และแสดง DPI จริงของรูป (เตือนเมื่อต่ำกว่า 250)
- ขนาดเริ่มต้น 1 นิ้ว / 1 นิ้วทรงยาว / 1.5 นิ้ว / 2 นิ้ว / พาสปอร์ต-วีซ่า 35×45 / วีซ่าอเมริกา 51×51 มม. — แก้เป็นขนาดของร้านได้ และจำค่าล่าสุด
- เปลี่ยนสีฉาก (ขาว/ฟ้า/ฟ้าอ่อน/เทา/สีอื่น) โดยตัดฉากหลังสีเรียบด้วย libvips (ไม่ใช้ AI) ปรับความไวได้
- จัดหลายรูปต่อแผ่น 4×6 / 5×7 นิ้ว / A4 / A5 อัตโนมัติ (เลือกแนวที่ได้มากที่สุด) กำหนดจำนวน ระยะห่าง ขอบ และเส้นตัด
- ผลลัพธ์เป็นงานในเอดิเตอร์ (ทุกรูปเป็นเลเยอร์ภาพที่ครอปจากไฟล์เดียว, `preserveOriginal`) ส่งออก PNG/JPG/PDF 300 DPI ด้วยระบบเดิม
- คำนวณใน `packages/shared/src/idphoto.ts` + เทสต์ `packages/shared/test/idphoto.test.ts`

ยังไม่มี (ระบุตามจริง):
- ~~ตรวจจับใบหน้า/จัดตำแหน่งอัตโนมัติ~~ / ~~ตัดฉากหลังที่ไม่ใช่สีเรียบ~~ → ดูหัวข้อ "AI ตัดคน" ด้านล่าง
- ขนาดรูป "นิ้ว" ยังเป็นค่าเริ่มต้นที่ต้องให้ร้านยืนยัน เพราะแต่ละหน่วยงานใช้ขนาดต่างกัน

## V4.0 Phase 2 — รูปติดบัตร: AI ตัดคน + จัดตำแหน่งอัตโนมัติ
ใช้งานได้จริง:
- **AI ตัดคนออกจากฉาก** ด้วยโมเดล MODNet (portrait matting, Apache-2.0) รันในเครื่อง/เซิร์ฟเวอร์ของร้านผ่าน `onnxruntime-node`
  - ไม่ส่งรูปลูกค้าออกภายนอก ไม่มีค่าใช้จ่ายต่อภาพ ไม่ต้องมี API Key (~0.6 วินาที/ภาพบน CPU)
  - ไม่สร้างพิกเซลใหม่: พิกเซลทึบ (ใบหน้า เสื้อผ้า) เป็นของเดิม 100% — แก้สีเฉพาะขอบโปร่งแสง (เส้นผม) ไม่ให้มีขอบสีฉากเก่าติด
  - ไฟล์โมเดล (~26 MB) ดาวน์โหลดจาก Hugging Face แบบตรึง revision และตรวจ SHA-256 ทุกครั้ง; เซิร์ฟเวอร์ดาวน์โหลดตอน build (`apps/server/build.mjs`, ข้ามได้ด้วย `NATTA_SKIP_MODEL_FETCH=1`) และตอนเริ่มทำงาน, แอปเดสก์ท็อปเก็บไว้ในโฟลเดอร์ userData และดาวน์โหลดเมื่อใช้ครั้งแรก
- หน้าต่างรูปติดบัตร: เลือกวิธีตัดฉาก **AI ตัดคน (ค่าเริ่มต้น)** / ตัดพื้นสีเรียบ (แบบเดิม); เลือกรูปแล้วตัดคนให้ทันที
- **จัดตำแหน่งอัตโนมัติ** จากรูปร่างศีรษะใน alpha matte (`autoIdCrop` ใน `packages/shared/src/idphoto.ts`) — ศีรษะสูง ~70% ของรูป ขอบบน ~10%; ลาก/ซูมเองได้ และมีปุ่ม "จัดตำแหน่งอัตโนมัติ"
- แถบคุณสมบัติรูปภาพ: ปุ่ม **ตัดคนออกจากฉาก (AI)** (image op ใหม่ `removeBackgroundAi`)

### แก้ไขไฟล์
- ใหม่: `packages/engine/src/matting.ts`, `packages/engine/test/matting.test.ts`, `packages/engine/test/fixtures/portrait-fictional.jpg` (+README — ภาพบุคคลสมมติที่สร้างด้วย AI), `apps/server/src/fetch-model.ts`, `.npmrc` (`onnxruntime-node-install=skip` — ไม่ดาวน์โหลด CUDA ~500 MB)
- แก้: `packages/engine/src/{imageops,index}.ts`, `packages/engine/package.json`, `packages/shared/src/{idphoto,api,modules}.ts`, `packages/shared/test/idphoto.test.ts`,
  `apps/server/{build.mjs,package.json}`, `apps/server/src/{index.ts,routes/ai.ts}`, `apps/server/test/api.test.ts`,
  `apps/desktop/{package.json,electron/build.mjs,electron/main.ts}`, `apps/desktop/src/dialogs/IdPhotoDialog.tsx`, `apps/desktop/src/components/PropertiesPanel.tsx`, `.gitignore` (`models/`)

### ไม่เปลี่ยน
- ฐานข้อมูล (ไม่มี migration), ระบบเดิมทั้งหมด, `render.yaml`

### ยังไม่มี / ข้อจำกัด (ระบุตามจริง)
- จัดตำแหน่งอัตโนมัติประมาณจากรูปร่างศีรษะ **ไม่ใช่ระบบตรวจจับใบหน้า** และไม่ตรวจข้อกำหนดหน่วยงาน (เช่น หลับตา/เอียงหน้า) — ควรตรวจก่อนพิมพ์
- AI ตัดคนออกแบบมาสำหรับภาพบุคคล ไม่เหมาะกับภาพสินค้า/สิ่งของ
- แอปเดสก์ท็อป: ยังไม่ได้ทดสอบตัวติดตั้งจริงบน Windows/macOS ที่มี `onnxruntime-node` (ทดสอบแล้วบน Linux/เว็บ); macOS รองรับเฉพาะ Apple Silicon (arm64) เพราะ onnxruntime ไม่มีไฟล์สำหรับ Mac Intel
- Render แผน Starter (RAM 512 MB): ใช้หน่วยความจำเพิ่มระหว่างตัดภาพใหญ่ — ถ้าภาพใหญ่มากแล้วเซิร์ฟเวอร์รีสตาร์ต ให้ย่อภาพก่อนหรือเพิ่มแผน
- ขนาดรูป "นิ้ว" ยังต้องให้ร้านยืนยัน
