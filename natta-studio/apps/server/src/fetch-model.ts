// ดาวน์โหลดโมเดล AI ที่รันในเครื่องล่วงหน้าตอน build — ถ้าล้มเหลวจะดาวน์โหลดตอนใช้งานครั้งแรกแทน
import { ensureModel, ESRGAN_MODEL, MODNET_MODEL } from '@natta/engine';

for (const spec of [MODNET_MODEL, ESRGAN_MODEL]) {
  ensureModel(spec)
    .then((p) => console.log(`[natta] โมเดลพร้อม (${spec.name}): ${p}`))
    .catch((e) => console.warn(`[natta] ยังดาวน์โหลดโมเดลไม่ได้ (${spec.name}): ${e instanceof Error ? e.message : e} — จะลองใหม่ตอนใช้งาน`));
}
