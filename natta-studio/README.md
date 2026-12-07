# NATTA AI DESIGN STUDIO

> 📖 **คู่มือการใช้งานสำหรับพนักงาน:** [docs/USER_GUIDE.md](docs/USER_GUIDE.md)

โปรแกรมออกแบบป้ายและงานพิมพ์ภาษาไทยด้วย AI สำหรับร้าน **นัฐภรณ์ / NATTA GROUP**
ใช้งานได้ทั้ง **แอปเดสก์ท็อป (Windows / macOS / Linux)** และ **เว็บเบราว์เซอร์** โดยมี Backend บน Render + PostgreSQL

> โฟลเดอร์นี้แยกจากระบบ print-upscaler เดิมทั้งหมด (ฐานข้อมูลใช้ schema แยก `natta_studio`) — ไม่กระทบระบบเดิม

---

## เมนูหลัก V4 (กำลังพัฒนา)
หน้าแรกมีเมนูด้านข้างแบ่งเป็น DESIGN / PHOTO / PRINT STUDIO, ASSET LIBRARY และ MANAGEMENT โดยแต่ละโมดูลแสดงสถานะตามจริง ส่วนที่ยังไม่พัฒนาจะถูกปิดและบอก Phase — รายละเอียดใน [CHANGELOG.md](CHANGELOG.md)

## สถานะความสามารถ (ตามจริง)

| ส่วน | สถานะ | หมายเหตุ |
|---|---|---|
| Canvas: เลือก/ลาก/ย่อขยาย/หมุน, จัดแนว, กระจาย, กลุ่ม, Undo/Redo, คัดลอก/วาง, ล็อก/ซ่อน, ครอป, Snap, ไม้บรรทัด, เส้นไกด์, ซูม, แพน | ✅ ใช้งานได้ | ทดสอบในเบราว์เซอร์จริงและแอปที่แพ็กแล้ว |
| หลายแท็บ, แถบสถานะ (ขนาด/DPI/ซูม/พิกัด) | ✅ | |
| ข้อความไทยจริง (ไม่ฝังในภาพ), ฟอนต์ 10 ตระกูล (Prompt, Kanit, Sarabun, Krub, Mitr, Bai Jamjuree, Chakra Petch, Charm, Pridi, Taviraj) | ✅ | ฟอนต์ OFL ฝังมากับโปรแกรม |
| อัปโหลดฟอนต์ TTF/OTF, น้ำหนัก, สี, ไล่สี, เส้นขอบหลายชั้น, เงา, ระยะตัวอักษร, ข้อความโค้ง | ✅ | ฟอนต์ที่ห้ามฝัง (fsType restricted) จะถูกปฏิเสธ |
| ตรวจข้อความก่อนส่งออก (ตัวอักษรตรงกับข้อความลูกค้า, วรรณยุกต์ลอย, ฟอนต์หาย) | ✅ | อยู่ในหน้าส่งออก (Preflight) |
| ส่งออก PNG / JPG / TIFF + ฝัง DPI, PNG โปร่งใส, แยกเลเยอร์ | ✅ | เรนเดอร์แบบแบ่งชิ้น 4096 px รองรับงานใหญ่ (ทดสอบ 300 ล้านพิกเซล) |
| **CMYK** (JPG / TIFF / PDF) | ✅ แปลงจริงด้วย libvips + LittleCMS | ค่าเริ่มต้นใช้โปรไฟล์ CMYK ทั่วไปของ libvips (**ไม่ใช่มาตรฐานโรงพิมพ์**) — ควรเลือกไฟล์ ICC ของโรงพิมพ์ (เช่น FOGRA39) และพิมพ์ทดสอบ |
| **PDF** | ✅ แบบ **ภาพ (raster)** ตาม DPI | มี TrimBox/BleedBox และเส้นตัด — **เนื้อหาไม่ใช่เวกเตอร์** |
| **SVG** | ✅ ข้อความและรูปทรงเป็นเวกเตอร์จริง ฝังฟอนต์ | รูปถ่ายฝังเป็นภาพ (ไม่ใช่เวกเตอร์) |
| Bleed, Safe zone, Preflight, ขนาดมาตรฐาน (A3/A4, 12×18" ภาพหน้าศพ, 16×20", แผ่นสติ๊กเกอร์ 13×19", ไวนิลขนาดใหญ่), 72–300 DPI | ✅ | ไวนิลตั้งตัดตก 3 ซม./ปลอดภัย 6 ซม. อัตโนมัติ · Preflight ตรวจข้อความล้นขอบงาน |
| ป้ายเมนู / ราคา (จัดหน้าอัตโนมัติ) | ✅ | บรรทัดละเมนู (# = หมวด) → 1–3 คอลัมน์ ราคาชิดขวา ตัวอักษรเท่ากัน ย่อให้พอดี แบ่งคอลัมน์ตามหมวด 5 โทนสี → ข้อความจริงทุกตัว (เก็บตามที่พิมพ์) — ยังไม่มีรูปเมนู/ไอคอนอัตโนมัติ |
| สไตล์ข้อความของฉัน (บันทึกเอง) | ✅ | เก็บฟอนต์/สี/เส้นขอบ/เงา/ระยะ เป็นสัดส่วนขนาดตัวอักษร ใช้ได้ทุกงาน — เก็บในเครื่องนี้เท่านั้น (ยังไม่ซิงก์ข้ามเครื่อง) |
| ไฟล์งาน `.natta` (ฝังรูปและฟอนต์ที่อัปโหลด), เปิดไฟล์ด้วยดับเบิลคลิก | ✅ | |
| บันทึกอัตโนมัติ (ทุก 60 วินาที) + กู้คืนงานค้าง, Revisions, ทำสำเนางาน | ✅ | |
| ข้อมูลงาน: ลูกค้า / เลขที่งานอัตโนมัติ / สถานะ, คลังโลโก้-รูป-ฟอนต์, สิทธิ์ Admin/Employee | ✅ | ต้องเข้าสู่ระบบเซิร์ฟเวอร์ |
| เทมเพลต 11 หมวด + บันทึกเทมเพลตเอง | ✅ | |
| ปรับภาพไม่ใช้ AI: เพิ่มความคม, ลดนอยส์, ปรับแสงอัตโนมัติ, ปรับสี, ขยายพื้นหลัง (สะท้อนขอบ) | ✅ | |
| ขยายความละเอียดแบบคำนวณ (Lanczos) | ✅ | ไม่สร้างรายละเอียดใหม่ ใบหน้าไม่ถูกเปลี่ยน (มีแบบ AI แยกด้านล่าง) |
| ลบพื้นหลัง (ไม่ใช้ AI) | ⚠️ จำกัด | ใช้ได้ดีกับพื้นหลังสีเรียบต่อเนื่องจากขอบภาพ (เช่น ฉากถ่ายรูป) — ไม่เหมาะกับพื้นหลังซับซ้อน |
| ขยายภาพด้วย AI (Real-ESRGAN ในเครื่อง) | ✅ AI ×4 (ป้ายขยายต่อแบบคำนวณถึง ×16) + ปรับชัดไม่ขยาย | ไม่ส่งรูปออกภายนอก ไม่มีค่าใช้จ่าย ปรับความแรงได้ (ภาพบุคคลจำกัด 60%) เทียบก่อน/หลัง โหมดป้าย: ขนาดไวนิล/โรลอัพหรือกรอกเอง (ล็อกสัดส่วน), 72/100/150/300 DPI, ลากวาง/Ctrl+V — AI เติมรายละเอียดเอง ไม่ใช่รายละเอียดจริงของภาพ, ตัวหนังสือเล็กอาจเพี้ยน (ให้พิมพ์ใหม่เป็นเลเยอร์ข้อความ), ผลเป็นภาพ ไม่ใช่เวกเตอร์ |
| แทนข้อความในภาพด้วยตัวอักษรจริง (OCR ในเครื่อง) | ✅ | Tesseract ไทย/อังกฤษ อ่านเป็นข้อความตั้งต้น — ผู้ใช้ต้องตรวจทุกตัวก่อนวาง; ลบข้อความเดิมได้ดีบนพื้นเรียบ/ไล่สี |
| แปลงภาพเป็นเวกเตอร์ SVG (ลากเส้นในเครื่อง) | ⚠️ บางส่วน | โลโก้/กราฟิกสีเรียบ → SVG จริง เลือกแบบ (โลโก้สีเรียบ/ขาวดำ/หลายสี) จำนวนสีหมึก (ไม่นับพื้น) ลักษณะเส้น ตัดพื้นขาว เกลาภาพด้วย AI ในเครื่อง · ข้อความในโลโก้ส่งต่อไปพิมพ์ใหม่เป็นตัวอักษรจริงได้ (ไม่ได้อ่านตัวอักษรอัตโนมัติ) — ภาพถ่าย/ไล่สีได้ผลไม่ดี, SVG เป็นสี RGB, เมื่อวางลงงานแล้วส่งออก PDF ยังเป็นภาพตาม DPI |
| จัดหน้าพิมพ์ (หลายชิ้นต่อแผ่น) | ✅ | งานที่เปิดอยู่/ไฟล์ภาพ บน A4/A3/SRA3/13×19/กำหนดเอง หมุนอัตโนมัติ ตัดตก ระยะห่าง/ตัดชนกัน เส้นตัด จำนวนแผ่น — ชิ้นงานเป็นภาพตาม DPI, ยังไม่มีหน้า-หลัง/หลายงานในแผ่นเดียว |
| ประมวลผลหลายภาพ | ✅ | สูงสุด 50 ภาพ: แสงอัตโนมัติ ลดนอยส์ AI ขยาย/ปรับชัด ตัดฉาก ย่อ PNG/JPG ฝัง DPI → โฟลเดอร์ (เดสก์ท็อป) / ZIP (เว็บ) — ทำทีละภาพ ไม่มีคิวเบื้องหลัง |
| ตรายาง (กลม/วงรี/สี่เหลี่ยม) | ✅ | 9 ขนาด/กำหนดเอง เส้นเดียว/คู่ ข้อความโค้งบน-ล่าง (สระ/วรรณยุกต์ไม่แยก ย่ออัตโนมัติ ไม่ชนดาว) ข้อความกลางหลายบรรทัด สีหมึก → เลเยอร์แก้ไขได้ 600 DPI + ไฟล์ทำบล็อกกลับด้านขาว-ดำ; ส่งออก SVG เป็นเวกเตอร์ (ข้อความ+เส้น ฝังฟอนต์) — ข้อความโค้งเป็นตัวอักษรแยกทีละตัว แก้คำต้องสร้างใหม่, ไม่มีโลโก้กลางวงอัตโนมัติ |
| เส้นไดคัทสติกเกอร์ | ✅ | เลือกภาพ → ✂ สร้างเส้นไดคัท: ตามรูปทรงภาพ (ขยายจากขอบโปร่งใสด้วยระยะจริงทุกทิศ เติมรู เชื่อมชิ้นที่ใกล้กันได้) / สี่เหลี่ยมมุมมน / วงรี + พื้นขาวใต้ภาพ → เลเยอร์ path ชื่อ CutContour (ตามมุมหมุนภาพ) + ดาวน์โหลด SVG เฉพาะเส้นตัด — ภาพต้องมีพื้นโปร่งใสก่อน, PDF ยังไม่มี spot color (ซ่อนเลเยอร์เส้นตัดก่อนส่งออกไฟล์พิมพ์) |
| ซ่อมภาพเก่า | ⚠️ บางส่วน | ลบฝุ่น/คราบจุดและรอยขีดบาง ๆ (แทนเฉพาะจุดด้วยค่ากลางรอบข้าง ข้ามบริเวณรายละเอียดมากเช่นตา) ลดเกรน แสงอัตโนมัติ แก้อมเหลือง ขาวดำ AI ปรับชัด/ขยาย (จำกัด 60%) เทียบก่อน/หลัง — ทำในเครื่อง ไม่สร้างใบหน้าใหม่; ยังซ่อมรอยฉีกขาด/ส่วนหายขนาดใหญ่ และลงสีภาพขาวดำไม่ได้ |
| คลังกรอบรูป / ฉากหลัง / ชุด | ✅ / ✅ / ⚠️ | กรอบสำเร็จรูป 8 แบบเป็นรูปทรงเวกเตอร์ปรับตามขนาดงาน (ทอง ไม้ โพลารอยด์ ไว้อาลัย รับปริญญา ฯลฯ) · ฉากหลัง 14 แบบ (สีเรียบ/ไล่เฉด) · อัปโหลดกรอบ/ฉากหลัง/ชุดของร้านเข้าคลังกลาง (migration 002 เพิ่มประเภทไฟล์ ไม่แตะข้อมูลเดิม) — คลังชุดใช้วางเอง ยังไม่มีเปลี่ยนชุดด้วย AI |
| คลังพร้อมท์ AI | ✅ | พร้อมท์ภาษาไทยสำเร็จรูป 21 แบบ เลือกเติมในแถบ AI (ออกแบบใหม่/ปรับเลเยอร์/พื้นหลัง) + บันทึกพร้อมท์ของร้านในเครื่อง — การสร้างด้วย AI ยังต้องตั้งค่า API Key ที่เซิร์ฟเวอร์ |
| ออกแบบป้ายด้วย AI (ตัวช่วย 3 ขั้น) | ✅ (API Key หรือ ChatGPT) | พิมพ์บอกแบบป้าย → เลือกขนาด (ไวนิล/ป้ายยาว/โรลอัพ/A3/สติกเกอร์/กำหนดเอง, DPI ตามขนาด) → เลือกแนว 10 แบบ → สีหลัก/ข้อความบังคับ/โลโก้/1–3 แบบ → ได้งานแก้ไขได้ทุกชิ้น ตัวหนังสือเป็นตัวอักษรจริง — โหมด API: ต้องเข้าสู่ระบบ + API Key ที่เซิร์ฟเวอร์ มีค่าใช้จ่าย · **โหมด ChatGPT ช่วยออกแบบ**: คัดลอกคำสั่ง → วางใน ChatGPT → วางคำตอบ JSON กลับ ระบบตรวจ schema แปลงเป็นเลเยอร์ในเครื่อง คืนค่าข้อความลูกค้า (ไม่ต้องมี Key/เข้าสู่ระบบ) · ไม่มีไฟล์ .ai/.eps |
| จัดภาพบุคคล (รับปริญญา / เปลี่ยนชุด / หน้าศพ) | ⚠️ บางส่วน | ตัดคนออกจากฉากด้วย AI ในเครื่อง (ใบหน้าเดิม 100% ไม่มีค่าใช้จ่าย) → ฉาก กรอบ ชุดจากคลังของร้าน (PNG วางทับ ลากปรับเอง) ข้อความจริง ขนาด 4×6–20×24 นิ้ว (หน้าศพเริ่มที่ 12×18) 300 DPI → งานแก้ไขได้ทุกชิ้น — ยังไม่มีสวมชุดอัตโนมัติด้วย AI |
| เริ่มจากภาพ (ทำอะไรกับภาพนี้) | ✅ | ลากภาพมาวางครั้งเดียว เลือกงาน 10 แบบ เปิดเครื่องมือจริงพร้อมภาพ · ตัดฉากหลังได้ PNG ในหน้าเดียว · หน้าขยายภาพมี "สั่งแก้ภาพต่อ" เปิดเครื่องมือแก้ข้อความ/โลโก้/สี/ไดคัทต่อให้ทันที |
| AI ตัดคนออกจากฉาก (MODNet ในเครื่อง) | ✅ ภาพบุคคล | รันบนเครื่อง/เซิร์ฟเวอร์ ไม่ส่งรูปออกภายนอก ไม่มีค่าใช้จ่าย พิกเซลใบหน้าเดิม 100% — ไม่เหมาะกับภาพสินค้า; macOS เฉพาะ Apple Silicon |
| โหมดรักษาภาพบุคคลต้นฉบับ | ✅ | ภาพที่ตั้งค่านี้: ห้าม AI แก้เนื้อภาพ, outpaint จะวางพิกเซลต้นฉบับทับคืน 100% |
| AI ออกแบบเลย์เอาต์ (**GPT หรือ Claude** เลือกได้ด้วย `LAYOUT_PROVIDER`) — prompt ไทย, รูป/โลโก้/ภาพอ้างอิง, หน่วย, แนว, โทนสี, หลายแบบ → JSON ตรวจ schema → เลเยอร์จริง | ✅ GPT ทดสอบกับ API จริงแล้ว | ป้ายไวนิล 240×120 ซม. 3 แบบ ~50 วินาที ~$0.15 ข้อความลูกค้าครบทุกตัวอักษร · Claude ยังไม่ได้ทดสอบกับ API จริง · ภาพตัวอย่างเล็กในแถบ AI บางครั้งข้อความล้นกรอบ (ในเอดิเตอร์ถูกต้อง) |
| AI สร้างพื้นหลังไร้ข้อความ, แก้บางส่วน (inpaint), ขยายฉาก (outpaint), แก้เลเยอร์ที่เลือก | 🟡 เหมือนข้างบน | ผู้ให้บริการภาพสลับได้: `openai` / `gemini` |
| จำกัดค่าใช้จ่าย AI (รายวัน / รายเดือน / ต่อคน) + บันทึกการใช้งาน | ✅ | ทดสอบแล้ว |
| ตัวติดตั้ง Windows (.exe) / macOS (.dmg) | 🟡 สร้างผ่าน GitHub Actions | Linux AppImage สร้างและทดสอบในเครื่องพัฒนาแล้ว; Windows/macOS **ยังไม่ได้ลงนาม (code signing)** — Windows SmartScreen / macOS Gatekeeper จะเตือน |

---

## ติดตั้งและรัน (สำหรับนักพัฒนา)

ต้องมี **Node.js 22+** และ **PostgreSQL 14+**

```bash
cd natta-studio
npm install
```

### 1) ตั้งค่า Backend
```bash
cp apps/server/.env.example apps/server/.env
# แก้ DATABASE_URL, JWT_SECRET, ADMIN_USERNAME/ADMIN_PASSWORD และใส่ API Key (ถ้ามี)
```
สร้างฐานข้อมูล (ตัวอย่าง):
```bash
sudo -u postgres psql -c "CREATE USER natta WITH PASSWORD 'natta';" -c "CREATE DATABASE natta OWNER natta;"
```
ตารางจะถูกสร้างอัตโนมัติใน schema `natta_studio` ตอนเริ่มเซิร์ฟเวอร์ และสร้างบัญชีผู้ดูแลจาก `ADMIN_USERNAME`/`ADMIN_PASSWORD`

### 2) รัน
```bash
npm run dev:server     # Backend → http://localhost:8787
npm run dev:web        # หน้าเว็บ → http://localhost:5173
npm run dev:desktop    # แอป Electron (เปิด dev:web ไว้ก่อน)
```
ไม่ต่อเซิร์ฟเวอร์ก็ใช้ได้: ออกแบบ, บันทึก `.natta`, ส่งออกไฟล์ (แอปเดสก์ท็อปประมวลผลงานพิมพ์ในเครื่องเอง) — ส่วนที่ต้องเข้าสู่ระบบคือ AI, คลังกลาง, บันทึกงานบนเซิร์ฟเวอร์

### 3) ทดสอบ
```bash
npm run typecheck
TEST_DATABASE_URL=postgresql://natta:natta@localhost:5432/natta_test npm test
```
ชุดทดสอบ: shared (15), engine (14), desktop (11), server (22 — ใช้ PostgreSQL จริง; AI ภายนอกใช้ test double เฉพาะในไฟล์ทดสอบ)

### 4) สร้างตัวติดตั้ง
```bash
npm run dist:win      # บน Windows → apps/desktop/release/*.exe
npm run dist:mac      # บน macOS  → *.dmg / *.zip (ตามสถาปัตยกรรมของเครื่องที่ build)
npm run dist:linux    # บน Linux  → *.AppImage
```
ต้อง build บนระบบปฏิบัติการนั้น ๆ (sharp มีไฟล์ native ต่อระบบ) — หรือใช้ GitHub Actions `.github/workflows/natta-studio.yml` ซึ่ง build ทั้ง 3 ระบบและแนบไฟล์ไว้ใน Artifacts

---

## Deploy บน Render

> เช็กลิสต์ขึ้นระบบจริงแบบทีละขั้น (Render + ติดตั้งแอป Win/Mac + ออกเวอร์ชันใหม่): [`docs/GO_LIVE.md`](docs/GO_LIVE.md)

ไฟล์ `render.yaml` ที่ root ของ repo สร้างบริการใหม่ 3 ตัว (ไม่แตะของเดิม):
- `natta-studio-api` — Backend (Node)
- `natta-studio-web` — หน้าเว็บ (Static) ชี้ไปที่ API อัตโนมัติผ่าน `VITE_DEFAULT_SERVER_URL`
- `natta-studio-db` — PostgreSQL

ขั้นตอน: Render Dashboard → **New → Blueprint** → เลือก repo นี้ → กรอกค่าที่ระบบถาม:
- `ADMIN_PASSWORD` — รหัสผ่านผู้ดูแลคนแรก
- `CORS_ORIGINS` — URL ของ `natta-studio-web` (เช่น `https://natta-studio-web.onrender.com`)
- `OPENAI_API_KEY` — Key เดียวใช้ได้ทั้ง AI จัดเลย์เอาต์ (GPT) และสร้างภาพ (ต้องเป็น API Key จาก platform.openai.com ที่เติมเครดิตแล้ว — แพ็กเกจ ChatGPT Plus/Pro ใช้แทนไม่ได้)
- `ANTHROPIC_API_KEY` — ไม่บังคับ ถ้าต้องการใช้ Claude จัดเลย์เอาต์แทน (ตั้ง `LAYOUT_PROVIDER=claude`)

ตรวจ: `https://<api>.onrender.com/api/health` ต้องตอบ `{"ok":true}`
แอปเดสก์ท็อป: เมนูเข้าสู่ระบบ → ใส่ URL เซิร์ฟเวอร์ของ `natta-studio-api`

### ตัวแปรสภาพแวดล้อมของ Backend
| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `DATABASE_URL` | `postgresql://natta:natta@localhost:5432/natta` | PostgreSQL |
| `DB_SCHEMA` | `natta_studio` | schema แยกจากระบบอื่น |
| `JWT_SECRET` | (ต้องตั้งใน production ≥ 32 ตัว) | ลงนาม token |
| `CORS_ORIGINS` | ว่าง | โดเมนหน้าเว็บที่อนุญาต (คั่นด้วย `,`) |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | ว่าง | บัญชีผู้ดูแลแรก |
| `LAYOUT_PROVIDER` | ตาม Key ที่มี | AI จัดเลย์เอาต์: `openai` / `claude` / `none` |
| `OPENAI_LAYOUT_MODEL` | `gpt-6.2-sol` | โมเดล GPT สำหรับจัดเลย์เอาต์ |
| `OPENAI_INPUT_USD_PER_MTOK` / `OPENAI_OUTPUT_USD_PER_MTOK` | 5 / 30 | ราคาประมาณการ GPT (ตั้งสูงเผื่อไว้ — ปรับให้ตรงราคาจริง) |
| `ANTHROPIC_API_KEY` / `CLAUDE_MODEL` | — / `claude-opus-5-5` | AI จัดเลย์เอาต์ด้วย Claude (ทางเลือก) |
| `IMAGE_PROVIDER` | ตาม Key ที่มี | `openai` / `gemini` / `none` |
| `OPENAI_API_KEY` / `OPENAI_IMAGE_MODEL` | — / `gpt-image-2` | สร้าง/แก้ภาพ |
| `GEMINI_API_KEY` / `GEMINI_IMAGE_MODEL` | — / `gemini-2.5-flash-image` | สร้าง/แก้ภาพ (ทางเลือก) |
| `AI_DAILY_LIMIT_USD` / `AI_MONTHLY_LIMIT_USD` / `AI_PER_USER_DAILY_LIMIT_USD` | 20 / 300 / 5 | เพดานค่าใช้จ่าย AI |
| `IMAGE_COST_USD`, `CLAUDE_INPUT_USD_PER_MTOK`, `CLAUDE_OUTPUT_USD_PER_MTOK` | 0.25 / 4 / 20 | ราคาที่ใช้ประมาณการงบ — ปรับให้ตรงราคาจริง |
| `MAX_UPLOAD_MB` | 60 | ขนาดไฟล์อัปโหลดสูงสุด |
| `DISABLED_MODULES` | ว่าง | Feature Flags: id โมดูลที่ซ่อนจากเมนู คั่นด้วย `,` (ดู `packages/shared/src/modules.ts`) |
| `NATTA_MODEL_DIR` | `./models` | โฟลเดอร์เก็บไฟล์โมเดล AI ตัดคน (ดาวน์โหลดอัตโนมัติ ~26 MB ตรวจ SHA-256) |
| `NATTA_AI_UPSCALE_MAX_MP` | 4 | ขนาดภาพต้นฉบับสูงสุด (ล้านพิกเซล) ที่ขยายด้วย AI ได้ — ใช้หน่วยความจำ ~50 MB ต่อ 1 ล้านพิกเซล |
| `NATTA_AI_UPSCALE_MAX_OUTPUT_MP` | 100 | ขนาดภาพหลังขยายสูงสุด (ล้านพิกเซล) — หน้าจอเตือนตามค่าเริ่มต้นนี้ |
| `NATTA_SKIP_MODEL_FETCH` | ว่าง | `1` = ไม่ดาวน์โหลดโมเดลตอน build (จะดาวน์โหลดตอนเริ่มเซิร์ฟเวอร์/ใช้ครั้งแรกแทน) |
| `ADMIN_RESET_PASSWORD` | ว่าง | ใส่ `true` ชั่วคราวเมื่อลืมรหัส admin: ตอนเริ่มเซิร์ฟเวอร์จะตั้งรหัสของ `ADMIN_USERNAME` เป็น `ADMIN_PASSWORD` — เข้าได้แล้วให้ลบออก |

---

## ความปลอดภัยและข้อมูลลูกค้า
- API Key อยู่ที่ Backend เท่านั้น — หน้าโปรแกรมใช้แค่ token ของผู้ใช้
- รูปลูกค้า**ไม่ถูกส่งให้ AI** เว้นแต่ผู้ใช้ติ๊ก "ส่งรูปให้ AI" — ชื่อลูกค้า/เลขที่งานไม่ถูกส่งเลย
- ตรวจชนิดไฟล์จากเนื้อไฟล์จริง, ปฏิเสธ SVG ที่มีสคริปต์, จำกัดขนาดอัปโหลด, rate limit การเข้าสู่ระบบ
- แอปเดสก์ท็อป: sandbox + contextIsolation; อ่าน/เขียนได้เฉพาะไฟล์/โฟลเดอร์ที่ผู้ใช้เลือกเอง

## โครงสร้าง
```
natta-studio/
├─ packages/shared   โมเดลเอกสาร, schema JSON ของ AI, คำนวณงานพิมพ์, เทมเพลต, ตัวช่วยภาษาไทย
├─ packages/engine   sharp/libvips: ประกอบชิ้นภาพ, PNG/JPG/TIFF, CMYK+ICC, PDF, ปรับภาพ, ตรวจไฟล์
├─ apps/server       Express + PostgreSQL: ผู้ใช้, คลังไฟล์, งาน+revision, เทมเพลต, AI, ส่งออกฝั่งเซิร์ฟเวอร์
└─ apps/desktop      React + Fabric.js (เว็บ) + Electron (เดสก์ท็อป)
```
รายละเอียดสำหรับนักพัฒนา: [CLAUDE.md](./CLAUDE.md)

---

## English summary
NATTA AI DESIGN STUDIO is a Thai-language print design app (Electron desktop + web) with a Node/Express + PostgreSQL backend deployable to Render.
- **Canvas and typography.** Fabric.js canvas in real millimetres; real Thai text layers with multi-stroke outlines, gradients, curves and custom fonts.
- **Export.** Tiled rendering for very large prints. PNG/JPG/TIFF with embedded DPI. Real CMYK conversion via libvips/LittleCMS: a generic profile by default, or a supplied ICC. Raster PDF with trim and bleed boxes. SVG with vector text and shapes.
- **AI.** GPT or Claude (selectable via `LAYOUT_PROVIDER`) generates layouts as schema-validated JSON that become real layers. A swappable image provider (OpenAI/Gemini) makes text-free backgrounds and inpaint/outpaint, with a "preserve original person" mode.
- **Spending limits.** Daily, monthly and per-user AI caps.
- **Honest status.** The AI features are implemented and covered by tests with test doubles, but have **not yet been exercised against the live APIs**. Upscaling: Lanczos, or local AI (Real-ESRGAN General x4v3 via onnxruntime, adjustable strength, capped at 60% for photos marked preserveOriginal). Background removal: local MODNet person matting, or flat-backdrop removal. Windows/macOS installers are built by CI and are unsigned.
