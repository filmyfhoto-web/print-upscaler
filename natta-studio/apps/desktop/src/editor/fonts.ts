/**
 * Font manager — ฟอนต์ไทยที่มากับโปรแกรม (OFL) + ฟอนต์ที่อัปโหลดเข้าคลัง
 * ทุกฟอนต์โหลดผ่าน FontFace API เพื่อให้แคนวาสวาดได้ถูกต้องก่อนแสดงผล/ส่งออก
 */

export interface FontFile {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  /** URL ไฟล์ (bundled) หรือ ArrayBuffer (จากคลัง/ไฟล์งาน) */
  source: string | ArrayBuffer;
  bundled: boolean;
}

const W: Record<string, number> = { Regular: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800 };

const BUNDLED: Array<[string, string, string[]]> = [
  ['Sarabun', 'Sarabun', ['Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold']],
  ['Prompt', 'Prompt', ['Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold']],
  ['Kanit', 'Kanit', ['Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold']],
  ['Krub', 'Krub', ['Regular', 'Medium', 'SemiBold', 'Bold']],
  ['Mitr', 'Mitr', ['Regular', 'Medium', 'SemiBold', 'Bold']],
  ['Chakra Petch', 'ChakraPetch', ['Regular', 'Bold']],
  ['Bai Jamjuree', 'BaiJamjuree', ['Regular', 'Bold']],
  ['Charm', 'Charm', ['Regular', 'Bold']],
  ['Pridi', 'Pridi', ['Regular', 'Bold']],
  ['Taviraj', 'Taviraj', ['Regular', 'Bold']],
];

class FontManager {
  private files: FontFile[] = [];
  private loaded = new Map<string, Promise<void>>();
  private custom = new Map<string, { data: ArrayBuffer; mime: string; weight: number; style: string }>();
  private listeners = new Set<() => void>();

  constructor() {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
    for (const [family, file, weights] of BUNDLED) {
      for (const w of weights) {
        this.files.push({ family, weight: W[w]!, style: 'normal', source: `${base}fonts/${file}-${w}.ttf`, bundled: true });
      }
    }
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  families(): string[] {
    return [...new Set(this.files.map((f) => f.family))];
  }

  isBundled(family: string): boolean {
    return this.files.some((f) => f.family === family && f.bundled);
  }

  has(family: string): boolean {
    return this.files.some((f) => f.family.toLowerCase() === family.toLowerCase());
  }

  weights(family: string): number[] {
    return [...new Set(this.files.filter((f) => f.family === family).map((f) => f.weight))].sort((a, b) => a - b);
  }

  /** เพิ่มฟอนต์จากไฟล์ (คลังฟอนต์ หรือฝังมากับไฟล์งาน) */
  async addCustom(family: string, data: ArrayBuffer, weight = 400, style: 'normal' | 'italic' = 'normal', mime = 'font/ttf'): Promise<void> {
    const key = `${family}|${weight}|${style}`;
    if (this.custom.has(key)) return;
    this.custom.set(key, { data, mime, weight, style });
    this.files.push({ family, weight, style, source: data, bundled: false });
    await this.loadFace(this.files[this.files.length - 1]!);
    this.listeners.forEach((l) => l());
  }

  customFonts() {
    return [...this.custom.entries()].map(([k, v]) => ({ family: k.split('|')[0]!, ...v }));
  }

  private loadFace(f: FontFile): Promise<void> {
    const key = `${f.family}|${f.weight}|${f.style}`;
    let p = this.loaded.get(key);
    if (!p) {
      const src = typeof f.source === 'string' ? `url("${f.source}")` : f.source;
      const face = new FontFace(f.family, src, { weight: String(f.weight), style: f.style });
      p = face.load().then((ff) => {
        document.fonts.add(ff);
      });
      this.loaded.set(key, p);
    }
    return p;
  }

  /** โหลดฟอนต์ที่น้ำหนักใกล้เคียงที่สุด (เรียกก่อนวาดข้อความ) */
  async ensure(family: string, weight: number | string = 400): Promise<boolean> {
    const w = typeof weight === 'string' ? (weight === 'bold' ? 700 : 400) : weight;
    const candidates = this.files.filter((f) => f.family.toLowerCase() === family.toLowerCase());
    if (!candidates.length) return false;
    const best = candidates.reduce((a, b) => (Math.abs(b.weight - w) < Math.abs(a.weight - w) ? b : a));
    await this.loadFace(best);
    // โหลดน้ำหนักปกติด้วย (ใช้เป็น fallback ของเบราว์เซอร์)
    const regular = candidates.find((c) => c.weight === 400);
    if (regular && regular !== best) await this.loadFace(regular).catch(() => undefined);
    return true;
  }

  /** ไฟล์ฟอนต์ที่น้ำหนักใกล้เคียงที่สุด (ใช้ฝังลง SVG) */
  async fontData(family: string, weight: number): Promise<{ data: ArrayBuffer; mime: string; weight: number } | null> {
    const candidates = this.files.filter((f) => f.family.toLowerCase() === family.toLowerCase());
    if (!candidates.length) return null;
    const best = candidates.reduce((a, b) => (Math.abs(b.weight - weight) < Math.abs(a.weight - weight) ? b : a));
    if (typeof best.source !== 'string') return { data: best.source, mime: 'font/ttf', weight: best.weight };
    const res = await fetch(best.source);
    if (!res.ok) return null;
    return { data: await res.arrayBuffer(), mime: 'font/ttf', weight: best.weight };
  }

  /** รายชื่อฟอนต์ที่โหลดใช้ได้จริง (ใช้ใน preflight) */
  available(): string[] {
    return this.families();
  }
}

export const fonts = new FontManager();
