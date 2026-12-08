/**
 * คลังเครื่องแต่งกาย (Visual Outfit Library) ของ PHOTO LAB
 * ภาพย่อเป็น "ภาพประกอบเวกเตอร์" ของชุด (ไม่มีใบหน้าบุคคล พื้นหลังเรียบ) วาดจากสเปกด้วยโค้ด — ไม่ใช่ภาพถ่ายของผู้อื่น
 * การเลือกชุดจากคลังนี้ใช้ใส่ในบรีฟ AI (เปลี่ยนชุดต้องใช้ AI สร้างภาพ) · ชุดที่ร้านอัปโหลดเอง (PNG โปร่งใส) วางทับในเครื่องได้จริง
 * ชุดเครื่องแบบไม่ใส่ยศ/ตรา/ชื่อ — บรีฟสั่งให้คงเครื่องหมายตามต้นฉบับเท่านั้น
 */

export interface OutfitSpec {
  kind: 'shirt' | 'stand' | 'suit' | 'gown' | 'sabai' | 'sailor' | 'peter' | 'vneck' | 'polo' | 'round' | 'wrap' | 'coat' | 'strapless' | 'keep';
  color: string;
  accent?: string;
  inner?: string;
  tie?: string;
  bow?: string;
  buttons?: number;
  buttonColor?: string;
  sleeves?: 'long' | 'short' | 'none' | 'wide';
  pattern?: 'dots' | 'plaid' | 'batik' | 'sheen' | 'hem' | 'brocade';
  epaulettes?: string;
  pockets?: 2 | 4;
  armband?: string;
  sash?: string;
}

export interface OutfitTemplate {
  id: string;
  category: string;
  label: string;
  /** คำอธิบายชุดในบรีฟ AI */
  brief: string;
  spec: OutfitSpec;
}

export const OUTFIT_CATEGORIES: Array<{ id: string; label: string }> = [
  { id: 'keep', label: 'คงชุดเดิม' },
  { id: 'male', label: 'ชุดชาย' },
  { id: 'female', label: 'ชุดหญิง' },
  { id: 'student', label: 'ชุดนักเรียน' },
  { id: 'university', label: 'ชุดนักศึกษา' },
  { id: 'suit', label: 'ชุดสูท' },
  { id: 'civil', label: 'ชุดข้าราชการ' },
  { id: 'white', label: 'ชุดปกติขาว' },
  { id: 'health', label: 'ชุดบุคลากรสาธารณสุข' },
  { id: 'gown', label: 'ชุดครุยมหาวิทยาลัย' },
  { id: 'thai', label: 'ชุดไทย' },
  { id: 'lanna', label: 'ชุดล้านนา' },
  { id: 'local', label: 'ชุดพื้นเมือง' },
  { id: 'mourning', label: 'ชุดไว้ทุกข์' },
  { id: 'custom', label: 'อัปโหลดชุดเอง' },
];

const T = (id: string, category: string, label: string, brief: string, spec: OutfitSpec): OutfitTemplate => ({ id, category, label, brief, spec });
const NO_RANK = 'ไม่ใส่ยศ ตรา หรือป้ายชื่อเพิ่มเอง (ถ้าต้นฉบับมีให้คงไว้)';

export const OUTFIT_TEMPLATES: OutfitTemplate[] = [
  T('keep', 'keep', 'คงชุดเดิม', 'คงชุดเดิม', { kind: 'keep', color: '#cfd8e3' }),
  // ชาย
  T('m-white-shirt', 'male', 'เชิ้ตขาว', 'เสื้อเชิ้ตแขนยาวสีขาว ปกเชิ้ต รีดเรียบ', { kind: 'shirt', color: '#fbfbfb', buttons: 5 }),
  T('m-blue-shirt', 'male', 'เชิ้ตฟ้า', 'เสื้อเชิ้ตแขนยาวสีฟ้าอ่อน ปกเชิ้ต', { kind: 'shirt', color: '#cfe2f6', buttons: 5 }),
  T('m-shirt-tie', 'male', 'เชิ้ตขาว + เนคไท', 'เสื้อเชิ้ตขาวผูกเนคไทสีกรมท่าเรียบ', { kind: 'shirt', color: '#fbfbfb', tie: '#1f3c66' }),
  T('m-polo', 'male', 'โปโลกรมท่า', 'เสื้อโปโลสีกรมท่า ปกเรียบ', { kind: 'polo', color: '#1f3556', sleeves: 'short', buttons: 2 }),
  // หญิง
  T('f-white-shirt', 'female', 'เชิ้ตขาวหญิง', 'เสื้อเชิ้ตขาวทรงผู้หญิง ปกเชิ้ต สุภาพ', { kind: 'shirt', color: '#fdfdfd', buttons: 4 }),
  T('f-peter', 'female', 'เบลาส์คอบัว', 'เสื้อเบลาส์สีครีมคอบัว สุภาพ', { kind: 'peter', color: '#f6efe2', sleeves: 'short' }),
  T('f-vneck', 'female', 'เสื้อคอวีกรมท่า', 'เสื้อคอวีสีกรมท่าเรียบหรู', { kind: 'vneck', color: '#22385a' }),
  T('f-blazer', 'female', 'เบลเซอร์ดำ', 'เสื้อเบลเซอร์สีดำทับเสื้อด้านในสีขาว', { kind: 'suit', color: '#1c1c1f', inner: '#ffffff', buttons: 1 }),
  // นักเรียน
  T('st-boy', 'student', 'นักเรียนชาย', 'เสื้อนักเรียนชายสีขาว ปกเชิ้ต มีกระเป๋าอกซ้าย ไม่ปักชื่อ/อักษรเพิ่มเอง', { kind: 'shirt', color: '#ffffff', sleeves: 'short', buttons: 4, pockets: 2 }),
  T('st-girl-primary', 'student', 'นักเรียนหญิงประถม', 'เสื้อนักเรียนหญิงประถมสีขาว คอบัว แขนสั้น', { kind: 'peter', color: '#ffffff', sleeves: 'short' }),
  T('st-girl-secondary', 'student', 'นักเรียนหญิงมัธยม', 'เสื้อนักเรียนหญิงมัธยมสีขาว คอซอง ผูกโบว์สีกรมท่า', { kind: 'sailor', color: '#ffffff', bow: '#1f3556', sleeves: 'short' }),
  // นักศึกษา
  T('uni-m', 'university', 'นักศึกษาชาย', 'เสื้อเชิ้ตขาวแขนยาว ผูกเนคไทสีกรมท่าเรียบ (ไม่ใส่ตรามหาวิทยาลัยเอง)', { kind: 'shirt', color: '#ffffff', tie: '#13294b', buttons: 5 }),
  T('uni-f', 'university', 'นักศึกษาหญิง', 'เสื้อนักศึกษาหญิงสีขาว แขนสั้น กระดุมเงิน (ไม่ใส่เข็มตรามหาวิทยาลัยเอง)', { kind: 'shirt', color: '#ffffff', sleeves: 'short', buttons: 4, buttonColor: '#b8bec7' }),
  // สูท
  T('suit-navy', 'suit', 'สูทกรมท่า', 'ชุดสูทสีกรมท่า เชิ้ตขาว เนคไทสีน้ำเงินเข้ม', { kind: 'suit', color: '#1d2f4d', inner: '#ffffff', tie: '#2b4f86', buttons: 2 }),
  T('suit-black', 'suit', 'สูทดำ', 'ชุดสูทสีดำ เชิ้ตขาว เนคไทสีเทาเข้ม', { kind: 'suit', color: '#17181b', inner: '#ffffff', tie: '#4a4f57', buttons: 2 }),
  T('suit-grey', 'suit', 'สูทเทา', 'ชุดสูทสีเทาชาร์โคล เชิ้ตฟ้าอ่อน เนคไทสีกรมท่า', { kind: 'suit', color: '#4b5059', inner: '#dbe8f5', tie: '#1f3556', buttons: 2 }),
  T('suit-f-navy', 'suit', 'สูทหญิงกรมท่า', 'สูทผู้หญิงสีกรมท่า เสื้อด้านในสีขาว', { kind: 'suit', color: '#22385a', inner: '#ffffff', buttons: 1 }),
  // ข้าราชการ
  T('civil-khaki-m', 'civil', 'กากีคอแบะ (ชาย)', `เครื่องแบบข้าราชการสีกากีคอแบะ แขนยาว กระเป๋าอกสองข้างมีฝา อินทรธนูเรียบ ${NO_RANK}`, { kind: 'shirt', color: '#a8905f', buttons: 5, buttonColor: '#d8b14a', pockets: 2, epaulettes: '#8b744a' }),
  T('civil-khaki-f', 'civil', 'กากีคอแบะ (หญิง)', `เครื่องแบบข้าราชการหญิงสีกากีคอแบะ ${NO_RANK}`, { kind: 'shirt', color: '#ae9666', buttons: 4, buttonColor: '#d8b14a', epaulettes: '#8b744a' }),
  // ปกติขาว
  T('white-m', 'white', 'ปกติขาว (ชาย)', `เครื่องแบบปกติขาวคอตั้ง กระดุมทอง 5 เม็ด กระเป๋า 4 ใบ อินทรธนูสีดำเรียบ ${NO_RANK}`, { kind: 'stand', color: '#ffffff', buttons: 5, buttonColor: '#d4af37', pockets: 4, epaulettes: '#1d1d1d' }),
  T('white-f', 'white', 'ปกติขาว (หญิง)', `เครื่องแบบปกติขาวหญิง คอตั้ง กระดุมทอง ${NO_RANK}`, { kind: 'stand', color: '#ffffff', buttons: 5, buttonColor: '#d4af37', epaulettes: '#1d1d1d' }),
  // สาธารณสุข
  T('nurse', 'health', 'ชุดพยาบาล', 'ชุดพยาบาลสีขาว ปกเล็ก แขนสั้น (ไม่ใส่ตราหรือป้ายชื่อเอง)', { kind: 'peter', color: '#ffffff', sleeves: 'short', buttons: 4 }),
  T('doctor', 'health', 'เสื้อกาวน์แพทย์', 'เสื้อกาวน์สีขาวทับเชิ้ตฟ้าอ่อน (ไม่ปักชื่อเอง)', { kind: 'coat', color: '#fbfbfb', inner: '#cfe2f6', tie: '#2b4f86' }),
  T('scrub', 'health', 'ชุดสครับ', 'เสื้อสครับคอวีสีเขียวหัวเป็ด', { kind: 'vneck', color: '#2f8f8a', sleeves: 'short' }),
  T('vhv', 'health', 'เสื้อ อสม.', 'เสื้อเชิ้ตสีฟ้าแบบอาสาสมัครสาธารณสุข (ไม่ใส่ตรา/อักษรเอง)', { kind: 'shirt', color: '#8fb8e0', sleeves: 'short', buttons: 4, pockets: 2 }),
  // ครุย (แบบทั่วไป ไม่เลียนแบบสถาบันใดสถาบันหนึ่ง)
  T('gown-gold', 'gown', 'ครุยดำแถบทอง', 'ชุดครุยสีดำ แถบด้านหน้าสีทอง ทับเสื้อขาว (ปรับสีแถบตามสถาบันที่ลูกค้าระบุในคำสั่งเพิ่มเติม)', { kind: 'gown', color: '#151515', accent: '#d4af37', inner: '#ffffff', tie: '#151515' }),
  T('gown-red', 'gown', 'ครุยดำแถบแดง', 'ชุดครุยสีดำ แถบด้านหน้าสีแดงเลือดหมู ทับเสื้อขาว', { kind: 'gown', color: '#151515', accent: '#9b1c1c', inner: '#ffffff', tie: '#151515' }),
  T('gown-navy', 'gown', 'ครุยกรมท่า', 'ชุดครุยสีกรมท่า แถบด้านหน้าสีทอง ทับเสื้อขาว', { kind: 'gown', color: '#13294b', accent: '#d4af37', inner: '#ffffff', tie: '#13294b' }),
  T('gown-green', 'gown', 'ครุยเขียว', 'ชุดครุยสีเขียวเข้ม แถบด้านหน้าสีทอง ทับเสื้อขาว', { kind: 'gown', color: '#1d4d34', accent: '#d4af37', inner: '#ffffff', tie: '#1d4d34' }),
  T('gown-white', 'gown', 'ครุยขาวแถบน้ำเงิน', 'ชุดครุยสีขาว แถบด้านหน้าสีน้ำเงิน ทับเสื้อขาว', { kind: 'gown', color: '#f2f2f2', accent: '#1f3c88', inner: '#ffffff', tie: '#1f3c88' }),
  // ชุดไทย
  T('thai-chakri', 'thai', 'ชุดไทยจักรี', 'ชุดไทยจักรี ห่มสไบเฉียงไหล่ซ้ายลายทอง ผ้าไหมยกทอง เครื่องประดับเรียบหรู', { kind: 'sabai', color: '#c99a2e', sash: '#7a1f2b', pattern: 'brocade', sleeves: 'none' }),
  T('thai-jitlada', 'thai', 'ชุดไทยจิตรลดา', 'ชุดไทยจิตรลดา เสื้อคอตั้งแขนยาว ผ่าหน้า กระดุม 5 เม็ด ผ้าไหมสีพื้น', { kind: 'stand', color: '#5b2a6e', buttons: 5, buttonColor: '#d4af37', pattern: 'sheen' }),
  T('thai-amarin', 'thai', 'ชุดไทยอมรินทร์', 'ชุดไทยอมรินทร์ เสื้อคอตั้งแขนยาว ผ้าไหมยกดอกสีเข้มลายทอง', { kind: 'stand', color: '#1f3c66', buttons: 5, buttonColor: '#d4af37', pattern: 'brocade' }),
  T('thai-dusit', 'thai', 'ชุดไทยดุสิต', 'ชุดไทยดุสิต เสื้อไม่มีแขน ปักลวดลายดิ้นทองที่ตัวเสื้อ', { kind: 'strapless', color: '#7a1f2b', pattern: 'brocade' }),
  T('thai-siwalai', 'thai', 'ชุดไทยศิวาลัย', 'ชุดไทยศิวาลัย เสื้อแขนยาวคอกลม ห่มสะพักทับ ผ้าไหมยกทอง', { kind: 'round', color: '#b8892a', sash: '#5b2a6e', pattern: 'brocade' }),
  T('thai-ruantan', 'thai', 'ชุดไทยเรือนต้น', 'ชุดไทยเรือนต้น เสื้อคอกลมแขนสามส่วน ผ่าหน้า กระดุม 5 เม็ด ผ้าฝ้าย/ไหมลายทาง', { kind: 'round', color: '#e9d7b4', buttons: 5, buttonColor: '#ffffff', sleeves: 'short', pattern: 'plaid' }),
  T('thai-raj', 'thai', 'ชุดราชปะแตน', 'เสื้อราชปะแตนคอตั้ง กระดุมทอง 5 เม็ด สีขาวงาช้าง', { kind: 'stand', color: '#f3eee2', buttons: 5, buttonColor: '#d4af37', pockets: 2 }),
  T('thai-praratchathan', 'thai', 'ชุดพระราชทาน (ชาย)', 'เสื้อชุดไทยพระราชทานคอตั้ง แขนยาว ผ่าหน้า กระดุม 5 เม็ด สีกรมท่า', { kind: 'stand', color: '#1d2f4d', buttons: 5, buttonColor: '#1d2f4d', pockets: 2 }),
  T('thai-silk-m', 'thai', 'เสื้อผ้าไหม (ชาย)', 'เสื้อเชิ้ตผ้าไหมไทยแขนยาว เงาสวย สีน้ำเงินเข้ม', { kind: 'shirt', color: '#20406e', buttons: 5, pattern: 'sheen' }),
  T('thai-silk-f', 'thai', 'เสื้อผ้าไหม (หญิง)', 'เสื้อผ้าไหมไทยคอกลม แขนสามส่วน สีม่วงเงาสวย', { kind: 'round', color: '#6d3a8a', sleeves: 'short', pattern: 'sheen' }),
  // ล้านนา
  T('lanna-mohom', 'lanna', 'เสื้อหม้อห้อม', 'เสื้อหม้อห้อมสีครามคอกลม ผ่าหน้าผูกเชือก กระเป๋าล่าง', { kind: 'round', color: '#2c3e6b', buttons: 3, buttonColor: '#2c3e6b', pockets: 2 }),
  T('lanna-f', 'lanna', 'เสื้อป้ายล้านนา (หญิง)', 'เสื้อป้ายล้านนาสีพื้น ป้ายข้าง ผ้าฝ้ายทอมือ คู่กับผ้าซิ่นตีนจก', { kind: 'wrap', color: '#e7cfa0', accent: '#8a3b2e', pattern: 'hem' }),
  T('lanna-m', 'lanna', 'เสื้อพื้นเมืองล้านนา (ชาย)', 'เสื้อพื้นเมืองล้านนาคอจีน ผ้าฝ้ายสีขาวนวล พาดผ้าขาวม้า', { kind: 'stand', color: '#efe6d2', buttons: 4, buttonColor: '#8a6a3a', sash: '#b4433a' }),
  // พื้นเมือง
  T('local-isan', 'local', 'ชุดพื้นเมืองอีสาน', 'เสื้อผ้าฝ้ายครามคอกลม พาดผ้าขาวม้าลายตาราง', { kind: 'round', color: '#33507f', sash: '#c4473a', pattern: 'plaid' }),
  T('local-south', 'local', 'ชุดพื้นเมืองปักษ์ใต้', 'เสื้อผ้าบาติกลายดอกไม้สีสด คอเชิ้ต', { kind: 'shirt', color: '#2e7d6b', buttons: 5, pattern: 'batik' }),
  T('local-mudmee', 'local', 'เสื้อผ้ามัดหมี่', 'เสื้อผ้ามัดหมี่ลายพื้นเมือง คอจีน', { kind: 'stand', color: '#7b2f45', buttons: 5, buttonColor: '#e8c76a', pattern: 'hem' }),
  // ไว้ทุกข์
  T('mourn-suit', 'mourning', 'สูทดำไว้ทุกข์', 'ชุดสูทสีดำ เชิ้ตขาว เนคไทสีดำ สุภาพ', { kind: 'suit', color: '#111214', inner: '#ffffff', tie: '#111214', buttons: 2 }),
  T('mourn-f', 'mourning', 'เสื้อดำไว้ทุกข์ (หญิง)', 'เสื้อสีดำแขนยาวคอกลม เรียบ สุภาพ', { kind: 'round', color: '#141416' }),
  T('mourn-white', 'mourning', 'ปกติขาวไว้ทุกข์', `เครื่องแบบปกติขาวคอตั้ง ติดแถบไว้ทุกข์สีดำที่แขนซ้าย ${NO_RANK}`, { kind: 'stand', color: '#ffffff', buttons: 5, buttonColor: '#d4af37', pockets: 4, epaulettes: '#1d1d1d', armband: '#111111' }),
];

// ───────────────────────────── วาดภาพประกอบ ─────────────────────────────

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, '0')).join('')}`;
}

function patternDef(id: string, p: OutfitSpec['pattern'], base: string, accent: string): string {
  switch (p) {
    case 'dots':
      return `<pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="${base}"/><circle cx="4" cy="4" r="1.1" fill="${accent}"/></pattern>`;
    case 'brocade':
      return `<pattern id="${id}" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="${base}"/><path d="M6 1.5l1.6 3.4 3.4 1.1-3.4 1.1L6 10.5 4.4 7.1 1 6l3.4-1.1z" fill="#e8c76a" opacity="0.75"/></pattern>`;
    case 'plaid':
      return `<pattern id="${id}" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="${base}"/><rect width="10" height="2.4" fill="${shade(base, -0.25)}" opacity="0.6"/><rect width="2.4" height="10" fill="${shade(base, -0.25)}" opacity="0.6"/><rect y="6" width="10" height="0.8" fill="${shade(base, 0.45)}" opacity="0.7"/></pattern>`;
    case 'batik':
      return `<pattern id="${id}" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="${base}"/><circle cx="8" cy="8" r="3.2" fill="#f2c14e" opacity="0.85"/><circle cx="8" cy="8" r="1.3" fill="#c0392b"/><circle cx="0" cy="0" r="2.4" fill="#f7e7ce" opacity="0.8"/><circle cx="16" cy="16" r="2.4" fill="#f7e7ce" opacity="0.8"/></pattern>`;
    case 'hem':
      return `<pattern id="${id}" width="10" height="140" patternUnits="userSpaceOnUse"><rect width="10" height="140" fill="${base}"/><rect y="112" width="10" height="4" fill="${accent}"/><path d="M0 122l5-4 5 4z" fill="${accent}"/><rect y="126" width="10" height="2" fill="${accent}"/></pattern>`;
    case 'sheen':
      return `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade(base, 0.25)}"/><stop offset="0.45" stop-color="${base}"/><stop offset="0.6" stop-color="${shade(base, 0.32)}"/><stop offset="1" stop-color="${shade(base, -0.2)}"/></linearGradient>`;
    default:
      return '';
  }
}

/** ภาพประกอบเวกเตอร์ของชุด (viewBox 120×140) — ไม่มีใบหน้าบุคคล พื้นหลังเรียบ */
export function outfitSvg(spec: OutfitSpec, opts: { background?: string } = {}): string {
  const bg = opts.background ?? '#e9eef4';
  const c = spec.color;
  const line = shade(c, -0.28);
  const accent = spec.accent ?? '#d4af37';
  const pid = `p${Math.abs(hash(JSON.stringify(spec))).toString(36)}`;
  const defs = spec.pattern ? patternDef(pid, spec.pattern, c, accent) : '';
  const fill = spec.pattern ? `url(#${pid})` : c;
  const sw = `stroke="${line}" stroke-width="1.2" stroke-linejoin="round"`;
  const parts: string[] = [];

  if (spec.kind === 'keep') {
    parts.push(`<path d="M40 30 Q60 40 80 30 L100 40 L108 120 L12 120 L20 40 Z" fill="none" stroke="#9aa8b8" stroke-width="2" stroke-dasharray="5 4"/>`);
    parts.push(`<path d="M48 76l9 9 16-18" fill="none" stroke="#6b7c90" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`);
    return wrap(bg, '', parts.join(''));
  }

  const sleeves = spec.sleeves ?? (spec.kind === 'gown' ? 'wide' : spec.kind === 'strapless' || spec.kind === 'sabai' ? 'none' : 'long');
  // แขนเสื้อ (วาดก่อนตัวเสื้อ)
  if (sleeves === 'long') parts.push(`<path d="M24 34 L8 118 L22 122 L32 66 Z M96 34 L112 118 L98 122 L88 66 Z" fill="${fill}" ${sw}/>`);
  else if (sleeves === 'short') parts.push(`<path d="M24 34 L10 64 L26 70 L32 56 Z M96 34 L110 64 L94 70 L88 56 Z" fill="${fill}" ${sw}/>`);
  else if (sleeves === 'wide') parts.push(`<path d="M24 34 L2 120 L30 126 L34 64 Z M96 34 L118 120 L90 126 L86 64 Z" fill="${fill}" ${sw}/>`);

  // ตัวเสื้อ
  const body =
    spec.kind === 'strapless' || spec.kind === 'sabai'
      ? 'M30 46 Q60 54 90 46 L94 136 L26 136 Z'
      : spec.kind === 'gown'
        ? 'M44 20 Q60 30 76 20 L98 32 L92 138 L28 138 L22 32 Z'
        : 'M44 20 Q60 30 76 20 L97 32 L93 136 L27 136 L23 32 Z';
  parts.push(`<path d="${body}" fill="${fill}" ${sw}/>`);
  if (spec.kind === 'sabai') parts.push(`<path d="M30 46 Q36 40 42 26 Q46 22 50 24 L94 136 L70 136 Z" fill="${spec.sash ?? accent}" stroke="${shade(spec.sash ?? accent, -0.3)}" stroke-width="1.2"/><path d="M38 34 L80 134" stroke="#e8c76a" stroke-width="1.5" stroke-dasharray="3 3"/>`);

  const buttons = (n: number, x: number, y0: number, y1: number, col?: string) => {
    let out = '';
    for (let i = 0; i < n; i++) out += `<circle cx="${x}" cy="${(y0 + ((y1 - y0) * i) / Math.max(1, n - 1)).toFixed(1)}" r="1.9" fill="${col ?? spec.buttonColor ?? shade(c, -0.15)}" stroke="${shade(col ?? spec.buttonColor ?? c, -0.35)}" stroke-width="0.6"/>`;
    return out;
  };
  const tie = (x: number, y: number, col: string) => `<path d="M${x - 3} ${y} L${x + 3} ${y} L${x + 2} ${y + 6} L${x + 5} ${y + 40} L${x} ${y + 47} L${x - 5} ${y + 40} L${x - 2} ${y + 6} Z" fill="${col}" stroke="${shade(col, -0.35)}" stroke-width="0.8"/>`;

  switch (spec.kind) {
    case 'shirt':
    case 'polo': {
      const polo = spec.kind === 'polo';
      parts.push(`<path d="M60 52 L60 136" stroke="${line}" stroke-width="1"/>`);
      if (!spec.tie) parts.push(buttons(spec.buttons ?? 5, 60, 34, polo ? 46 : 124));
      parts.push(`<path d="M44 20 L50 40 L60 28 Z M76 20 L70 40 L60 28 Z" fill="${spec.epaulettes ? fill : shade(c, 0.12)}" ${sw}/>`);
      if (spec.tie) parts.push(tie(60, 29, spec.tie));
      break;
    }
    case 'stand':
      parts.push(`<path d="M44 20 Q60 30 76 20 L76 14 Q60 22 44 14 Z" fill="${shade(c, -0.04)}" ${sw}/><path d="M60 26 L60 136" stroke="${line}" stroke-width="1"/>`);
      parts.push(buttons(spec.buttons ?? 5, 60, 34, 120));
      break;
    case 'suit':
    case 'coat': {
      const inner = spec.inner ?? '#ffffff';
      parts.push(`<path d="M46 22 Q60 30 74 22 L66 76 L54 76 Z" fill="${inner}" stroke="${shade(inner, -0.2)}" stroke-width="1"/>`);
      parts.push(`<path d="M44 20 L50 40 L60 28 Z M76 20 L70 40 L60 28 Z" fill="${inner}" stroke="${shade(inner, -0.25)}" stroke-width="0.8"/>`);
      if (spec.tie) parts.push(tie(60, 29, spec.tie));
      parts.push(`<path d="M44 20 L36 40 L44 46 L40 50 L58 92 L60 136 L27 136 L23 32 Z" fill="${fill}" ${sw}/><path d="M76 20 L84 40 L76 46 L80 50 L62 92 L60 136 L93 136 L97 32 Z" fill="${fill}" ${sw}/>`);
      parts.push(`<path d="M44 20 L36 40 L44 46 L40 50 L52 78" fill="none" stroke="${shade(c, spec.kind === 'coat' ? -0.18 : 0.18)}" stroke-width="1.4"/><path d="M76 20 L84 40 L76 46 L80 50 L68 78" fill="none" stroke="${shade(c, spec.kind === 'coat' ? -0.18 : 0.18)}" stroke-width="1.4"/>`);
      if (spec.kind === 'suit') parts.push(buttons(spec.buttons ?? 2, 62, 100, 100 + 14 * ((spec.buttons ?? 2) - 1), shade(c, -0.4)));
      if (spec.kind === 'coat') parts.push(`<rect x="70" y="56" width="14" height="3" rx="1" fill="${shade(c, -0.12)}"/><rect x="34" y="104" width="18" height="14" rx="2" fill="none" ${sw}/><rect x="68" y="104" width="18" height="14" rx="2" fill="none" ${sw}/>`);
      break;
    }
    case 'gown': {
      const inner = spec.inner ?? '#ffffff';
      parts.push(`<path d="M46 22 Q60 30 74 22 L64 70 L56 70 Z" fill="${inner}" stroke="${shade(inner, -0.2)}" stroke-width="1"/>`);
      if (spec.tie) parts.push(tie(60, 29, spec.tie));
      parts.push(`<path d="M44 20 L54 70 L48 138 L40 138 L46 70 L38 24 Z M76 20 L66 70 L72 138 L80 138 L74 70 L82 24 Z" fill="${accent}" stroke="${shade(accent, -0.3)}" stroke-width="1"/>`);
      parts.push(`<path d="M22 32 L44 20 L38 24 Z M98 32 L76 20 L82 24 Z" fill="${accent}"/><path d="M8 104 L30 110 M112 104 L90 110" stroke="${accent}" stroke-width="3"/>`);
      break;
    }
    case 'sailor':
      parts.push(`<path d="M44 20 L28 34 L42 56 L60 58 L78 56 L92 34 L76 20 L60 50 Z" fill="${shade(c, -0.03)}" ${sw}/>`);
      parts.push(`<path d="M60 52 l-11 -6 l0 13 z M60 52 l11 -6 l0 13 z" fill="${spec.bow ?? '#1f3556'}"/><path d="M56 54 L50 76 L56 74 L60 80 L64 74 L70 76 L64 54 Z" fill="${spec.bow ?? '#1f3556'}"/><circle cx="60" cy="52" r="3" fill="${shade(spec.bow ?? '#1f3556', 0.2)}"/>`);
      break;
    case 'peter':
      parts.push(`<path d="M44 20 Q36 34 46 40 Q58 42 60 28 Z M76 20 Q84 34 74 40 Q62 42 60 28 Z" fill="${shade(c, 0.1)}" ${sw}/>`);
      if (spec.buttons) parts.push(buttons(spec.buttons, 60, 48, 120));
      break;
    case 'vneck':
      parts.push(`<path d="M44 20 L60 50 L76 20" fill="${shade(c, -0.2)}" stroke="${line}" stroke-width="1.6"/>`);
      break;
    case 'round':
      parts.push(`<path d="M44 20 Q60 34 76 20" fill="none" stroke="${line}" stroke-width="2.4"/>`);
      if (spec.buttons) parts.push(`<path d="M60 28 L60 136" stroke="${line}" stroke-width="1"/>` + buttons(spec.buttons, 60, 38, 110));
      if (spec.sash) parts.push(`<path d="M24 32 L44 20 L98 118 L92 136 L80 136 Z" fill="${spec.sash}" opacity="0.92" stroke="${shade(spec.sash, -0.3)}" stroke-width="1"/>`);
      break;
    case 'wrap':
      parts.push(`<path d="M44 20 Q52 26 60 27 L92 96" fill="none" stroke="${spec.accent ?? line}" stroke-width="3"/><path d="M76 20 Q66 28 60 27" fill="none" stroke="${line}" stroke-width="2"/>`);
      break;
    case 'strapless':
      parts.push(`<path d="M30 46 Q60 54 90 46" fill="none" stroke="#e8c76a" stroke-width="3"/><path d="M28 70 Q60 78 92 70" fill="none" stroke="#e8c76a" stroke-width="2"/>`);
      break;
  }

  if (spec.sash && spec.kind !== 'sabai' && spec.kind !== 'round') parts.push(`<path d="M24 32 L44 20 L98 118 L92 136 L80 136 Z" fill="${spec.sash}" opacity="0.9" stroke="${shade(spec.sash, -0.3)}" stroke-width="1"/>`);
  if (spec.pockets) {
    parts.push(`<rect x="34" y="50" width="16" height="16" rx="1.5" fill="none" ${sw}/><rect x="70" y="50" width="16" height="16" rx="1.5" fill="none" ${sw}/>`);
    if (spec.pockets === 4) parts.push(`<rect x="32" y="96" width="20" height="20" rx="1.5" fill="none" ${sw}/><rect x="68" y="96" width="20" height="20" rx="1.5" fill="none" ${sw}/>`);
  }
  if (spec.epaulettes) parts.push(`<path d="M28 31 L44 23 L46 27 L30 35 Z M92 31 L76 23 L74 27 L90 35 Z" fill="${spec.epaulettes}"/>`);
  if (spec.armband) parts.push(`<path d="M14 82 L30 86 L28 96 L12 92 Z" fill="${spec.armband}"/>`);
  return wrap(bg, defs, parts.join(''));
}

function wrap(bg: string, defs: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140"><rect width="120" height="140" fill="${bg}"/>${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

export function searchOutfits(query: string, category: string | null): OutfitTemplate[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return OUTFIT_TEMPLATES.filter((o) => (!category || category === 'all' || o.category === category || o.id === 'keep') && words.every((w) => `${o.label} ${o.brief}`.toLowerCase().includes(w)));
}
