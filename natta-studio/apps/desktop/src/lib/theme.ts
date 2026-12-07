/** ธีมหน้าจอโปรแกรม (Light / Dark Studio) — เก็บในเครื่อง ไม่เปลี่ยนสีงานออกแบบ */
export type Theme = 'light' | 'dark';
const KEY = 'natta.theme';
export function getTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}
export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* ไม่มี localStorage ก็ใช้ได้ในรอบนี้ */
  }
  window.dispatchEvent(new CustomEvent('natta-theme', { detail: t }));
}
