import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

/** ห่อ async handler ให้ส่ง error ไปที่ error middleware */
export const ah =
  <R extends Request>(fn: (req: R, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: R, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof ZodError) {
    const i = err.issues[0];
    res.status(400).json({ error: `ข้อมูลไม่ถูกต้อง: ${i?.path.join('.')} ${i?.message}` });
    return;
  }
  const e = err as { type?: string; code?: string; status?: number; message?: string };
  if (e?.type === 'entity.too.large' || e?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'ไฟล์หรือข้อมูลใหญ่เกินกำหนด' });
    return;
  }
  if (e?.code === '23505') {
    res.status(409).json({ error: 'ข้อมูลซ้ำกับที่มีอยู่แล้ว' });
    return;
  }
  console.error('[natta] error:', err);
  res.status(500).json({ error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
}
