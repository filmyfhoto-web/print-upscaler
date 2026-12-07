/**
 * Thai Typography helpers
 * ตรวจสระ/วรรณยุกต์ลอย จัดลำดับอักขระให้เป็นมาตรฐาน และตัดคำไทยสำหรับขึ้นบรรทัดใหม่
 */

const isConsonant = (cp: number) => cp >= 0x0e01 && cp <= 0x0e2e;
const isUpperVowel = (cp: number) => cp === 0x0e31 || (cp >= 0x0e34 && cp <= 0x0e37) || cp === 0x0e47;
const isLowerVowel = (cp: number) => cp >= 0x0e38 && cp <= 0x0e3a;
const isTone = (cp: number) => cp >= 0x0e48 && cp <= 0x0e4b;
const isOtherAbove = (cp: number) => cp === 0x0e4c || cp === 0x0e4d || cp === 0x0e4e;

/** อักขระที่ต้องเกาะกับพยัญชนะ (สระบน/ล่าง วรรณยุกต์ ทัณฑฆาต ฯลฯ) */
export function isThaiCombining(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return isUpperVowel(cp) || isLowerVowel(cp) || isTone(cp) || isOtherAbove(cp);
}

export function containsThai(text: string): boolean {
  return /[฀-๿]/.test(text);
}

/**
 * หาตำแหน่งสระ/วรรณยุกต์ที่ลอย (ไม่มีพยัญชนะนำหน้า) หรือซ้อนผิดกฎ
 * คืนค่า index ของอักขระที่มีปัญหา
 */
export function findOrphanMarks(text: string): number[] {
  const bad: number[] = [];
  const chars = [...text];
  let base = false; // อยู่หลังพยัญชนะหรือไม่
  let marks: number[] = [];
  chars.forEach((ch, i) => {
    const cp = ch.codePointAt(0) ?? 0;
    if (isThaiCombining(ch)) {
      if (!base) {
        bad.push(i);
        return;
      }
      const tones = marks.filter(isTone).length + (isTone(cp) ? 1 : 0);
      const uppers = marks.filter(isUpperVowel).length + (isUpperVowel(cp) ? 1 : 0);
      const lowers = marks.filter(isLowerVowel).length + (isLowerVowel(cp) ? 1 : 0);
      if (tones > 1 || uppers > 1 || lowers > 1 || marks.length >= 3) bad.push(i);
      marks.push(cp);
    } else {
      base = isConsonant(cp);
      marks = [];
    }
  });
  return bad;
}

/**
 * จัดลำดับอักขระไทยให้เป็นมาตรฐาน (ไม่เปลี่ยนความหมาย)
 * - นิคหิต + สระอา (ํา) → สระอำ (ำ)
 * - วรรณยุกต์ที่พิมพ์ก่อนสระบน/สระล่าง → สลับให้สระมาก่อน
 * - ตัดวรรณยุกต์/สระที่พิมพ์ซ้ำติดกัน
 */
export function normalizeThai(text: string): string {
  let s = text.replace(/ํา/g, 'ำ');
  // tone + upper/lower vowel → vowel + tone
  s = s.replace(/([่-๋])([ัิ-ื็ุ-ฺ])/g, '$2$1');
  // ซ้ำติดกัน
  s = s.replace(/([ัิ-ฺ็-๎])\1+/g, '$1');
  return s;
}

/** แยกเป็นหน่วยที่มนุษย์มองเห็น (พยัญชนะ+สระ+วรรณยุกต์ = 1 หน่วย) */
export function thaiGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter('th', { granularity: 'grapheme' });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return [...text];
}

/** ตัดคำภาษาไทยด้วย Intl.Segmenter (ICU dictionary) */
export function thaiWords(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter('th', { granularity: 'word' });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return text.split(/(\s+)/);
}

/**
 * แบ่งบรรทัดข้อความไทยโดยไม่ตัดกลางคำ
 * @param maxGraphemes จำนวนตัวอักษร (หน่วยที่มองเห็น) สูงสุดต่อบรรทัด
 */
export function breakThaiLines(text: string, maxGraphemes: number): string {
  if (maxGraphemes < 1) return text;
  return text
    .split('\n')
    .map((para) => {
      const words = thaiWords(para);
      const lines: string[] = [];
      let line = '';
      let len = 0;
      for (const w of words) {
        const wl = thaiGraphemes(w).length;
        if (len + wl > maxGraphemes && line.trim()) {
          lines.push(line.trimEnd());
          line = w.trimStart();
          len = thaiGraphemes(line).length;
        } else {
          line += w;
          len += wl;
        }
      }
      if (line) lines.push(line.trimEnd());
      return lines.join('\n');
    })
    .join('\n');
}

/**
 * เทียบข้อความสองชุดแบบตัวอักษรต่อตัวอักษร
 * คืนรายการตำแหน่งที่ต่างกัน (ใช้ตรวจว่า AI/ระบบไม่แก้ข้อความลูกค้า)
 */
export function diffExact(original: string, actual: string): { equal: boolean; firstDiffAt: number } {
  if (original === actual) return { equal: true, firstDiffAt: -1 };
  const a = [...original];
  const b = [...actual];
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return { equal: false, firstDiffAt: i };
  return { equal: false, firstDiffAt: n };
}

/** ฟอนต์ไทยที่มากับโปรแกรม (Google Fonts, SIL Open Font License) */
export const BUNDLED_THAI_FONTS = [
  'Sarabun',
  'Prompt',
  'Kanit',
  'Krub',
  'Mitr',
  'Chakra Petch',
  'Bai Jamjuree',
  'Charm',
  'Pridi',
  'Taviraj',
] as const;
