/** ชนิดข้อมูลที่ใช้ร่วมกันระหว่าง Backend และ Desktop */
export type UserRole = 'admin' | 'employee';

export interface PublicUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
}

export interface LoginResponse {
  token: string;
  user: PublicUser;
}

export type AssetKind = 'logo' | 'image' | 'font' | 'reference' | 'generated' | 'frame' | 'background' | 'outfit';

export interface AssetInfo {
  id: string;
  kind: AssetKind;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  createdAt: string;
  /** สำหรับฟอนต์ */
  fontFamily?: string | null;
}

export interface ProjectSummary {
  id: string;
  jobNo: string;
  name: string;
  customerName: string;
  status: string;
  updatedAt: string;
  createdBy: string;
  hasThumbnail: boolean;
}

export interface RevisionSummary {
  id: number;
  createdAt: string;
  createdBy: string;
  note: string;
}

export interface AiDesignRequest {
  prompt: string;
  widthMm: number;
  heightMm: number;
  dpi: number;
  colorTone: string;
  variants: number;
  requiredTexts: string[];
  /** asset id ที่อัปโหลดไว้แล้ว */
  photos: string[];
  logos: string[];
  references: string[];
  /** อนุญาตส่งรูปบุคคลให้ AI วิเคราะห์องค์ประกอบ (ค่าเริ่มต้นไม่ส่ง) */
  sendPhotosToAi: boolean;
  /** อนุญาตให้สร้างภาพพื้นหลังด้วย Image Provider (มีค่าใช้จ่าย) */
  allowGeneratedBackground: boolean;
  /** อนุญาตให้ AI เขียนข้อความเพิ่ม (เช่น หัวข้อรอง) นอกเหนือจากข้อความลูกค้า */
  allowExtraCopy: boolean;
}

export interface AiUsageSummary {
  todayUsd: number;
  monthUsd: number;
  dailyLimitUsd: number;
  monthlyLimitUsd: number;
  perUserDailyLimitUsd: number;
  myTodayUsd: number;
}

export interface ImageProcessOp {
  op:
    | 'sharpen'
    | 'denoise'
    | 'adjust'
    | 'upscale'
    | 'upscaleAi'
    | 'eraseRegions'
    | 'removeBackgroundColor'
    | 'removeBackgroundAi'
    | 'extendCanvas'
    | 'autoLevels'
    | 'removeDust'
    | 'whiteBalance'
    | 'smoothSkin';
  [key: string]: unknown;
}

/** ผลวิเคราะห์ข้อความในภาพ (แทนข้อความด้วยตัวอักษรจริง) — พิกัดเป็นพิกเซลของภาพ */
/** แปลงภาพเป็นเวกเตอร์ (ลากเส้นในเครื่อง) */
export interface VectorizeParams {
  /** 0 = อัตโนมัติ, 2–16 = จำนวนสี */
  colors: number;
  detail: 'low' | 'medium' | 'high';
  removeBackground: boolean;
  /** ขยายด้วย AI ในเครื่องก่อนลากเส้น (ภาพเล็ก/แตก) */
  aiPrep: boolean;
}
export interface VectorizeOutput {
  svg: string;
  width: number;
  height: number;
  palette: string[];
  paths: number;
}

export interface TextRegionInfo {
  rect: { x: number; y: number; width: number; height: number };
  ink: { x: number; y: number; width: number; height: number } | null;
  textColor: string;
  backgroundColor: string;
  /** ข้อความที่ OCR อ่านได้ — อาจผิด ผู้ใช้ต้องตรวจทุกตัวอักษรก่อนใช้ */
  text: string;
  confidence: number;
}
