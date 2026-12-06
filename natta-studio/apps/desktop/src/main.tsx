import { createRoot } from 'react-dom/client';
import { applyTheme, getTheme } from './lib/theme';
import { setFilterBackend, Canvas2dFilterBackend } from 'fabric';
import { App } from './App';
import { useApp } from './store/app';
import './editor/NattaText';
import './styles.css';

// ใช้ตัวกรองภาพแบบ Canvas2D (ทำงานกับภาพความละเอียดสูงได้ ไม่ติดขีดจำกัดขนาด texture ของ WebGL)
setFilterBackend(new Canvas2dFilterBackend());

// หมายเหตุ: ไม่ใช้ StrictMode เพราะแคนวาส Fabric ผูกกับ DOM element และต้องติดตั้งเพียงครั้งเดียว
applyTheme(getTheme());
createRoot(document.getElementById('root')!).render(<App />);

// สำหรับการทดสอบอัตโนมัติ (เฉพาะโหมดพัฒนา)
if (import.meta.env.DEV) (window as unknown as { __nattaApp: unknown }).__nattaApp = useApp;
