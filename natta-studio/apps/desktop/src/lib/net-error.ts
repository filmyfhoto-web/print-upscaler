/**
 * ข้อความเมื่อ fetch ไปเซิร์ฟเวอร์ล้มเหลว (เบราว์เซอร์ไม่บอกสาเหตุ)
 * reachable = ลองเรียกแบบ no-cors แล้วเซิร์ฟเวอร์ตอบ → แปลว่าเซิร์ฟเวอร์ทำงานอยู่ แต่ CORS ไม่อนุญาต origin ของหน้าเว็บนี้
 */
export function connectionErrorMessage(baseUrl: string, reachable: boolean, origin: string | null): string {
  if (reachable && origin && /^https?:\/\//.test(origin)) {
    return `เซิร์ฟเวอร์ (${baseUrl}) ทำงานอยู่ แต่ยังไม่อนุญาตหน้าเว็บนี้ — ให้ใส่ ${origin} ในค่า CORS_ORIGINS ของเซิร์ฟเวอร์ (Render → natta-studio-api → Environment) แล้วบันทึก`;
  }
  return `เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (${baseUrl}) กรุณาตรวจสอบอินเทอร์เน็ตหรือที่อยู่เซิร์ฟเวอร์ — ถ้าเพิ่ง Deploy หรือแก้ Environment ให้รอ 1–2 นาทีแล้วลองใหม่`;
}

/** เซิร์ฟเวอร์ตอบหรือไม่ (ไม่สน CORS) */
export async function serverReachable(baseUrl: string): Promise<boolean> {
  try {
    await fetch(`${baseUrl}/api/health`, { mode: 'no-cors', cache: 'no-store' });
    return true;
  } catch {
    return false;
  }
}
