import { useEffect, useState } from 'react';
import { api, type AiStatus } from './api';
import { useApp } from '../store/app';

/** สถานะ AI ของเซิร์ฟเวอร์ร้าน (null = ยังไม่เข้าสู่ระบบ/ยังโหลดไม่เสร็จ) — ใช้ตัดสินว่าปุ่มที่ใช้เครดิตกดได้ไหม */
export function useAiStatus(): { status: AiStatus | null; refresh: () => void } {
  const user = useApp((s) => s.user);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!user || !api.loggedIn) {
      setStatus(null);
      return;
    }
    let alive = true;
    api
      .aiStatus()
      .then((s) => alive && setStatus(s))
      .catch(() => alive && setStatus(null));
    return () => {
      alive = false;
    };
  }, [user, n]);
  return { status, refresh: () => setN((x) => x + 1) };
}

/** งบ AI ที่เหลือวันนี้ของผู้ใช้ (USD) */
export function remainingToday(s: AiStatus | null): number | null {
  if (!s) return null;
  const u = s.usage;
  return Math.max(0, Math.min(u.dailyLimitUsd - u.todayUsd, u.perUserDailyLimitUsd - u.myTodayUsd));
}
