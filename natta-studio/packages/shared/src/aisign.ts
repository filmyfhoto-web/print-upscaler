/**
 * ออกแบบป้ายด้วย AI แบบทีละขั้น — ข้อมูลและการประกอบคำสั่ง (ไม่มีข้อมูลลูกค้าในตัวอย่าง)
 * ผลลัพธ์จริงมาจาก /ai/design (ต้องตั้งค่า AI ที่เซิร์ฟเวอร์) และเป็นเลเยอร์แก้ไขได้ทุกชิ้น
 */

export const AI_SIGN_PROMPT_MAX = 1000;
export const AI_SIGN_REQUIRED_MAX_LINES = 8;
export const AI_SIGN_MAX_COLORS = 5;

export interface AiSignExample {
  id: string;
  label: string;
  text: string;
}
export const AI_SIGN_EXAMPLES: AiSignExample[] = [
  { id: 'food', label: 'ร้านอาหาร', text: 'ป้ายร้านก๋วยเตี๋ยวเรือ ชื่อร้าน "เรือทองนายหนุ่ม" มีรูปชามก๋วยเตี๋ยว ชามละ 50 บาท โทร 081-234-5678 สีแดงทอง' },
  { id: 'temple', label: 'งานวัด', text: 'ป้ายงานประจำปีวัด มีมหรสพ ลิเก ดนตรี ซุ้มอาหาร วันที่ 15–19 เข้างานฟรี สีสันสดใส ลายไทย' },
  { id: 'wedding', label: 'งานแต่ง', text: 'ป้ายต้อนรับงานแต่งงาน หวาน หรูหรา มีรูปคู่บ่าวสาว ชื่อทั้งคู่ วันที่ และสถานที่จัดงาน โทนชมพูทอง' },
  { id: 'sale', label: 'ลดราคา', text: 'ป้ายโปรโมชันลดราคาสูงสุด 50% ผ่อน 0% 10 เดือน ตัวเลขใหญ่ สีแดงเหลือง ดึงดูดสายตา มีเบอร์โทร' },
  { id: 'cafe', label: 'ร้านกาแฟ', text: 'ป้ายร้านกาแฟ ชื่อร้าน "บ้านกาแฟ" กาแฟ ชา เบเกอรี่ เปิดทุกวัน 07:00–18:00 โทร 089-123-4567 โทนส้ม-กรมท่า ทันสมัย' },
  { id: 'flower', label: 'ร้านดอกไม้', text: 'ป้ายร้านดอกไม้ ชื่อร้าน "บ้านดอกไม้ลิลลี่" รับจัดช่อ พวงหรีด แจกันดอกไม้ โทร 062-345-6789 โทนพาสเทล' },
  { id: 'ordain', label: 'งานบวช', text: 'ป้ายงานอุปสมบท มีรูปนาค ชื่อ วันเวลา และสถานที่จัดงาน โทนเหลืองทอง ลวดลายไทยเล็กน้อย' },
  { id: 'grad', label: 'ยินดีรับปริญญา', text: 'ป้ายแสดงความยินดีกับบัณฑิต มีรูปบัณฑิต ชื่อ มหาวิทยาลัยและคณะ โทนกรมท่าทอง ภูมิฐาน' },
];

export interface AiSignSize {
  id: string;
  label: string;
  widthCm: number;
  heightCm: number;
}
export const AI_SIGN_SIZES: AiSignSize[] = [
  { id: 'vinyl', label: 'ไวนิลหน้าร้าน', widthCm: 240, heightCm: 120 },
  { id: 'long', label: 'ป้ายยาว', widthCm: 300, heightCm: 100 },
  { id: 'rollup', label: 'โรลอัพ', widthCm: 80, heightCm: 200 },
  { id: 'a3', label: 'โปสเตอร์ A3', widthCm: 29.7, heightCm: 42 },
  { id: 'sticker', label: 'สติกเกอร์ 13×19 นิ้ว', widthCm: 33, heightCm: 48.3 },
];

/** DPI ที่เหมาะกับขนาดป้าย (ป้ายใหญ่ดูไกลใช้ DPI ต่ำ — ไฟล์ไม่ใหญ่เกินจำเป็น) */
export function signDpiFor(widthCm: number, heightCm: number): number {
  const long = Math.max(widthCm, heightCm);
  if (long >= 400) return 72;
  if (long >= 150) return 100;
  if (long >= 60) return 150;
  return 300;
}

export interface AiSignStyle {
  id: string;
  label: string;
  /** คำอธิบายแนวทางที่ส่งให้ AI ('' = ให้ AI เลือกเอง) */
  brief: string;
  /** สีสำหรับภาพตัวอย่างการ์ด [พื้น, หลัก, รอง, ตัวอักษร] */
  swatch: [string, string, string, string];
}
export const AI_SIGN_STYLES: AiSignStyle[] = [
  { id: 'auto', label: 'ให้ AI เลือก', brief: '', swatch: ['#3F82C4', '#9B5DE5', '#F15BB5', '#FFFFFF'] },
  { id: 'modern', label: 'โมเดิร์น', brief: 'แนวโมเดิร์น เรียบ ทันสมัย ใช้รูปทรงเรขาคณิต ไอคอนเส้น ตัวอักษรไม่มีหัว เว้นพื้นที่ว่างพอดี', swatch: ['#FFFFFF', '#102A43', '#F08C00', '#102A43'] },
  { id: 'temple', label: 'งานวัด', brief: 'แนวงานวัด/งานเทศกาลไทย สีสันสดใส ธงราว ซุ้ม ไฟประดับ ตัวอักษรหนาใหญ่มีเส้นขอบ คึกคัก', swatch: ['#C92A2A', '#FFD43B', '#2F9E44', '#FFFFFF'] },
  { id: 'loud', label: 'จัดจ้าน', brief: 'แนวจัดจ้าน ดึงดูดสายตาสูงสุด สีตัดกันแรง ตัวเลข/ส่วนลดใหญ่มาก ป้ายระเบิด ดาวแฉก เหมาะกับโปรโมชัน', swatch: ['#FFE066', '#E64980', '#1C7ED6', '#000000'] },
  { id: 'thai', label: 'ลายไทย', brief: 'แนวลายไทย กรอบกนก ลวดลายไทยประดับมุม โทนแดงเลือดหมู-ทอง ตัวอักษรไทยแบบมีหัว หรูหราสง่างาม', swatch: ['#7A1F1F', '#E0B252', '#F3D9A4', '#FFF4D6'] },
  { id: 'classic', label: 'คลาสสิค', brief: 'แนวคลาสสิก ภูมิฐาน กรอบเส้นคู่ ตราสัญลักษณ์ โทนกรมท่า-ทอง ตัวอักษรมีหัวหรือเซอริฟ', swatch: ['#102A43', '#D4AF37', '#F8F1DC', '#FFFFFF'] },
  { id: 'market', label: 'ตลาดนัด', brief: 'แนวตลาดนัด/ร้านค้าชุมชน สนุก เป็นกันเอง ภาพสินค้าเยอะ ป้ายราคาวงกลม สีเขียวเหลืองสด', swatch: ['#94D82D', '#FFD43B', '#E8590C', '#1B4332'] },
  { id: 'minimal', label: 'มินิมอล', brief: 'แนวมินิมอล พื้นขาว/สีอ่อน ตัวอักษรบาง สีน้อย เว้นที่ว่างเยอะ สะอาดตา', swatch: ['#FAF9F6', '#2B8A3E', '#CED4DA', '#343A40'] },
  { id: 'memorial', label: 'ไว้อาลัย', brief: 'แนวไว้อาลัย สุภาพ เรียบง่าย โทนขาว-ดำ-เทา ไม่ใช้สีสด มีพื้นที่สำหรับรูปผู้วายชนม์', swatch: ['#F1F3F5', '#212529', '#868E96', '#212529'] },
  { id: 'official', label: 'ราชการ/ประกาศ', brief: 'แนวป้ายราชการ/ประกาศ เป็นทางการ อ่านง่าย โทนน้ำเงิน-ขาว มีพื้นที่ตราหน่วยงาน หัวข้อใหญ่ รายละเอียดเป็นข้อ', swatch: ['#FFFFFF', '#1864AB', '#FFD43B', '#1864AB'] },
];

export interface AiSignColorPreset {
  id: string;
  label: string;
  colors: string[];
}
export const AI_SIGN_COLOR_PRESETS: AiSignColorPreset[] = [
  { id: 'navy-white', label: 'กรมท่า-ขาว (NATTA)', colors: ['#102A43', '#FFFFFF'] },
  { id: 'red-gold', label: 'แดง-ทอง', colors: ['#C92A2A', '#D4AF37'] },
  { id: 'blue-white', label: 'น้ำเงิน-ขาว', colors: ['#1864AB', '#FFFFFF'] },
  { id: 'black-gold', label: 'ดำ-ทอง', colors: ['#111111', '#D4AF37'] },
  { id: 'pink-green', label: 'ชมพู-เขียว', colors: ['#E64980', '#40C057'] },
  { id: 'orange-cream', label: 'ส้ม-ครีม', colors: ['#F76707', '#FFF4E0'] },
  { id: 'green-white', label: 'เขียว-ขาว', colors: ['#2B8A3E', '#FFFFFF'] },
];

/** ข้อความที่ต้องมี: บรรทัดละข้อความ ตัดช่องว่าง/บรรทัดว่าง ไม่เกิน 8 บรรทัด (ไม่แก้ตัวอักษรใด ๆ) */
export function parseRequiredLines(text: string, max = AI_SIGN_REQUIRED_MAX_LINES): { lines: string[]; overflow: number } {
  const all = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return { lines: all.slice(0, max), overflow: Math.max(0, all.length - max) };
}

/** ประกอบคำสั่งให้ AI จากคำบรรยาย + แนวป้าย + สีหลัก */
export function buildSignBrief(input: { text: string; styleId: string; colors: string[] }): { prompt: string; colorTone: string } {
  const style = AI_SIGN_STYLES.find((s) => s.id === input.styleId);
  const parts = [input.text.trim().slice(0, AI_SIGN_PROMPT_MAX)];
  if (style?.brief) parts.push(`แนวป้าย: ${style.brief}`);
  const colors = [...new Set(input.colors.map((c) => c.toUpperCase()))].slice(0, AI_SIGN_MAX_COLORS);
  const colorTone = colors.length ? `ใช้สีหลักตามนี้เป็นหลัก: ${colors.join(', ')}` : 'ตามความเหมาะสม';
  return { prompt: parts.filter(Boolean).join('\n'), colorTone };
}
