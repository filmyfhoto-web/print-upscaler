// ระดับ API ของเซิร์ฟเวอร์ — ใช้ให้โปรแกรม (เว็บ/แอป) รู้ว่าเซิร์ฟเวอร์ที่ต่ออยู่เป็นรุ่นเก่ากว่าหน้าจอหรือไม่
// เพิ่มเลขนี้ทุกครั้งที่เพิ่ม route ใหม่ที่หน้าจอเรียกใช้ และเพิ่มชื่อความสามารถใน API_FEATURES

/** ระดับ API ปัจจุบัน (เซิร์ฟเวอร์รุ่นก่อน V4.6 ไม่ส่งค่านี้ = ระดับ 0) */
export const API_LEVEL = 6;

/** ความสามารถที่เซิร์ฟเวอร์ระดับนี้มี (ระดับที่เริ่มมี) */
export const API_FEATURES = {
  'ai-sign-design': 4,
  'ai-remove-text': 4,
  'ai-layer-edit': 4,
  'ai-settings': 5,
  'ai-portrait': 6,
  'cut-contour-pdf': 6,
} as const;

export type ApiFeature = keyof typeof API_FEATURES;

export interface ServerHealth {
  ok: boolean;
  service?: string;
  version?: string;
  apiLevel?: number;
  commit?: string;
}

/** ระดับ API ที่เซิร์ฟเวอร์รายงาน (รุ่นเก่าไม่มีค่า = 0) */
export function serverApiLevel(h: Partial<ServerHealth> | null | undefined): number {
  const n = Number(h?.apiLevel);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** เซิร์ฟเวอร์มีความสามารถนี้หรือยัง */
export function serverSupports(h: Partial<ServerHealth> | null | undefined, feature: ApiFeature): boolean {
  return serverApiLevel(h) >= API_FEATURES[feature];
}

/** ข้อความภาษาไทยเมื่อเซิร์ฟเวอร์เก่ากว่าหน้าจอ (null = ไม่เก่า) */
export function outdatedServerMessage(h: Partial<ServerHealth> | null | undefined, needLevel = API_LEVEL): string | null {
  const have = serverApiLevel(h);
  if (have >= needLevel) return null;
  const commit = h?.commit ? ` (commit ${h.commit})` : '';
  return (
    `เซิร์ฟเวอร์ API ยังเป็นรุ่นเก่า${commit} — ระดับ ${have} แต่หน้าจอนี้ต้องการระดับ ${needLevel}. ` +
    'ผู้ดูแลต้อง Deploy บริการ natta-studio-api รุ่นล่าสุด (Render → natta-studio-api → Manual Deploy → Deploy latest commit) แล้วลองใหม่'
  );
}
