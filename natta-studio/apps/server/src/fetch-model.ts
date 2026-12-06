// ดาวน์โหลดโมเดลตัดฉาก (MODNet) ล่วงหน้าตอน build — ถ้าล้มเหลวจะดาวน์โหลดตอนใช้งานครั้งแรกแทน
import { ensureMattingModel, MODNET_MODEL } from '@natta/engine';

ensureMattingModel()
  .then((p) => console.log(`[natta] โมเดลตัดฉากพร้อม: ${p}`))
  .catch((e) => console.warn(`[natta] ยังดาวน์โหลดโมเดลตัดฉากไม่ได้ (${MODNET_MODEL.name}): ${e instanceof Error ? e.message : e} — จะลองใหม่ตอนใช้งาน`));
