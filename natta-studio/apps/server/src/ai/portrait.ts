import { estimateHeadBox, outfitProtectLine, protectWeight, type HeadBox } from '@natta/shared';
import { personMatte, rowKeepMask, type RawRgb } from '@natta/engine';

/**
 * พื้นที่ที่ต้องคงพิกเซลเดิมเมื่อเปลี่ยนชุด: ทุกแถวเหนือแนวคอ (ศีรษะ ใบหน้า ผม และฉากข้างศีรษะ)
 * ใช้โมเดลตัดคน (MODNet ในเครื่อง) หารูปร่าง แล้วประมาณตำแหน่งศีรษะ — คืน null ถ้าหาไม่เจอ
 */
export async function outfitKeepMask(img: RawRgb, matte?: Buffer): Promise<{ mask: Uint8Array; head: HeadBox } | null> {
  const m = matte ?? (await personMatte(img.data, img.width, img.height));
  return keepMaskFromMatte(m, img.width, img.height);
}

export function keepMaskFromMatte(matte: ArrayLike<number>, width: number, height: number): { mask: Uint8Array; head: HeadBox } | null {
  const head = estimateHeadBox(matte, width, height);
  // ศีรษะต้องมีขนาดสมเหตุสมผล และต้องมีลำตัวใต้คอให้เปลี่ยนชุด
  if (!head || head.width < width * 0.06 || head.width > width * 0.95) return null;
  const line = outfitProtectLine(head, height);
  if (line.neck >= height - Math.max(8, height * 0.05)) return null;
  return { mask: rowKeepMask(width, height, (y) => protectWeight(y, line)), head };
}
