/** คัดลอกข้อความ (มีทางสำรองสำหรับเบราว์เซอร์ที่ไม่อนุญาต Clipboard API) */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/** อ่านภาพจากคลิปบอร์ด (ต้องได้รับอนุญาตจากเบราว์เซอร์) — คืน null ถ้าไม่มีภาพ */
export async function readClipboardImage(): Promise<File | null> {
  if (!navigator.clipboard?.read) return null;
  const items = await navigator.clipboard.read();
  for (const it of items) {
    const type = it.types.find((t) => t.startsWith('image/'));
    if (type) {
      const blob = await it.getType(type);
      return new File([blob], `clipboard.${type.split('/')[1] ?? 'png'}`, { type });
    }
  }
  return null;
}

/** ไฟล์ภาพจากเหตุการณ์วาง (Ctrl+V) */
export function imagesFromPaste(e: ClipboardEvent): File[] {
  const out: File[] = [];
  for (const it of Array.from(e.clipboardData?.items ?? [])) {
    if (it.kind === 'file' && it.type.startsWith('image/')) {
      const f = it.getAsFile();
      if (f) out.push(f);
    }
  }
  return out;
}
