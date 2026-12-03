import type { Config } from '../config';
import { ClaudeDesignAi, type DesignAi } from './claude';
import { OpenAiDesignAi } from './openai-design';

/**
 * เลือกผู้ให้บริการ AI จัดเลย์เอาต์จากค่าตั้ง
 * LAYOUT_PROVIDER=claude|openai|none (ถ้าไม่ระบุ: มี ANTHROPIC_API_KEY → Claude, ไม่งั้นมี OPENAI_API_KEY → GPT)
 */
export function createDesignAi(cfg: Config): DesignAi | null {
  if (cfg.layoutProvider === 'claude' && cfg.anthropicApiKey) return new ClaudeDesignAi(cfg.anthropicApiKey, cfg.claudeModel);
  if (cfg.layoutProvider === 'openai' && cfg.openaiApiKey) return new OpenAiDesignAi(cfg.openaiApiKey, cfg.openaiLayoutModel);
  return null;
}
