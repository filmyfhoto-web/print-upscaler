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
| รูปติดบัตร, เปลี่ยนชุด, ภาพรับปริญญา, คลังชุด, คลังฉากหลัง, คลังกรอบรูป | ⏳ Phase 2 |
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
