import { describe, expect, it } from "vitest";
import { PROMPT_PRESETS, promptsFor } from "../src";

describe("prompt library", () => {
  it("has unique ids and non-empty Thai prompts for every target", () => {
    expect(new Set(PROMPT_PRESETS.map((p) => p.id)).size).toBe(
      PROMPT_PRESETS.length,
    );
    for (const t of ["layout", "edit", "background"] as const)
      expect(promptsFor(t).length).toBeGreaterThan(3);
    for (const p of PROMPT_PRESETS) expect(p.text).toMatch(/[\u0E00-\u0E7F]/);
  });

  it("asks for no text inside generated backgrounds", () => {
    for (const p of promptsFor("background"))
      expect(p.text).toContain("ไม่มีตัวอักษร");
  });

  it("puts the shop's own prompts first", () => {
    const mine = {
      id: "my-1",
      target: "layout" as const,
      group: "ของร้าน",
      label: "ของร้าน",
      text: "ทดสอบ",
    };
    expect(promptsFor("layout", [mine])[0]).toBe(mine);
    expect(promptsFor("edit", [mine]).includes(mine)).toBe(false);
  });
});
