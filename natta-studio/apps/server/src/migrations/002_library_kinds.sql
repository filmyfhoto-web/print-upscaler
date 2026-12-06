-- คลังกรอบรูป / ฉากหลัง / ชุด ของร้าน: เพิ่มประเภทไฟล์ในคลัง (ไม่แตะข้อมูลเดิม)
ALTER TABLE assets DROP CONSTRAINT IF EXISTS assets_kind_check;
ALTER TABLE assets ADD CONSTRAINT assets_kind_check
  CHECK (kind IN ('logo', 'image', 'font', 'reference', 'generated', 'icc', 'frame', 'background', 'outfit'));
