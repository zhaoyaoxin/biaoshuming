import { describe, expect, it } from "vitest";
import { enforceIdentitySide, normalizeRequirement, normalizeRequirements } from "./material-policy.js";
import type { Material } from "./types.js";

const base = { source: "analysis" as const, required: true };

describe("material fulfillment policy", () => {
  it.each([
    ["响应函", "商务文件", "generate", "business"],
    ["供应商廉洁承诺书", "承诺文件", "generate", "business"],
    ["服务方案（技术方案、人员配备、设备配置、服务保证及承诺）", "技术文件", "generate", "technical"],
    ["响应文件偏差表", "响应表", "generate", "business"],
    ["法定代表人授权委托书（如有委托）", "商务文件", "generate", "business"],
    ["法定代表人身份证明", "商务文件", "generate", "business"],
    ["营业执照复印件", "资格证明", "upload", "evidence"],
    ["同类项目合同扫描件", "业绩证明", "upload", "evidence"],
    ["信用中国查询截图", "信用证明", "upload", "evidence"],
    ["响应报价明细", "报价", "user_input", "business"]
  ])("classifies %s", (name, category, fulfillment, targetSection) => {
    expect(normalizeRequirement({ ...base, name, category })).toMatchObject({ fulfillment, targetSection });
  });

  it("separates generated authorization text from uploaded identity evidence", () => {
    const items = normalizeRequirements([{ ...base, name: "法定代表人授权委托书", category: "商务文件" }]);
    expect(items).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "法定代表人授权委托书", fulfillment: "generate" }),
      expect.objectContaining({ name: "法定代表人身份证正面（人像面）", fulfillment: "upload" }),
      expect.objectContaining({ name: "法定代表人身份证反面（国徽面）", fulfillment: "upload" }),
      expect.objectContaining({ name: "委托代理人身份证正面（人像面）", fulfillment: "upload" }),
      expect.objectContaining({ name: "委托代理人身份证反面（国徽面）", fulfillment: "upload" })
    ]));
  });

  it("replaces a combined identity upload with two required sides", () => {
    const items = normalizeRequirements([{ ...base, name: "项目负责人身份证复印件", category: "身份证明" }]);
    expect(items.map((item) => item.name)).toEqual(["项目负责人身份证正面（人像面）", "项目负责人身份证反面（国徽面）"]);
  });

  it.each([
    "同类项目业绩合同",
    "实验室资质认证证书",
    "运维人员资格证书",
    "信用中国查询截图",
    "年度审计报告",
    "纳税证明",
    "银行保函",
    "原厂备件供应证明照片"
  ])("allows multiple evidence files by default for %s", (name) => {
    expect(normalizeRequirement({ ...base, name, category: "证明材料" })).toMatchObject({ fulfillment: "upload", allowMultiple: true, minimumCount: 1 });
  });

  it.each(["营业执照", "供应商营业执照副本扫描件", "法定代表人身份证正面（人像面）"])("keeps unique evidence single for %s", (name) => {
    expect(normalizeRequirement({ ...base, name, category: "资格证明" })).toMatchObject({ fulfillment: "upload", allowMultiple: false, minimumCount: 1 });
  });

  it("allows a combined qualification package containing a business license to have multiple files", () => {
    expect(normalizeRequirement({ ...base, name: "资质认定证书（营业执照、设备运维资质等）", category: "资格证明" }))
      .toMatchObject({ fulfillment: "upload", allowMultiple: true, minimumCount: 1 });
  });

  it("preserves an explicit minimum evidence count", () => {
    expect(normalizeRequirement({ ...base, name: "同类项目合同", category: "业绩", minimumCount: 3 })).toMatchObject({ allowMultiple: true, minimumCount: 3 });
  });

  it("blocks an identity image uploaded into the wrong side slot", () => {
    const material = {
      id: "m1", projectId: "p1", userId: "u1", name: "法定代表人身份证正面（人像面）", category: "身份证明附件", source: "analysis",
      attachmentPolicy: "embed_original", status: "processing", createdAt: new Date().toISOString(),
      extraction: { method: "doubao_vision", documentKind: "id_card", status: "completed", text: "签发机关", fields: { idCardSide: "back" }, confidence: 96, pageCount: 1, pageImageKeys: [], warnings: [], routingReason: "图片使用豆包视觉识别" }
    } as Material;
    enforceIdentitySide(material);
    expect(material.extraction?.status).toBe("needs_review");
    expect(material.extraction?.warnings[0]).toContain("此处需要正面");
  });

  it("accepts a correctly matched identity side", () => {
    const material = {
      id: "m2", projectId: "p1", userId: "u1", name: "法定代表人身份证反面（国徽面）", category: "身份证明附件", source: "analysis",
      attachmentPolicy: "embed_original", status: "processing", createdAt: new Date().toISOString(),
      extraction: { method: "doubao_vision", documentKind: "id_card", status: "completed", text: "签发机关", fields: { idCardSide: "back" }, confidence: 96, pageCount: 1, pageImageKeys: [], warnings: [], routingReason: "图片使用豆包视觉识别" }
    } as Material;
    enforceIdentitySide(material);
    expect(material.extraction?.status).toBe("completed");
  });
});
