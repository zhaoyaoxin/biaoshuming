import { describe, expect, it } from "vitest";
import { decideExtraction, textQuality } from "./router.js";

describe("extraction router", () => {
  it("always routes image inputs to Doubao vision", () => {
    expect(decideExtraction("image/png").method).toBe("doubao_vision");
  });

  it("keeps high-quality native PDF text out of OCR", () => {
    const text = "招标文件 投标人须知 技术要求 商务要求 评分办法 投标文件格式 ".repeat(80);
    expect(decideExtraction("application/pdf", text).method).toBe("native_text");
    expect(textQuality(text).score).toBeGreaterThanOrEqual(85);
  });

  it("routes empty or garbled PDFs to page vision", () => {
    expect(decideExtraction("application/pdf", "□□□�").method).toBe("doubao_vision");
  });
});
