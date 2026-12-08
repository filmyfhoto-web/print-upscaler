/**
 * ทะเบียนโมดูลของ NATTA AI DESIGN STUDIO V4 (เมนูหลัก + Feature Flags)
 *
 * status บอกสถานะ "ตามจริง" เท่านั้น:
 *  - ready    ใช้งานได้จริงแล้ว
 *  - partial  ใช้งานได้บางส่วน (note บอกว่าขาดอะไร)
 *  - planned  ยังไม่ได้พัฒนา — ปุ่มในเมนูจะถูกปิดและแสดงว่า "กำลังพัฒนา"
 * ห้ามเปลี่ยนเป็น ready จนกว่าฟังก์ชันจะทำงานจริงและมีเทสต์
 */

export type ModuleGroup = 'design' | 'photo' | 'print' | 'assets' | 'management';
export type ModuleStatus = 'ready' | 'partial' | 'planned';

/** คำสั่งที่หน้าโปรแกรมรู้จัก (ผูกกับฟังก์ชันที่มีอยู่จริงในแอป) */
export type ModuleAction =
  | { kind: 'newDocument' }
  | { kind: 'templates'; category?: string }
  | { kind: 'photoEdit'; panel?: 'properties' | 'ai' }
  | { kind: 'openDialog'; dialog: 'projects' | 'settings' | 'users' | 'idPhoto' | 'upscale' | 'vectorize' | 'imposition' | 'batch' | 'stamp' | 'restore' | 'library' | 'imageHub' | 'aiSign' | 'portrait' | 'menu' | 'prompts' | 'aiSettings'; props?: Record<string, string> }
  | { kind: 'library' }
  | { kind: 'aiPanel' }
  | { kind: 'photoLab' }
  | { kind: 'none' };

export interface StudioModule {
  id: string;
  group: ModuleGroup;
  label: string;
  icon: string;
  status: ModuleStatus;
  /** phase ที่วางแผนไว้ (1–6) สำหรับส่วนที่ยังไม่ครบ */
  phase?: number;
  /** อธิบายสั้น ๆ ว่าทำอะไรได้/ขาดอะไร */
  note: string;
  action: ModuleAction;
  /** ต้องเข้าสู่ระบบเซิร์ฟเวอร์ก่อน */
  needsServer?: boolean;
}

export const MODULE_GROUPS: Array<{ id: ModuleGroup; label: string }> = [
  { id: 'design', label: 'DESIGN STUDIO' },
  { id: 'photo', label: 'PHOTO STUDIO' },
  { id: 'print', label: 'PRINT STUDIO' },
  { id: 'assets', label: 'ASSET LIBRARY' },
  { id: 'management', label: 'MANAGEMENT' },
];

const none = { kind: 'none' } as const;

export const STUDIO_MODULES: StudioModule[] = [
  // ----- DESIGN STUDIO -----
  { id: 'ai-sign', group: 'design', label: 'ออกแบบป้ายด้วย AI', icon: '✨', status: 'ready', note: 'หน้าหลัก = ออกแบบจากภาพอ้างอิงผ่าน ChatGPT (ไม่ต้องมี API Key ไม่ใช้เครดิตของระบบ): แนบรูปตัวอย่าง/งานเดิม/โลโก้/รูปที่ต้องใส่ (อ่านขนาด สัดส่วน สีเด่นในเครื่อง) → ตั้งค่าบรีฟ 9 ประเภทงาน ขนาด/หน่วย DPI ตรวจความพร้อมไฟล์พิมพ์ → บรีฟ / Prompt / วิเคราะห์จากรูป คัดลอก-ดาวน์โหลด-เปิด ChatGPT → นำภาพกลับมาเป็นงานขนาดจริง ใส่ข้อความจริงเป็นตัวอักษรแก้ได้ · ภาพจาก ChatGPT ละเอียดต่ำ งานใหญ่ต้องขยายภาพก่อนพิมพ์ · โหมดเดิม (AI จัดเลย์เอาต์ผ่านเซิร์ฟเวอร์ ใช้เครดิต) ยังอยู่ในแท็บที่สอง · ยังไม่มีไฟล์ .ai', action: { kind: 'openDialog', dialog: 'aiSign' } },
  { id: 'sign', group: 'design', label: 'ออกแบบป้าย', icon: '▭', status: 'ready', note: 'ป้ายไวนิล/โปสเตอร์ ขนาดมาตรฐานหรือกำหนดเอง พร้อม AI จัดเลย์เอาต์', action: { kind: 'newDocument' } },
  { id: 'sticker', group: 'design', label: 'สติกเกอร์', icon: '◎', status: 'partial', note: 'ออกแบบจากเทมเพลตสติ๊กเกอร์ · เส้นไดคัท: เลือกภาพ → "สร้างเส้นไดคัท" ตามรูปทรงภาพ (ขยายจากขอบโปร่งใส) / สี่เหลี่ยมมุมมน / วงรี พร้อมขอบขาว เป็นเลเยอร์เส้นจริง ดาวน์โหลดเส้นตัด SVG ได้ · ส่งออก PDF: เส้นไดคัทเป็นเส้นเวกเตอร์สี spot "CutContour" (Separation, overprint) สำหรับเครื่องพิมพ์-ตัด · จัดเรียงหลายดวงต่อแผ่นด้วย "จัดหน้าพิมพ์" เส้นตัดตามไปทุกดวง — ภาพสติกเกอร์ยังเป็นภาพตาม DPI (เส้นตัดเท่านั้นที่เป็นเวกเตอร์), ยังไม่ได้ทดสอบกับเครื่องตัดทุกรุ่น (ตรวจชื่อ spot ที่เครื่องรองรับ)', action: { kind: 'templates', category: 'sticker' } },
  { id: 'stamp', group: 'design', label: 'ตรายาง', icon: '⬭', status: 'ready', note: 'ตรายางกลม/วงรี/สี่เหลี่ยม 9 ขนาดหรือกำหนดเอง เส้นเดียว/เส้นคู่ ข้อความโค้งบน-ล่าง (วางทีละตัวตามความยาวโค้งจริง สระ/วรรณยุกต์ไม่แยก) ข้อความกลางหลายบรรทัด ดาวคั่น ย่อขนาดอัตโนมัติ สีหมึก → เป็นเลเยอร์แก้ไขได้ + ไฟล์ทำบล็อกกลับด้านขาว-ดำ ส่งออก SVG เวกเตอร์หรือภาพ 1200 DPI — ข้อความโค้งเป็นตัวอักษรแยกทีละตัว (แก้คำต้องสร้างใหม่จากหน้าต่างนี้), ยังไม่มีโลโก้กลางวงอัตโนมัติ (วางภาพเองได้)', action: { kind: 'openDialog', dialog: 'stamp' } },
  { id: 'menu', group: 'design', label: 'ป้ายเมนู / ราคา', icon: '☰', status: 'ready', note: 'พิมพ์รายการบรรทัดละเมนู (ชื่อ + ราคา, # = หมวด) → จัด 1–3 คอลัมน์ ราคาชิดขวา ตัวอักษรเท่ากันทุกแถว ย่อให้พอดีอัตโนมัติ 5 โทนสี เส้นประคั่น · สร้างงานใหม่ (A4–ไวนิล) หรือใส่ในงานที่เปิดอยู่ — ทุกชื่อ/ราคาเป็นข้อความจริงแก้ได้ เก็บตามที่พิมพ์ทุกตัวอักษร', action: { kind: 'openDialog', dialog: 'menu' } },
  { id: 'canvas', group: 'design', label: 'Canvas Editor', icon: '✎', status: 'ready', note: 'เอดิเตอร์เต็มรูปแบบ: ข้อความไทย รูปทรง เลเยอร์ จัดแนว', action: { kind: 'newDocument' } },
  { id: 'vectorize', group: 'design', label: 'แปลงเวกเตอร์', icon: '⟁', status: 'partial', note: 'โลโก้/กราฟิกสีเรียบ → SVG เวกเตอร์จริง ลากเส้นในเครื่อง (ไม่มีค่าใช้จ่าย) เลือกจำนวนสี/ความละเอียด ลบพื้นหลัง ทำความสะอาดภาพแตกด้วย AI ในเครื่อง ดาวน์โหลด SVG หรือวางลงงาน — ภาพถ่าย/ไล่เฉดสีได้ผลไม่ดี, ไฟล์ SVG เป็นสี RGB, ส่งออก PDF จากงานยังเป็นภาพตาม DPI', action: { kind: 'openDialog', dialog: 'vectorize' } },

  // ----- PHOTO STUDIO -----
  { id: 'photo-lab', group: 'photo', label: 'PHOTO LAB แต่งภาพบุคคล', icon: '📸', status: 'partial', note: 'หน้าจอเต็มสำหรับร้านถ่ายรูป: ลาก/วาง/Ctrl+V หลายภาพ (JPG PNG WebP HEIC) งานด่วน 8 แบบ (ติดบัตร สมัครงาน นักเรียน ข้าราชการ รับปริญญา หน้าศพ ซ่อมภาพ แต่งทั่วไป) · ทำในเครื่องจริง: ตัดฉาก/เปลี่ยนฉาก จัดองค์ประกอบจากรูปร่างศีรษะ ซ่อมภาพ (นอยส์ รอย สีซีด แสง คม) กรอบ ดอกไม้ ข้อความจริง ขนาด 1 นิ้ว–A3 300 DPI ส่งออก JPG/PNG/PDF ประมวลผลหลายภาพ บันทึกงานอัตโนมัติ · คลังชุดใช้ภาพชุดจริงของร้านเท่านั้น (PNG โปร่งใสวางทับในเครื่อง / ภาพถ่ายชุดเป็นภาพอ้างอิงให้ ChatGPT) · บรีฟ AI สำหรับ ChatGPT (ไม่ต้องมี API Key) แล้วแนบผลกลับ — ผิว แต่งหน้า ทรงผม อมยิ้ม ท่าทาง สวมชุดจริงของร้าน และลงสีภาพขาวดำ ต้องใช้ AI สร้างภาพ · ทำด้วย AI ในโปรแกรมได้แล้ว (ต้องมี Image Provider ที่เซิร์ฟเวอร์ + ติ๊กยินยอมส่งรูป · มีค่าใช้จ่าย): เปลี่ยนชุดจากคลังในตัว/ชุดของร้าน และลงสีภาพขาวดำ — ใบหน้าและศีรษะใช้พิกเซลเดิมเสมอ · ผิวเนียนในงานด่วนทำในเครื่อง · จัดตำแหน่งเป็นการประมาณจากรูปร่าง ไม่ใช่ระบบตรวจจับใบหน้า', action: { kind: 'photoLab' } },
  { id: 'image-hub', group: 'photo', label: 'เริ่มจากภาพ', icon: '⇪', status: 'ready', note: 'ลากภาพมาวางครั้งเดียว แล้วเลือกว่าจะทำอะไร: ขยายงานป้าย / ขยายภาพถ่าย / รีทัชภาพเก่า / แก้ข้อความในภาพ / แต่งภาพ / ตัดฉากหลัง / แปลงเวกเตอร์ / รูปติดบัตร / สติกเกอร์ไดคัท — เปิดเครื่องมือจริงพร้อมภาพให้ทันที', action: { kind: 'openDialog', dialog: 'imageHub' } },
  { id: 'photo-ai', group: 'photo', label: 'แต่งภาพ AI', icon: '✨', status: 'partial', note: 'ปรับแสง/คม/ลดนอยส์ (ไม่ใช้ AI) และแก้บางส่วน/ขยายฉากด้วย AI · "AI แต่งภาพบุคคล / สินค้า": เปลี่ยนชุด ลงสีภาพขาวดำ ตัดสิ่งของออกจากฉาก (ใบหน้าเดิมเสมอ) — ต้องตั้งค่า Image Provider และติ๊กยินยอมส่งรูป มีค่าใช้จ่าย', action: { kind: 'photoEdit', panel: 'properties' } },
  { id: 'id-photo', group: 'photo', label: 'รูปติดบัตร', icon: '🪪', status: 'partial', phase: 2, note: 'ครอปตามขนาด 1/1.5/2 นิ้ว/พาสปอร์ต ตัดคนด้วย AI (MODNet ในเครื่อง) เปลี่ยนสีฉาก จัดตำแหน่งอัตโนมัติจากรูปร่างศีรษะ จัดหลายรูปต่อแผ่นพร้อมเส้นตัด — ยังไม่มีระบบตรวจจับใบหน้า/ตรวจข้อกำหนดหน่วยงาน', action: { kind: 'openDialog', dialog: 'idPhoto' } },
  { id: 'outfit', group: 'photo', label: 'เปลี่ยนชุด', icon: '👔', status: 'partial', note: 'ตัดคนออกจากฉากด้วย AI ในเครื่อง (ใบหน้าเดิม 100%) แล้ววางชุดจากคลังชุดของร้าน (PNG พื้นโปร่งใส) ทับลำตัว ลากปรับให้พอดีคอ เลือกฉาก/กรอบ/ข้อความ → งานแก้ไขได้ · "สวมชุดด้วย AI": AI วาดชุดให้เข้ากับลำตัว ส่วนศีรษะ/ใบหน้าใช้พิกเซลเดิม (ต้องมี Image Provider + ยินยอมส่งรูป · มีค่าใช้จ่าย) — ถ้าหาศีรษะไม่เจอ (ภาพเต็มตัวไกลมาก/หลายคน) ระบบจะปฏิเสธ ไม่สร้างหน้าใหม่', action: { kind: 'openDialog', dialog: 'portrait', props: { mode: 'outfit' } } },
  { id: 'graduation', group: 'photo', label: 'ภาพรับปริญญา', icon: '🎓', status: 'partial', note: 'ตัดคนออกจากฉาก (AI ในเครื่อง) → ฉากรับปริญญา กรอบกรมท่า-ทอง ข้อความชื่อ/ปริญญา/มหาวิทยาลัย ขนาด 4×6–20×24 นิ้ว 300 DPI · วางชุดครุยจากคลังชุดของร้านได้ · สวมชุดครุยด้วย AI (ใบหน้าเดิม ต้องมี Image Provider · มีค่าใช้จ่าย) — ยังไม่มีชุดครุยเฉพาะของแต่ละมหาวิทยาลัย (ใช้ภาพชุดของร้านเป็นแบบได้)', action: { kind: 'openDialog', dialog: 'portrait', props: { mode: 'graduation' } } },
  { id: 'memorial', group: 'photo', label: 'ภาพหน้าศพ', icon: '🕯', status: 'partial', note: 'ตัดคนออกจากฉาก (AI ในเครื่อง ใบหน้าเดิม 100%) → ฉากไว้อาลัย กรอบริบบิ้นดำ ข้อความชื่อ/ชาตะ-มรณะ ขนาด 12×18 / 15×21 / 20×24 นิ้ว 300 DPI · วางชุดจากคลังได้ · เทมเพลตภาพหน้าศพเดิมยังอยู่ที่คลังแม่แบบ · สวมชุดด้วย AI (ชุดไว้ทุกข์/สูท/ข้าราชการ/ไทย ใบหน้าเดิม ต้องมี Image Provider · มีค่าใช้จ่าย)', action: { kind: 'openDialog', dialog: 'portrait', props: { mode: 'memorial' } } },
  { id: 'restore', group: 'photo', label: 'ซ่อมภาพเก่า', icon: '🩹', status: 'partial', note: 'ลบฝุ่น/คราบจุดและรอยขีดบาง ๆ (แทนเฉพาะจุดจากพิกเซลรอบข้าง ข้ามบริเวณตา/ปาก) ลดเกรน แก้ภาพซีด/อมเหลือง ทำขาวดำ ปรับชัด/ขยายด้วย AI ในเครื่อง (จำกัด 60%) เทียบก่อน/หลัง — ทำในเครื่อง ไม่มีค่าใช้จ่าย; ลงสีภาพขาวดำด้วย AI ได้ที่ PHOTO LAB / แถบ "AI แต่งภาพบุคคล" (ความสว่างทุกจุดคงเดิมจากภาพต้นฉบับ AI ให้เฉพาะสี · ต้องมี Image Provider · มีค่าใช้จ่าย) — ยังซ่อมรอยฉีกขาด/ส่วนที่หายไปขนาดใหญ่ไม่ได้, ไม่มีการสร้างใบหน้าใหม่ให้ภาพเบลอ', action: { kind: 'openDialog', dialog: 'restore' } },
  { id: 'remove-bg', group: 'photo', label: 'ตัดฉากหลัง', icon: '✂', status: 'partial', phase: 4, note: 'ตัดคนออกจากฉากด้วย AI (MODNet ในเครื่อง ไม่มีค่าใช้จ่าย) และตัดพื้นสีเรียบ · ตัดสินค้า/สิ่งของด้วย AI (แถบ "AI แต่งภาพบุคคล / สินค้า" → ตัดสิ่งของ: AI ทำแค่หาขอบ พิกเซลสินค้าเป็นของเดิม · ต้องมี Image Provider · มีค่าใช้จ่าย) — ขอบโปร่ง/ใสอย่างแก้ว ควันอาจไม่ละเอียด', action: { kind: 'photoEdit', panel: 'properties' } },
  { id: 'upscale', group: 'photo', label: 'ขยายภาพ', icon: '⤢', status: 'partial', phase: 4, note: 'ขยาย/ปรับชัดรูปถ่ายและงานป้าย ด้วย AI (Real-ESRGAN ในเครื่อง ไม่มีค่าใช้จ่าย) — รูปถ่ายสูงสุด ×4, ป้าย AI ×4 แล้วขยายต่อถึง ×16 กรอกขนาดป้าย (ล็อกสัดส่วน) 72–300 DPI, ปรับชัดโดยไม่ขยาย, เทียบก่อน/หลัง — ผลเป็นภาพ ไม่ใช่เวกเตอร์ · ขยายหลายภาพพร้อมกัน: ปุ่ม "ขยายหลายภาพพร้อมกัน" (ไปหน้าประมวลผลหลายภาพ) — ไม่มีโมเดลซ่อมใบหน้าแบบสร้างใหม่ (GFPGAN/CodeFormer) โดยตั้งใจ เพราะจะเปลี่ยนหน้าคนจริง มีเพียงปรับผิวเนียนในเครื่อง', action: { kind: 'openDialog', dialog: 'upscale' } },

  // ----- PRINT STUDIO -----
  { id: 'size', group: 'print', label: 'กำหนดขนาดงาน', icon: '📐', status: 'ready', note: 'ขนาดมาตรฐานและกำหนดเอง หน่วย มม./ซม./นิ้ว พร้อม Bleed', action: { kind: 'newDocument' } },
  { id: 'dpi', group: 'print', label: 'ระบบ DPI', icon: '⋮⋮', status: 'ready', note: '72–300 DPI แสดงขนาดพิกเซลจริง ฝัง DPI ในไฟล์ส่งออก', action: { kind: 'newDocument' } },
  { id: 'imposition', group: 'print', label: 'จัดหน้าพิมพ์', icon: '▦', status: 'ready', note: 'จัดงานที่เปิดอยู่หรือไฟล์ภาพหลายชิ้นต่อแผ่น (A4/A3/SRA3/13×19/กำหนดเอง) หมุนอัตโนมัติให้ได้มากสุด ระยะตัดตก ระยะห่าง/ตัดชนกัน เส้นตัด คำนวณจำนวนแผ่น → สร้างเป็นงานใหม่ ส่งออก PDF/CMYK ได้ — ชิ้นงานถูกเรนเดอร์เป็นภาพตาม DPI, ยังไม่รองรับงานหลายหน้า/หน้า-หลัง', action: { kind: 'openDialog', dialog: 'imposition' } },
  { id: 'pdf', group: 'print', label: 'ส่งออก PDF', icon: '⎙', status: 'ready', note: 'PDF แบบภาพตาม DPI + TrimBox/BleedBox, CMYK ผ่าน ICC (ไม่ใช่เวกเตอร์)', action: { kind: 'newDocument' } },
  { id: 'batch', group: 'print', label: 'ประมวลผลหลายภาพ', icon: '⧉', status: 'ready', note: 'สูงสุด 50 ภาพต่อครั้ง: ปรับแสงอัตโนมัติ ลดนอยส์ ขยาย/ปรับชัดด้วย AI ในเครื่อง ปรับผิวหน้าให้เนียน (ในเครื่อง ไม่สร้างหน้าใหม่) ตัดฉากหลัง ย่อขนาด แปลง PNG/JPG ฝัง DPI → บันทึกลงโฟลเดอร์ (เดสก์ท็อป) หรือดาวน์โหลด ZIP (เว็บ) — ทำทีละภาพ (ไม่มีคิวเบื้องหลัง ต้องเปิดหน้าต่างไว้), AI ขยายได้กับภาพไม่เกิน 4 ล้านพิกเซล', action: { kind: 'openDialog', dialog: 'batch' } },

  // ----- ASSET LIBRARY -----
  { id: 'lib-outfit', group: 'assets', label: 'คลังชุด', icon: '👕', status: 'partial', note: 'เก็บภาพชุดของร้านไว้ในคลังกลาง (PNG พื้นโปร่งใส) แล้ววางลงงานเป็นเลเยอร์ได้ · ใช้ภาพชุดของร้านเป็นแบบให้ AI เปลี่ยนชุดได้ใน PHOTO LAB (ใบหน้าเดิม · ต้องมี Image Provider · มีค่าใช้จ่าย)', action: { kind: 'openDialog', dialog: 'library', props: { tab: 'outfit' } } },
  { id: 'lib-bg', group: 'assets', label: 'คลังฉากหลัง', icon: '🏞', status: 'ready', note: 'ฉากหลังสำเร็จรูป 14 แบบ (สีเรียบ/ไล่เฉดสตูดิโอ รูปติดบัตร ไว้อาลัย รับปริญญา) เป็นสีจริงไม่แตก + ภาพฉากหลังของร้าน (อัปโหลดเข้าคลังกลาง) ตั้งเป็นพื้นหลังเต็มงานในคลิกเดียว', action: { kind: 'openDialog', dialog: 'library', props: { tab: 'background' } } },
  { id: 'lib-template', group: 'assets', label: 'คลังแม่แบบ', icon: '▤', status: 'ready', note: 'เทมเพลต 11 หมวด + บันทึกเทมเพลตเอง', action: { kind: 'templates' } },
  { id: 'lib-frame', group: 'assets', label: 'คลังกรอบรูป', icon: '▢', status: 'ready', note: 'กรอบสำเร็จรูป 8 แบบ (ทองคลาสสิก ไม้ โพลารอยด์ ไว้อาลัยริบบิ้นดำ รับปริญญากรมท่า-ทอง ฯลฯ) เป็นรูปทรงเวกเตอร์ปรับตามขนาดงาน แก้สีได้ + กรอบ PNG ของร้าน (อัปโหลดเข้าคลังกลาง) วางเต็มงาน', action: { kind: 'openDialog', dialog: 'library', props: { tab: 'frame' } } },
  { id: 'lib-font', group: 'assets', label: 'คลังฟอนต์', icon: 'ก', status: 'ready', note: 'ฟอนต์ไทย 10 ตระกูล + อัปโหลดฟอนต์ของร้าน', action: { kind: 'library' } },
  { id: 'lib-prompt', group: 'assets', label: 'คลังพร้อมท์ AI', icon: '💬', status: 'ready', note: 'พร้อมท์ภาษาไทยสำเร็จรูป 117 แบบ แบ่ง 3 ประเภท (ออกแบบป้ายใหม่ 78 · ปรับงานที่เลือก 16 · ภาพพื้นหลัง 23) ครบงานร้าน: ร้านค้า โปรโมชัน ยินดี ไว้อาลัย/พวงหรีด งานบุญ งานครอบครัว เทศกาล หน่วยงาน/โรงเรียน สิ่งพิมพ์เล็ก โรลอัพ/ฉากงาน · ค้นหาได้ ดูเนื้อความเต็ม แก้ก่อนใช้ได้ · กรอกชื่อ/เบอร์/วันที่ในช่อง แล้วกลายเป็น "ข้อความที่ต้องมีบนป้าย" (คงตัวอักษรครบ) · กดใช้แล้วพาไปหน้าออกแบบป้ายด้วย AI หรือแถบ AI ทันที · บันทึก/แก้/ลบพร้อมท์ของร้าน และส่งออก/นำเข้าไฟล์ให้เครื่องอื่น — พร้อมท์ของร้านเก็บในเครื่องนี้ (ยังไม่ซิงก์ผ่านเซิร์ฟเวอร์อัตโนมัติ) · การสร้างงานด้วย AI ต้องมี API Key ที่เซิร์ฟเวอร์ หรือใช้โหมด ChatGPT', action: { kind: 'openDialog', dialog: 'prompts' } },

  // ----- MANAGEMENT -----
  { id: 'history', group: 'management', label: 'ประวัติงาน', icon: '🕘', status: 'ready', note: 'งานบนเซิร์ฟเวอร์ เลขที่งาน และประวัติการแก้ไข (Revisions)', action: { kind: 'openDialog', dialog: 'projects' }, needsServer: true },
  { id: 'projects', group: 'management', label: 'จัดการโปรเจกต์', icon: '🗂', status: 'ready', note: 'ค้นหา ทำสำเนา ลบ และเปลี่ยนสถานะงาน', action: { kind: 'openDialog', dialog: 'projects' }, needsServer: true },
  { id: 'natta-print', group: 'management', label: 'เชื่อมต่อ natta.print', icon: '🔗', status: 'planned', phase: 5, note: 'รอข้อมูลระบบ natta.print (URL / API) เพื่อเชื่อมใบสั่งงาน', action: none },
  { id: 'ai-settings', group: 'management', label: 'ตั้งค่า AI', icon: '⚙', status: 'ready', note: 'ผู้ดูแลวาง API Key (OpenAI / Gemini / Claude) ได้ในโปรแกรม — เก็บเข้ารหัสที่เซิร์ฟเวอร์ หน้าจอเห็นแค่ 4 ตัวท้าย · ปุ่มทดสอบการเชื่อมต่อจริง (ไม่เสียเครดิต) · เลือกผู้ให้บริการสร้างภาพ/จัดเลย์เอาต์ · ดูงบที่ใช้ — เพดานงบตั้งที่ Backend (Environment)', action: { kind: 'openDialog', dialog: 'aiSettings' } },
  { id: 'settings', group: 'management', label: 'ตั้งค่าโปรแกรม', icon: '🛠', status: 'ready', note: 'เซิร์ฟเวอร์ บัญชีผู้ใช้ และรหัสผ่าน', action: { kind: 'openDialog', dialog: 'settings' } },
];

/** โมดูลที่เปิดใช้งาน: ปิดได้ด้วยรายการ id (Feature Flags จากเซิร์ฟเวอร์ `DISABLED_MODULES`) */
export function enabledModules(disabled: Iterable<string> = []): StudioModule[] {
  const off = new Set(disabled);
  return STUDIO_MODULES.filter((m) => !off.has(m.id));
}

export function parseModuleList(raw: string | undefined): string[] {
  if (!raw) return [];
  const known = new Set(STUDIO_MODULES.map((m) => m.id));
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && known.has(s));
}
