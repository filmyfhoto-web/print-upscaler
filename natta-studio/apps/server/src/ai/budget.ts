import type { AiUsageSummary } from '@natta/shared';
import type { Db } from '../db';
import type { Config } from '../config';
import { HttpError } from '../http';

/**
 * ระบบจำกัดค่าใช้จ่าย AI
 * - วงเงินรายวันรวม / รายเดือนรวม / รายวันต่อผู้ใช้ (USD)
 * - ตรวจก่อนเรียก AI ทุกครั้ง และบันทึกค่าใช้จ่ายจริงหลังเรียก
 * นับวันตามเวลาประเทศไทย (Asia/Bangkok)
 */
export class AiBudget {
  constructor(private db: Db, private cfg: Config) {}

  claudeCost(inputTokens: number, outputTokens: number): number {
    return (inputTokens * this.cfg.claudeInputUsdPerMTok + outputTokens * this.cfg.claudeOutputUsdPerMTok) / 1e6;
  }

  /** ค่าใช้จ่าย AI จัดเลย์เอาต์ตามผู้ให้บริการ */
  designCost(provider: 'anthropic' | 'openai', inputTokens: number, outputTokens: number): number {
    if (provider === 'openai') return (inputTokens * this.cfg.openaiInputUsdPerMTok + outputTokens * this.cfg.openaiOutputUsdPerMTok) / 1e6;
    return this.claudeCost(inputTokens, outputTokens);
  }

  imageCost(images: number): number {
    return images * this.cfg.imageCostUsd;
  }

  async summary(userId: number): Promise<AiUsageSummary> {
    const r = await this.db.query(
      `SELECT
         COALESCE(SUM(cost_usd) FILTER (WHERE (created_at AT TIME ZONE 'Asia/Bangkok')::date = (now() AT TIME ZONE 'Asia/Bangkok')::date), 0)::float AS today,
         COALESCE(SUM(cost_usd) FILTER (WHERE date_trunc('month', created_at AT TIME ZONE 'Asia/Bangkok') = date_trunc('month', now() AT TIME ZONE 'Asia/Bangkok')), 0)::float AS month,
         COALESCE(SUM(cost_usd) FILTER (WHERE user_id = $1 AND (created_at AT TIME ZONE 'Asia/Bangkok')::date = (now() AT TIME ZONE 'Asia/Bangkok')::date), 0)::float AS mine
       FROM ai_usage WHERE created_at > now() - interval '32 days'`,
      [userId],
    );
    const row = r.rows[0];
    return {
      todayUsd: row.today,
      monthUsd: row.month,
      myTodayUsd: row.mine,
      dailyLimitUsd: this.cfg.aiDailyLimitUsd,
      monthlyLimitUsd: this.cfg.aiMonthlyLimitUsd,
      perUserDailyLimitUsd: this.cfg.aiPerUserDailyLimitUsd,
    };
  }

  /** ตรวจว่าค่าใช้จ่ายที่คาดว่าจะใช้ยังอยู่ในวงเงิน */
  async assertWithin(userId: number, expectedUsd: number): Promise<void> {
    const s = await this.summary(userId);
    if (s.monthUsd + expectedUsd > s.monthlyLimitUsd) {
      throw new HttpError(429, `เกินงบ AI รายเดือน (ใช้ไป $${s.monthUsd.toFixed(2)} จาก $${s.monthlyLimitUsd})`, 'budget');
    }
    if (s.todayUsd + expectedUsd > s.dailyLimitUsd) {
      throw new HttpError(429, `เกินงบ AI รายวันของร้าน (ใช้ไป $${s.todayUsd.toFixed(2)} จาก $${s.dailyLimitUsd})`, 'budget');
    }
    if (s.myTodayUsd + expectedUsd > s.perUserDailyLimitUsd) {
      throw new HttpError(429, `เกินงบ AI รายวันของคุณ (ใช้ไป $${s.myTodayUsd.toFixed(2)} จาก $${s.perUserDailyLimitUsd})`, 'budget');
    }
  }

  async record(e: {
    userId: number;
    provider: string;
    operation: string;
    model: string;
    inputTokens?: number;
    outputTokens?: number;
    images?: number;
    costUsd: number;
    ok: boolean;
    detail?: string;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO ai_usage (user_id, provider, operation, model, input_tokens, output_tokens, images, cost_usd, ok, detail)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [e.userId, e.provider, e.operation, e.model, e.inputTokens ?? 0, e.outputTokens ?? 0, e.images ?? 0, e.costUsd, e.ok, (e.detail ?? '').slice(0, 500)],
    );
  }
}
