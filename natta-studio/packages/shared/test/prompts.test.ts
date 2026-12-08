import { describe, expect, it } from "vitest";
import { AI_SIGN_PROMPT_MAX, PROMPT_PRESETS, applyPrompt, exportPromptsFile, mergeCustomPrompts, mergeRequiredText, parseCustomPrompts, parsePromptsFile, promptsFor, searchPrompts } from "../src";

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

describe("prompt library v2", () => {
  it("covers the shop's common job types and keeps prompts free of customer data", () => {
    const layout = promptsFor("layout");
    expect(layout.length).toBeGreaterThanOrEqual(70);
    const groups = new Set(layout.map((p) => p.group));
    for (const g of ["ร้านค้า/ธุรกิจ", "โปรโมชัน", "แสดงความยินดี", "ไว้อาลัย/งานศพ", "งานบุญ/ศาสนา", "งานครอบครัว", "เทศกาล", "หน่วยงาน/โรงเรียน", "สิ่งพิมพ์ขนาดเล็ก", "โรลอัพ/ฉากงาน"])
      expect(groups.has(g)).toBe(true);
    for (const label of ["ริบบิ้นพวงหรีด", "ทอดกฐิน", "นามบัตร", "กำหนดการสวดอภิธรรม", "ป้ายหาเสียงเลือกตั้ง"])
      expect(layout.some((p) => p.label === label)).toBe(true);
    // ไม่มีเบอร์โทร/ชื่อจริงในพร้อมท์ — ข้อมูลลูกค้าต้องกรอกในช่องเท่านั้น
    for (const p of PROMPT_PRESETS) {
      expect(p.text).not.toMatch(/\d{2,3}-\d{3}-\d{4}/);
      expect(p.text.length).toBeLessThanOrEqual(AI_SIGN_PROMPT_MAX);
    }
    expect(layout.filter((p) => p.featured).length).toBeGreaterThanOrEqual(6);
    expect(layout.filter((p) => p.fields?.length).length).toBeGreaterThan(60);
  });

  it("search matches label, group, text and fields with every word", () => {
    const all = promptsFor("layout");
    expect(searchPrompts(all, "กฐิน").map((p) => p.label)).toContain("ทอดกฐิน");
    expect(searchPrompts(all, "ไว้อาลัย").length).toBeGreaterThan(3);
    expect(searchPrompts(all, "เบอร์โทร ร้านกาแฟ").map((p) => p.label)).toEqual(["ร้านกาแฟ / คาเฟ่"]);
    expect(searchPrompts(all, "   ")).toBe(all);
    expect(searchPrompts(all, "zzzzไม่มี")).toEqual([]);
  });

  it("applyPrompt turns filled fields into exact required texts, skipping blanks and duplicates", () => {
    const p = { text: " ป้ายร้านกาแฟ ", fields: ["ชื่อร้าน", "เมนู", "เบอร์โทร"] };
    const r = applyPrompt(p, { ชื่อร้าน: "  บ้านกาแฟ ", เมนู: "ลาเต้ 55.-\n\nมอคค่า 60.-", เบอร์โทร: "" });
    expect(r).toEqual({ text: "ป้ายร้านกาแฟ", required: ["บ้านกาแฟ", "ลาเต้ 55.-", "มอคค่า 60.-"] });
    expect(applyPrompt({ text: "x" }).required).toEqual([]);
    expect(mergeRequiredText("บ้านกาแฟ\n", ["บ้านกาแฟ", "โทร 081"])).toBe("บ้านกาแฟ\nโทร 081");
  });

  it("validates custom prompts and round-trips the share file", () => {
    const good = { id: "my-1", target: "layout", group: "ของร้าน", label: "ป้ายประจำ", text: "ป้ายร้านเรา", fields: ["ชื่อร้าน"] };
    const parsed = parseCustomPrompts([good, { ...good }, { id: "x", target: "nope", group: "a", label: "b", text: "c" }, null, "junk"]);
    expect(parsed).toEqual([good]);
    expect(parseCustomPrompts("nope")).toEqual([]);
    const file = exportPromptsFile(parsed);
    expect(parsePromptsFile(file)).toEqual({ ok: true, prompts: parsed });
    expect(parsePromptsFile("{")).toMatchObject({ ok: false });
    expect(parsePromptsFile('{"kind":"other","prompts":[]}')).toMatchObject({ ok: false });
    expect(parsePromptsFile('{"kind":"natta-prompts","prompts":[{"id":1}]}')).toMatchObject({ ok: false });
  });

  it("merging an imported file replaces same ids and adds new ones first", () => {
    const a = { id: "a", target: "layout" as const, group: "g", label: "A", text: "1" };
    const b = { id: "b", target: "edit" as const, group: "g", label: "B", text: "2" };
    const a2 = { ...a, text: "ใหม่" };
    const c = { id: "c", target: "background" as const, group: "g", label: "C", text: "3" };
    const r = mergeCustomPrompts([a, b], [a2, c]);
    expect(r.added).toBe(1);
    expect(r.replaced).toBe(1);
    expect(r.list.map((p) => `${p.id}:${p.text}`)).toEqual(["a:ใหม่", "c:3", "b:2"]);
  });
});
