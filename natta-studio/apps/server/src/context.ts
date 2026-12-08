import type { RequestHandler } from 'express';
import type { Config } from './config';
import type { Db } from './db';
import type { DesignAi } from './ai/claude';
import type { ImageProvider } from './ai/image-provider';
import type { AiBudget } from './ai/budget';

export interface AppContext {
  cfg: Config;
  db: Db;
  auth: RequestHandler;
  ai: DesignAi | null;
  images: ImageProvider | null;
  budget: AiBudget;
  audit(userId: number | null, action: string, target?: string): Promise<void>;
  /** โหลด API Key/ผู้ให้บริการจากฐานข้อมูล (ที่ผู้ดูแลตั้งในแอป) + Environment แล้วสร้าง AI ใหม่ */
  reloadAi(): Promise<void>;
}
