# คู่มือขึ้นระบบจริง — NATTA AI DESIGN STUDIO

เช็กลิสต์สำหรับเจ้าของร้าน/ผู้ดูแล ทำตามทีละข้อ (ติ๊ก ☐ → ☑ เมื่อเสร็จ)
ระบบเดิม (print-upscaler บน Vercel) ไม่ถูกแตะ — NATTA AI DESIGN STUDIO ใช้บริการแยก 3 ตัวบน Render

---

## ส่วนที่ 1 — เซิร์ฟเวอร์บน Render

### 1.1 สร้างบริการ (ทำครั้งเดียว — ถ้าสร้างไว้แล้วข้ามไป 1.2)
☐ Render Dashboard → **New → Blueprint** → เลือก repo `filmyfhoto-web/print-upscaler`
☐ **Branch: `main`** (หลังรวมงานเข้า main แล้ว) → Render อ่าน `render.yaml` และสร้าง:
- `natta-studio-api` (Backend) · `natta-studio-web` (หน้าเว็บ) · `natta-studio-db` (PostgreSQL)

### 1.2 ตรวจว่า Render ใช้ branch ที่ถูกต้อง
☐ เปิดบริการ `natta-studio-api` → **Settings → Build & Deploy → Branch**
- ถ้าเป็น `claude/wizardly-hopper-le4d0c` (branch ที่ใช้ระหว่างพัฒนา) → เปลี่ยนเป็น **`main`** แล้วกด **Save**
☐ ทำแบบเดียวกันกับ `natta-studio-web`
☐ **Auto-Deploy: On Commit** (Deploy ใหม่อัตโนมัติเมื่อมีงานรวมเข้า main)

### 1.3 ค่าที่ต้องกรอก (`natta-studio-api` → **Environment**)
| ค่า | ต้องใส่ | หมายเหตุ |
|---|---|---|
| `ADMIN_PASSWORD` | ✅ | รหัสผ่านผู้ดูแล `admin` — ยาวอย่างน้อย 10 ตัว ผสมตัวเลข |
| `CORS_ORIGINS` | ✅ | ลิงก์หน้าเว็บ เช่น `https://natta-studio-web.onrender.com` (ดูลิงก์จริงที่หน้า `natta-studio-web`) |
| `JWT_SECRET` | อัตโนมัติ | Render สุ่มให้ ห้ามเผยแพร่ |
| `SETTINGS_SECRET` | ไม่บังคับ | กุญแจเข้ารหัส API Key ที่ผู้ดูแลใส่ในโปรแกรม (ไม่ตั้ง = ใช้ JWT_SECRET) — ห้ามเปลี่ยนภายหลัง ไม่งั้นต้องใส่ Key ใหม่ |
| `OPENAI_API_KEY` | ไม่บังคับ (ใส่ในโปรแกรมแทนได้: ตั้งค่า AI) | ต้องการ AI จัดเลย์เอาต์/สร้างภาพแบบอัตโนมัติ — ต้องเป็น Key จาก platform.openai.com ที่เติมเครดิตแล้ว (ChatGPT Plus ใช้แทนไม่ได้) |
| `ANTHROPIC_API_KEY` | ไม่บังคับ | ใช้ Claude จัดเลย์เอาต์แทน (ตั้ง `LAYOUT_PROVIDER=claude`) |
| `AI_DAILY_LIMIT_USD` / `AI_MONTHLY_LIMIT_USD` / `AI_PER_USER_DAILY_LIMIT_USD` | มีค่าเริ่มต้น | งบ AI ต่อวัน/เดือน/คน (20 / 300 / 5 USD) — ปรับตามงบร้าน เกินงบระบบหยุดเรียก AI เอง |
| `DISABLED_MODULES` | ไม่บังคับ | ปิดเมนูที่ยังไม่อยากให้พนักงานใช้ เช่น `photo-ai,outfit` |

ไม่มี API Key ก็ใช้งานได้: ทุกเครื่องมือที่ทำงานในเครื่อง (ขยายภาพ ตัดฉาก แปลงเวกเตอร์ ตรายาง ป้ายเมนู ฯลฯ) และ **ออกแบบป้ายด้วย AI แบบ ChatGPT ช่วยออกแบบ** (คัดลอกคำสั่งไปวางใน ChatGPT)

> ⚠ ห้ามส่ง API Key ทางแชท/อีเมล/LINE — กรอกในหน้า Environment ของ Render เท่านั้น

### 1.4 ความปลอดภัยหลังเข้าสู่ระบบได้แล้ว
☐ ถ้าเคยเพิ่ม `ADMIN_RESET_PASSWORD` ไว้ → **ลบออก** (ไม่งั้นรหัสผ่าน admin จะถูกตั้งใหม่ทุกครั้งที่เซิร์ฟเวอร์เริ่ม)
☐ เข้าสู่ระบบเป็น admin → **ผู้ใช้** → สร้างบัญชีพนักงานแยกคน (อย่าใช้บัญชี admin ร่วมกัน)

### 1.5 ตรวจว่าใช้ได้
☐ เปิด `https://<ลิงก์ natta-studio-api>/api/health` → ต้องขึ้น `{"ok":true, ... "apiLevel":6}` (ถ้าไม่มี `apiLevel` หรือเลขน้อยกว่า = เซิร์ฟเวอร์ยังเป็นรุ่นเก่า ต้อง Deploy ใหม่)
☐ เปิดลิงก์ `natta-studio-web` → **เข้าสู่ระบบ** ด้วย admin ได้
☐ ลองสร้างงานใหม่ → บันทึกขึ้นเซิร์ฟเวอร์ → ได้เลขที่งาน → เปิด **งานทั้งหมด** เห็นงานนั้น
☐ (ถ้าใส่ API Key) **ตั้งค่า AI** แสดงว่าพร้อม และลอง **ออกแบบป้ายด้วย AI** 1 ครั้ง

### 1.6 สำรองข้อมูล
- `render.yaml` ตั้งฐานข้อมูลเป็นแผน `basic-256mb` (เสียเงิน) — ตรวจที่หน้า `natta-studio-db` ว่าไม่ใช่แผน Free (แผน Free หมดอายุและไม่มี Backup) และดูเมนู **Recovery/Backups** ว่าเปิดอยู่
- งานสำคัญ: กด **บันทึก** เป็นไฟล์ `.natta` ในเครื่องด้วยอีกชั้น

---

## ส่วนที่ 2 — แอปเดสก์ท็อป Windows / macOS

### 2.1 ดาวน์โหลด
GitHub → repo → **Releases** → `NATTA AI DESIGN STUDIO 4.0.0` → เลือกไฟล์
- **Windows**: `NATTA-AI-Design-Studio-Setup-4.0.0.exe`
- **macOS Apple Silicon (M1–M4)**: `NATTA-AI-Design-Studio-4.0.0-arm64.dmg`
- **macOS Intel**: `NATTA-AI-Design-Studio-4.0.0-x64.dmg` (ถ้ามีในรุ่นนั้น)

### 2.2 ติดตั้ง (ไฟล์ยังไม่ได้ลงนามดิจิทัล จึงมีคำเตือนครั้งแรก — ปกติ)
- **Windows**: ถ้าขึ้น "Windows protected your PC" → กด **More info → Run anyway**
- **macOS**: ลากแอปไปที่ Applications → เปิดครั้งแรกด้วย **คลิกขวา → Open → Open**
  - ถ้าขึ้นว่า "เสียหาย (is damaged)" → เปิด Terminal แล้วพิมพ์ `xattr -cr /Applications/natta-design-studio.app` (หรือพิมพ์ `xattr -cr ` เว้นวรรค แล้วลากไอคอนแอปจาก Applications มาวางในหน้าต่าง Terminal แล้วกด Enter) แล้วเปิดใหม่

### 2.3 เชื่อมกับเซิร์ฟเวอร์ร้าน
☐ เปิดแอป → **เข้าสู่ระบบ** → ช่อง **ที่อยู่เซิร์ฟเวอร์** ใส่ลิงก์ `natta-studio-api` (เช่น `https://natta-studio-api.onrender.com`) → ใส่ชื่อผู้ใช้/รหัสผ่าน
- ทำครั้งเดียวต่อเครื่อง แอปจำไว้
- ถ้าไม่อยากให้พนักงานกรอกเอง: GitHub → **Settings → Secrets and variables → Actions → Variables** → เพิ่ม `NATTA_SERVER_URL` = ลิงก์ API แล้วออกเวอร์ชันใหม่ (ส่วนที่ 3) แอปจะตั้งค่าให้เอง
- ไม่เข้าสู่ระบบก็ใช้เครื่องมือในเครื่องได้ (บันทึกเป็นไฟล์ `.natta`)

---

## ส่วนที่ 3 — ออกเวอร์ชันใหม่ (ทำเมื่อมีการแก้ไขโปรแกรม)
1. รวมงานเข้า `main` → Render Deploy เว็บ/เซิร์ฟเวอร์ใหม่เอง
   - **ตรวจว่า natta-studio-api Deploy แล้วจริง** (ถ้าปิด Auto-Deploy ไว้ ต้องกด **Manual Deploy → Deploy latest commit** เอง) — ถ้าเว็บใหม่แต่ API เก่า แอปจะขึ้นแถบเตือน "เซิร์ฟเวอร์ API ยังเป็นรุ่นเก่า" และฟังก์ชันใหม่จะใช้ไม่ได้
2. GitHub → **Actions → NATTA AI DESIGN STUDIO → Run workflow** → branch `main` → ช่อง **release_tag** ใส่ `natta-studio-v4.0.1` (เลขใหม่ทุกครั้ง) → **Run**
3. รอประมาณ 20–30 นาที → ไฟล์ติดตั้งใหม่อยู่ที่ **Releases**

> ก่อนออกเวอร์ชันใหม่ แก้เลข `version` ใน `natta-studio/apps/desktop/package.json` ให้ตรงกัน

---

## สิ่งที่ยังไม่มี (ระบุตามจริง)
- ไฟล์ติดตั้งยังไม่ได้ลงนาม (ต้องซื้อใบรับรอง Windows / Apple Developer ID)
- ยังไม่มีอัปเดตอัตโนมัติในแอป — ต้องดาวน์โหลดเวอร์ชันใหม่จาก Releases เอง
- CAD → 3D, แก้จุดเวกเตอร์ / ไฟล์ .ai ยังไม่มี · เปลี่ยนชุด/ลงสี/ตัดสิ่งของด้วย AI ต้องมี Key ของ Image Provider (ยังไม่เคยทดสอบกับ Key จริง)
- การเชื่อมต่อ natta.print รอข้อมูล URL/API จากร้าน
