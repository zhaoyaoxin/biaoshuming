import { rm } from "node:fs/promises";
import path from "node:path";
import mammoth from "mammoth";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { Material, Project, User } from "../types.js";
import { derivedKey, readStorage, resolveStorageKey, saveDerived } from "../storage.js";
import { blankMissingRequirementSections } from "../draft-policy.js";
import { assembleBidDocx, isStandaloneDocumentTitle, sanitizeDraftMarkdown } from "./assembler.js";

describe("assembleBidDocx", () => {
  it("keeps a missing user-provided title and removes all generated body content", () => {
    const markdown = "# 商务标\n\n## 投标报价表\n\n投标报价：12.94 万元\n\n[[待补充:税率]]\n\n## 商务偏差表\n\n无偏差";
    expect(blankMissingRequirementSections(markdown, ["投标报价表"])).toBe("# 商务标\n\n## 投标报价表\n## 商务偏差表\n\n无偏差");
  });

  it("removes internal sources and standalone technical reference sections", () => {
    const markdown = "# 技术标\n\n## 二、编制依据与标准规范\n\n《某标准》\n[SOURCE: https://example.com/standard]\n\n## 三、运维方案\n\n按要求执行。[EVIDENCE:技术资料]";
    const clean = sanitizeDraftMarkdown(markdown, "technical");
    expect(clean).toContain("## 三、运维方案");
    expect(clean).not.toContain("编制依据与标准规范");
    expect(clean).not.toContain("example.com");
    expect(clean).not.toContain("EVIDENCE");
    expect(isStandaloneDocumentTitle("（九）承诺书")).toBe(true);
    expect(isStandaloneDocumentTitle("2、法人代表授权委托书")).toBe(true);
    expect(isStandaloneDocumentTitle("法定代表人身份证明书")).toBe(true);
    expect(isStandaloneDocumentTitle("服务承诺及优惠条件")).toBe(false);
  });

  it("creates a DOCX and embeds original evidence images", async () => {
    const userId = "test-user"; const projectId = "test-docx";
    const imageKey = derivedKey(userId, projectId, "license", "page-0001.png");
    await saveDerived(imageKey, await sharp({ create: { width: 500, height: 700, channels: 3, background: "white" } }).png().toBuffer());
    const now = new Date().toISOString();
    const draftBase = { outline: ["一", "二", "三"], disclaimer: "必须人工复核", provider: "deepseek" as const, model: "test", generatedAt: now, review: { verdict: "pass" as const, issues: [], checkedAt: now } };
    const businessDraft = { ...draftBase, draftMarkdown: "# 商务标\n\n## 承诺书\n\n这是 **加粗内容**。\n\n| 项目 | 响应 |\n| --- | --- |\n| 图片 | 已上传 |" };
    const technicalDraft = { ...draftBase, draftMarkdown: "# 技术标\n\n## 二、编制依据与标准规范\n\n《某标准》\n[SOURCE: https://example.com/standard]\n\n## 三、运维方案\n\n按项目要求执行。" };
    const project = { id: projectId, userId, name: "DOCX验收项目", purpose: "测试", status: "preparing", research: [], businessDraft, technicalDraft, createdAt: now, updatedAt: now } as Project;
    const user = { id: userId, name: "测试", email: "test@example.com", passwordHash: "x", credits: 1, createdAt: now, company: { companyName: "测试公司", creditCode: "123456789", legalRepresentative: "测试", address: "测试地址", summary: "测试公司基本情况介绍", contact: "测试", phone: "123456789" } } as User;
    const materials = [{ id: "m1", projectId, userId, name: "营业执照", category: "企业资质", source: "analysis", fileName: "license.png", mimeType: "image/png", storageKey: imageKey, attachmentPolicy: "embed_original", status: "processing", createdAt: now }] as Material[];

    const output = await assembleBidDocx(project, user, materials);
    const buffer = await readStorage(output.storageKey);
    expect(buffer.subarray(0, 2).toString()).toBe("PK");
    expect(buffer.toString("latin1")).toContain("word/media/");
    const html = await mammoth.convertToHtml({ buffer });
    expect(html.value).toContain("<strong>加粗内容</strong>");
    expect(html.value).toContain("<table>");
    expect(html.value).not.toContain("**");
    expect(html.value).not.toContain("用户上传原图");
    expect(html.value).not.toContain("编制依据与标准规范");
    expect(html.value).not.toContain("example.com");
    await rm(path.dirname(path.dirname(path.dirname(resolveStorageKey(imageKey)))), { recursive: true, force: true });
  });
});
