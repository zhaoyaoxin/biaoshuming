import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import mammoth from "mammoth";
import pdfParse from "pdf-parse";
import type { DocumentKind, ExtractionResult } from "../types.js";
import { createVisionProvider, type VisionPageResult } from "../llm/vision-provider.js";
import { derivedKey, readStorage, resolveStorageKey, saveDerived } from "../storage.js";
import { decideExtraction, isImageMime } from "./router.js";

const execFileAsync = promisify(execFile);

export interface ExtractAssetInput {
  userId: string;
  projectId: string;
  groupId: string;
  storageKey: string;
  mimeType: string;
  fileName: string;
  manualText?: string;
  preservePdfPages?: boolean;
  onEvent?: (code: string, message: string, level?: "info" | "warning" | "error") => void;
}

function inferDocumentKind(fileName: string, text: string): DocumentKind {
  const sample = `${fileName} ${text.slice(0, 3000)}`;
  if (/招标|采购文件|投标人须知|评标办法/.test(sample)) return "tender";
  if (/营业执照|统一社会信用代码/.test(sample)) return "business_license";
  if (/身份证|公民身份号码|签发机关|有效期限/.test(sample)) return "id_card";
  if (/合同|协议|业绩/.test(sample)) return "contract_performance";
  if (/信用中国|政府采购网|失信被执行人|信用查询/.test(sample)) return "credit_screenshot";
  if (/证书|资质|认证/.test(sample)) return "certificate";
  if (/公司简介|企业概况/.test(sample)) return "company_profile";
  if (/政策|标准|规范|技术白皮书/.test(sample)) return "technical_reference";
  return "unknown";
}

async function nativeText(buffer: Buffer, mimeType: string) {
  if (mimeType === "application/pdf") return (await pdfParse(buffer)).text;
  if (mimeType.includes("wordprocessingml")) return (await mammoth.extractRawText({ buffer })).value;
  if (mimeType.startsWith("text/")) return buffer.toString("utf8");
  return "";
}

async function rasterize(input: ExtractAssetInput) {
  const workDir = await mkdtemp(path.join(tmpdir(), "biaoshu-raster-"));
  try {
    let pdfPath = resolveStorageKey(input.storageKey);
    if (input.mimeType.includes("wordprocessingml")) {
      input.onEvent?.("render_docx", "DOCX 原生文本不足，正在渲染为 PDF 以检查扫描页。", "warning");
      await execFileAsync(process.env.SOFFICE_PATH ?? "soffice", ["--headless", "--convert-to", "pdf", "--outdir", workDir, pdfPath], { timeout: 120_000 });
      const pdf = (await readdir(workDir)).find((name) => name.toLowerCase().endsWith(".pdf"));
      if (!pdf) throw new Error("DOCX 渲染未生成 PDF");
      pdfPath = path.join(workDir, pdf);
    }
    const prefix = path.join(workDir, "page");
    await execFileAsync(process.env.PDFTOPPM_PATH ?? "pdftoppm", ["-png", "-r", "160", pdfPath, prefix], { timeout: 180_000, maxBuffer: 2_000_000 });
    const pages = (await readdir(workDir)).filter((name) => /^page-\d+\.png$/i.test(name)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!pages.length) throw new Error("PDF 未能渲染出页面图像");
    const keys: string[] = [];
    for (let index = 0; index < pages.length; index += 1) {
      const key = derivedKey(input.userId, input.projectId, input.groupId, `page-${String(index + 1).padStart(4, "0")}.png`);
      await saveDerived(key, await readFile(path.join(workDir, pages[index])));
      keys.push(key);
    }
    return keys;
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

function mergePageResults(results: VisionPageResult[]) {
  const warnings: string[] = [];
  const fields: Record<string, string> = {};
  const kindCounts = new Map<DocumentKind, number>();
  for (const result of results) {
    kindCounts.set(result.documentKind, (kindCounts.get(result.documentKind) ?? 0) + 1);
    warnings.push(...result.warnings);
    if (!result.quality.legible) warnings.push("存在不可辨识页面");
    if (result.quality.cropped) warnings.push("页面疑似裁切不完整");
    if (result.quality.blurred) warnings.push("页面存在模糊区域");
    for (const [key, value] of Object.entries(result.fields)) {
      if (fields[key] && fields[key] !== value) warnings.push(`字段“${key}”在不同页面出现冲突，需人工确认`);
      else if (value) fields[key] = value;
    }
  }
  const documentKind = [...kindCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "unknown";
  const confidence = Math.round(results.reduce((sum, item) => sum + item.confidence, 0) / Math.max(1, results.length));
  return { documentKind, fields, warnings: [...new Set(warnings)], confidence, text: results.map((item, index) => `[第 ${index + 1} 页]\n${item.rawText}`).join("\n\n") };
}

export async function extractAsset(input: ExtractAssetInput): Promise<ExtractionResult> {
  const buffer = await readStorage(input.storageKey);
  input.onEvent?.("native_probe", "正在尝试提取原生文本并评估识别质量。", "info");
  let extracted = "";
  const nativeWarnings: string[] = [];
  try {
    extracted = await nativeText(buffer, input.mimeType);
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知错误";
    nativeWarnings.push(`原生文本解析失败：${message}`);
    input.onEvent?.("native_failed", `原生解析失败，将尝试逐页视觉识别：${message}`, "warning");
  }
  const decision = decideExtraction(input.mimeType, extracted);
  input.onEvent?.("routing_decided", decision.reason, decision.requiresHumanReview ? "warning" : "info");

  let pageImageKeys: string[] = [];
  if (input.preservePdfPages && input.mimeType === "application/pdf") {
    input.onEvent?.("preserve_scan", "正在逐页渲染证明材料，确保最终 DOCX 保留扫描件原貌。", "info");
    pageImageKeys = await rasterize(input);
  }

  if (decision.method === "native_text") {
    return {
      method: "native_text", documentKind: inferDocumentKind(input.fileName, extracted), status: decision.requiresHumanReview ? "needs_review" : "completed",
      text: extracted, fields: {}, confidence: decision.confidence, pageCount: pageImageKeys.length || 1, pageImageKeys,
      warnings: decision.requiresHumanReview ? ["原生文本质量未达到自动通过阈值 85，需要人工抽查。"] : [], routingReason: decision.reason
    };
  }

  const vision = createVisionProvider();
  if (!vision) {
    return {
      method: "doubao_vision", documentKind: inferDocumentKind(input.fileName, input.manualText ?? extracted), status: "needs_review",
      text: input.manualText ?? extracted, fields: {}, confidence: 0, pageCount: pageImageKeys.length || 1, pageImageKeys,
      warnings: [...nativeWarnings, "未配置 ARK_API_KEY，豆包视觉识别未执行；必须由用户人工核对并确认内容。"],
      routingReason: `${decision.reason} 当前视觉模型未配置，已阻止自动通过。`
    };
  }
  if (!pageImageKeys.length && !isImageMime(input.mimeType)) pageImageKeys = await rasterize(input);
  const pageBuffers = isImageMime(input.mimeType) ? [buffer] : await Promise.all(pageImageKeys.map(readStorage));
  const results = [];
  for (let index = 0; index < pageBuffers.length; index += 1) {
    input.onEvent?.("vision_page", `豆包视觉模型正在识别第 ${index + 1}/${pageBuffers.length} 页。`, "info");
    results.push(await vision.analyzePage(pageBuffers[index], index + 1, pageBuffers.length));
  }
  const merged = mergePageResults(results);
  const needsReview = merged.confidence < 88 || merged.warnings.length > 0 || merged.text.includes("[[ILLEGIBLE]]");
  input.onEvent?.("vision_validated", needsReview ? "识别完成，但存在低置信度或质量问题，需要人工确认。" : "视觉识别完成并通过严格质量门。", needsReview ? "warning" : "info");
  return {
    method: "doubao_vision", documentKind: merged.documentKind, status: needsReview ? "needs_review" : "completed",
    text: merged.text, fields: merged.fields, confidence: merged.confidence, pageCount: pageBuffers.length,
    pageImageKeys, warnings: merged.warnings, routingReason: decision.reason
  };
}
