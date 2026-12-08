-- ตั้งค่าโปรแกรมที่ผู้ดูแลแก้ได้ในแอป (เช่น API Key ของ AI) — ตารางใหม่ ไม่แตะข้อมูลเดิม
-- secret: เข้ารหัส AES-256-GCM ที่ Backend (iv 12 ไบต์ | tag 16 ไบต์ | ciphertext) ไม่เคยส่งค่าเต็มกลับไปที่หน้าจอ
CREATE TABLE IF NOT EXISTS app_settings (
  name        TEXT PRIMARY KEY,
  value       TEXT NOT NULL DEFAULT '',
  secret      BYTEA,
  hint        TEXT NOT NULL DEFAULT '',
  updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
