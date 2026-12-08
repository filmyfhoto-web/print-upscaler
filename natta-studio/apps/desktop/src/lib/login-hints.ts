/** คำเตือนตอนพิมพ์ชื่อผู้ใช้/รหัสผ่าน — สาเหตุที่พบบ่อยของ "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" */
const THAI = /[฀-๿]/;

export function loginHints(username: string, password: string, capsLock: boolean): string[] {
  const out: string[] = [];
  if (THAI.test(username) || THAI.test(password)) out.push('มีตัวอักษรภาษาไทยในชื่อผู้ใช้หรือรหัสผ่าน — แป้นพิมพ์อาจยังเป็นภาษาไทยอยู่ (กดเปลี่ยนภาษาเป็น ABC/อังกฤษ แล้วพิมพ์ใหม่)');
  if (capsLock) out.push('Caps Lock เปิดอยู่ — ตัวพิมพ์ใหญ่/เล็กในรหัสผ่านต้องตรงกัน');
  if (password !== password.trim()) out.push('รหัสผ่านมีช่องว่างที่ต้นหรือท้าย — ตรวจว่าไม่ได้เว้นวรรคเกินมา');
  return out;
}
