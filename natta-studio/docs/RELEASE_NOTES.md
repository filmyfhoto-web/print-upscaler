## NATTA AI DESIGN STUDIO — ไฟล์ติดตั้ง

| ระบบ | ไฟล์ |
|---|---|
| Windows 10/11 (64-bit) | `NATTA-AI-Design-Studio-Setup-<เวอร์ชัน>.exe` |
| macOS Apple Silicon (M1–M4) | `NATTA-AI-Design-Studio-<เวอร์ชัน>-arm64.dmg` |
| macOS Intel | `NATTA-AI-Design-Studio-<เวอร์ชัน>-x64.dmg` (ถ้ามี) |
| Linux | `NATTA-AI-Design-Studio-<เวอร์ชัน>-x86_64.AppImage` |

ไฟล์ `.zip` ของ macOS เป็นตัวเดียวกับ `.dmg` (สำรองไว้)

**ติดตั้งครั้งแรก** (ไฟล์ยังไม่ได้ลงนามดิจิทัล จึงมีคำเตือน — ปกติ)
- Windows: "Windows protected your PC" → **More info → Run anyway**
- macOS: คลิกขวาที่แอป → **Open → Open** · ถ้าขึ้นว่า "is damaged" ให้รันใน Terminal: `xattr -cr /Applications/natta-design-studio.app` (หรือพิมพ์ `xattr -cr ` เว้นวรรค แล้วลากไอคอนแอปจาก Applications มาวางในหน้าต่าง Terminal แล้วกด Enter)

**เชื่อมกับเซิร์ฟเวอร์ร้าน**: เปิดแอป → เข้าสู่ระบบ → ใส่ลิงก์ `natta-studio-api` บน Render (ครั้งเดียวต่อเครื่อง)

คู่มือใช้งาน: `natta-studio/docs/USER_GUIDE.md` · คู่มือขึ้นระบบ: `natta-studio/docs/GO_LIVE.md` · รายการเปลี่ยนแปลง: `natta-studio/CHANGELOG.md`
