/**
 * ตรวจสอบไฟล์อัปโหลด จาก "เนื้อไฟล์จริง" (magic bytes) ไม่เชื่อนามสกุลหรือ MIME ที่ส่งมา
 */

export type DetectedType =
  | { kind: 'image'; mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/tiff' | 'image/svg+xml' }
  | { kind: 'font'; mime: 'font/ttf' | 'font/otf' | 'font/woff' | 'font/woff2' }
  | { kind: 'icc'; mime: 'application/vnd.iccprofile' }
  | { kind: 'project'; mime: 'application/json' };

const startsWith = (b: Buffer, sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v);

export function detectFileType(b: Buffer): DetectedType | null {
  if (b.length < 12) return null;
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'image', mime: 'image/png' };
  if (startsWith(b, [0xff, 0xd8, 0xff])) return { kind: 'image', mime: 'image/jpeg' };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { kind: 'image', mime: 'image/webp' };
  if (startsWith(b, [0x49, 0x49, 0x2a, 0x00]) || startsWith(b, [0x4d, 0x4d, 0x00, 0x2a])) return { kind: 'image', mime: 'image/tiff' };
  if (startsWith(b, [0x00, 0x01, 0x00, 0x00]) || b.toString('ascii', 0, 4) === 'true') return { kind: 'font', mime: 'font/ttf' };
  if (b.toString('ascii', 0, 4) === 'OTTO') return { kind: 'font', mime: 'font/otf' };
  if (b.toString('ascii', 0, 4) === 'wOFF') return { kind: 'font', mime: 'font/woff' };
  if (b.toString('ascii', 0, 4) === 'wOF2') return { kind: 'font', mime: 'font/woff2' };
  if (b.length > 40 && b.toString('ascii', 36, 40) === 'acsp') return { kind: 'icc', mime: 'application/vnd.iccprofile' };
  const head = b.toString('utf8', 0, Math.min(b.length, 1024)).trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return { kind: 'image', mime: 'image/svg+xml' };
  if (head.startsWith('{')) return { kind: 'project', mime: 'application/json' };
  return null;
}

/**
 * ตรวจ SVG ว่าไม่มีโค้ดอันตราย (script, event handler, ลิงก์ภายนอก)
 * ใช้วิธีปฏิเสธ (reject) แทนการแก้ไข เพื่อความปลอดภัย
 */
export function assertSafeSvg(b: Buffer): void {
  const s = b.toString('utf8');
  const bad: Array<[RegExp, string]> = [
    [/<script[\s>]/i, 'script'],
    [/\son[a-z]+\s*=/i, 'event handler'],
    [/javascript:/i, 'javascript: URL'],
    [/<foreignObject[\s>]/i, 'foreignObject'],
    [/<!ENTITY/i, 'XML entity'],
    [/(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/|file:)/i, 'ลิงก์ภายนอก'],
    [/<iframe|<embed|<object/i, 'embedded content'],
  ];
  for (const [re, name] of bad) {
    if (re.test(s)) throw new Error(`ไฟล์ SVG มีเนื้อหาที่ไม่อนุญาต (${name})`);
  }
}

export interface FontInfo {
  family: string;
  subfamily: string;
  fullName: string;
  /** OS/2 fsType: สิทธิ์การฝังฟอนต์ */
  embedding: 'installable' | 'restricted' | 'preview-print' | 'editable' | 'unknown';
  supportsThai: boolean;
}

/** อ่านชื่อฟอนต์และสิทธิ์การใช้งานจากตาราง name / OS/2 ของ TTF/OTF */
export function parseFont(b: Buffer): FontInfo {
  const sig = b.readUInt32BE(0);
  if (sig !== 0x00010000 && sig !== 0x4f54544f && sig !== 0x74727565) {
    throw new Error('รองรับเฉพาะฟอนต์ TTF และ OTF');
  }
  const numTables = b.readUInt16BE(4);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > b.length) throw new Error('ไฟล์ฟอนต์เสียหาย');
    tables.set(b.toString('ascii', rec, rec + 4), { offset: b.readUInt32BE(rec + 8), length: b.readUInt32BE(rec + 12) });
  }
  const nameT = tables.get('name');
  if (!nameT) throw new Error('ไฟล์ฟอนต์ไม่มีตารางชื่อ (name)');
  const names: Record<number, string> = {};
  const count = b.readUInt16BE(nameT.offset + 2);
  const strOff = nameT.offset + b.readUInt16BE(nameT.offset + 4);
  for (let i = 0; i < count; i++) {
    const r = nameT.offset + 6 + i * 12;
    const platform = b.readUInt16BE(r);
    const encoding = b.readUInt16BE(r + 2);
    const lang = b.readUInt16BE(r + 4);
    const nameId = b.readUInt16BE(r + 6);
    const len = b.readUInt16BE(r + 8);
    const off = b.readUInt16BE(r + 10);
    const raw = b.subarray(strOff + off, strOff + off + len);
    let str: string;
    if (platform === 3 || platform === 0) {
      // UTF-16BE
      const swapped = Buffer.alloc(raw.length);
      for (let j = 0; j + 1 < raw.length; j += 2) {
        swapped[j] = raw[j + 1]!;
        swapped[j + 1] = raw[j]!;
      }
      str = swapped.toString('utf16le');
    } else if (platform === 1 && encoding === 0) {
      str = raw.toString('latin1');
    } else continue;
    // ให้ความสำคัญกับภาษาอังกฤษ (0x409) หรือ Mac English (0)
    const preferred = (platform === 3 && lang === 0x409) || (platform === 1 && lang === 0);
    if (!names[nameId] || preferred) names[nameId] = str;
  }
  let embedding: FontInfo['embedding'] = 'unknown';
  let supportsThai = false;
  const os2 = tables.get('OS/2');
  if (os2 && os2.length >= 46) {
    const fsType = b.readUInt16BE(os2.offset + 8);
    if (fsType & 0x0002) embedding = 'restricted';
    else if (fsType & 0x0004) embedding = 'preview-print';
    else if (fsType & 0x0008) embedding = 'editable';
    else embedding = 'installable';
    // ulUnicodeRange1 bit 24 = Thai
    const range1 = b.readUInt32BE(os2.offset + 42);
    supportsThai = (range1 & (1 << 24)) !== 0;
  }
  const family = names[16] || names[1] || '';
  if (!family) throw new Error('ไม่พบชื่อฟอนต์ในไฟล์');
  return {
    family: family.trim(),
    subfamily: (names[17] || names[2] || 'Regular').trim(),
    fullName: (names[4] || family).trim(),
    embedding,
    supportsThai,
  };
}

/** น้ำหนักฟอนต์โดยประมาณจากชื่อ subfamily */
export function weightFromSubfamily(sub: string): number {
  const s = sub.toLowerCase();
  if (/thin|hairline/.test(s)) return 100;
  if (/extra ?light|ultra ?light/.test(s)) return 200;
  if (/light/.test(s)) return 300;
  if (/medium/.test(s)) return 500;
  if (/semi ?bold|demi ?bold/.test(s)) return 600;
  if (/extra ?bold|ultra ?bold/.test(s)) return 800;
  if (/black|heavy/.test(s)) return 900;
  if (/bold/.test(s)) return 700;
  return 400;
}
