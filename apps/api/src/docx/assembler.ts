import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, PageBreak, PageNumber,
  Paragraph, Packer, Table, TableCell, TableLayoutType, TableOfContents, TableRow, TextRun, VerticalAlign, WidthType,
  type FileChild, type ParagraphChild
} from "docx";
import type { Content, PhrasingContent, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import sharp from "sharp";
import { unified } from "unified";
import { blankMissingRequirementSections } from "../draft-policy.js";
import { missingMaterialRequirements } from "../material-policy.js";
import type { Material, Project, User } from "../types.js";
import { outputKey, readStorage, saveDerived } from "../storage.js";

const FONT = "宋体";
const COLOR = "000000";
const MUTED = "444444";

function textRun(text: string, options: { bold?: boolean; italics?: boolean; strike?: boolean; size?: number; color?: string; font?: string } = {}) {
  return new TextRun({ text, font: options.font ?? FONT, bold: options.bold, italics: options.italics, strike: options.strike, size: options.size, color: options.color });
}

function nodeText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const item = node as { value?: unknown; alt?: unknown; children?: unknown };
  if (typeof item.value === "string") return item.value;
  if (typeof item.alt === "string") return item.alt;
  return Array.isArray(item.children) ? item.children.map(nodeText).join("") : "";
}

function inlineRuns(nodes: PhrasingContent[], inherited: { bold?: boolean; italics?: boolean; strike?: boolean } = {}): ParagraphChild[] {
  const runs: ParagraphChild[] = [];
  nodes.forEach((node) => {
    if (node.type === "text") runs.push(textRun(node.value, inherited));
    else if (node.type === "strong") runs.push(...inlineRuns(node.children, { ...inherited, bold: true }));
    else if (node.type === "emphasis") runs.push(...inlineRuns(node.children, { ...inherited, italics: true }));
    else if (node.type === "delete") runs.push(...inlineRuns(node.children, { ...inherited, strike: true }));
    else if (node.type === "inlineCode") runs.push(textRun(node.value, { ...inherited, font: "Consolas", color: "3D5B55" }));
    else if (node.type === "break") runs.push(new TextRun({ break: 1 }));
    else if (node.type === "link") {
      runs.push(...inlineRuns(node.children, inherited));
      if (nodeText(node) !== node.url) runs.push(textRun(` (${node.url})`, { ...inherited, color: "276F62" }));
    } else if (node.type === "image") runs.push(textRun(node.alt || "[图片]", { ...inherited, italics: true, color: MUTED }));
    else if ("children" in node && Array.isArray(node.children)) runs.push(...inlineRuns(node.children as PhrasingContent[], inherited));
  });
  return runs;
}

function tableWidths(rows: Array<{ children: Array<{ children: unknown[] }> }>) {
  const columns = Math.max(1, ...rows.map((row) => row.children.length));
  const weights = Array.from({ length: columns }, (_, column) => Math.max(8, ...rows.map((row) => Math.min(48, nodeText(row.children[column] as never).length || 1))));
  const total = weights.reduce((sum, value) => sum + value, 0);
  const widths = weights.map((weight) => Math.max(900, Math.floor(9000 * weight / total)));
  widths[widths.length - 1] += 9000 - widths.reduce((sum, value) => sum + value, 0);
  return widths;
}

function markdownTable(node: Content & { children: Array<{ children: Array<{ children: PhrasingContent[] }> }> }) {
  const widths = tableWidths(node.children);
  return new Table({
    width: { size: 9000, type: WidthType.DXA }, indent: { size: 120, type: WidthType.DXA }, columnWidths: widths,
    layout: TableLayoutType.FIXED, margins: { top: 100, bottom: 100, left: 120, right: 120 },
    rows: node.children.map((row, rowIndex) => new TableRow({
      tableHeader: rowIndex === 0,
      children: row.children.map((cell, column) => new TableCell({
        width: { size: widths[column], type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
        shading: rowIndex === 0 ? { fill: "EAF3F0" } : undefined,
        children: [new Paragraph({ children: inlineRuns(cell.children, { bold: rowIndex === 0 }), spacing: { before: 40, after: 40, line: 280 } })]
      }))
    }))
  });
}

function headingLevel(depth: number) {
  return depth <= 1 ? HeadingLevel.HEADING_1 : depth === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
}

export function isStandaloneDocumentTitle(value: string) {
  const title = value
    .replace(/^附件\s*\d+[：:]?/u, "")
    .replace(/^(?:[一二三四五六七八九十百]+|\d+)[、.．]\s*/u, "")
    .replace(/^（[一二三四五六七八九十百]+）\s*/u, "")
    .trim();
  return /(?:投标函|响应函|报价函|承诺书|承诺函|授权委托书|法定代表人身份证明(?:书)?|声明书|声明函|异议告知书)$/u.test(title);
}

export function sanitizeDraftMarkdown(markdown: string, phase: "business" | "technical") {
  const output: string[] = [];
  let skippedHeadingDepth = 0;
  let firstHeadingSeen = false;

  for (const rawLine of markdown.replace(/\r/g, "").split("\n")) {
    const heading = rawLine.match(/^(#{1,6})\s+(.+?)\s*$/u);
    if (skippedHeadingDepth) {
      if (!heading || heading[1].length > skippedHeadingDepth) continue;
      skippedHeadingDepth = 0;
    }
    if (heading) {
      const title = heading[2].trim();
      if (!firstHeadingSeen) {
        firstHeadingSeen = true;
        if ((phase === "business" && /商务标/u.test(title)) || (phase === "technical" && /技术标/u.test(title))) continue;
      }
      if (phase === "technical" && /编制依据与标准规范|政策与技术资料来源/u.test(title)) {
        skippedHeadingDepth = heading[1].length;
        continue;
      }
    }

    const markerPositions = ["[SOURCE:", "[EVIDENCE:", "[TENDER:"]
      .map((marker) => rawLine.indexOf(marker))
      .filter((position) => position >= 0);
    const line = markerPositions.length ? rawLine.slice(0, Math.min(...markerPositions)).trimEnd() : rawLine;
    if (/^\s*(?:https?:\/\/\S+|\[https?:\/\/[^\]]+\]\(https?:\/\/[^)]+\))\s*$/u.test(line)) continue;
    output.push(line);
  }
  return output.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function tocEntries(markdown: string) {
  const root = unified().use(remarkParse).use(remarkGfm).parse(markdown) as Root;
  return root.children
    .filter((node): node is Extract<Content, { type: "heading" }> => node.type === "heading")
    .map((node) => ({ title: nodeText(node), level: Math.min(3, Math.max(1, node.depth)) }));
}

function normalizedTitle(value: string) {
  return value.replace(/^附件\s*\d+[：:]?/u, "").replace(/[\s：:（）()《》【】\[\]]/g, "").toLowerCase();
}

function headingMatches(heading: string, materialName: string) {
  const left = normalizedTitle(heading);
  const right = normalizedTitle(materialName);
  return left === right || left.endsWith(right);
}

async function materialImageBlocks(material: Material) {
  const children: FileChild[] = [];
  if (material.attachmentPolicy === "embed_scan_pages" && material.extraction?.pageImageKeys.length) {
    for (let index = 0; index < material.extraction.pageImageKeys.length; index += 1) {
      if (index > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
      children.push(...await imageParagraph(material.extraction.pageImageKeys[index], `${material.name}第 ${index + 1} 页`));
    }
  } else if (material.attachmentPolicy === "embed_original" && material.storageKey) {
    children.push(...await imageParagraph(material.storageKey, material.name));
  }
  return children;
}

async function markdownBlocks(markdown: string, materials: Material[] = [], embedded = new Set<string>()) {
  const root = unified().use(remarkParse).use(remarkGfm).parse(markdown) as Root;
  const children: FileChild[] = [];
  for (const node of root.children) {
    if (node.type === "heading") {
      const title = nodeText(node);
      if (isStandaloneDocumentTitle(title)) {
        children.push(
          new Paragraph({ children: [new PageBreak()] }),
          new Paragraph({ children: [textRun(title, { bold: true, size: 40 })], heading: HeadingLevel.HEADING_2, alignment: AlignmentType.CENTER, spacing: { before: 240, after: 360 }, keepNext: true })
        );
      } else {
        children.push(new Paragraph({ children: inlineRuns(node.children), heading: headingLevel(node.depth) }));
      }
      const matching = materials.filter((material) => !embedded.has(material.id) && headingMatches(title, material.name));
      for (const material of matching) {
        const images = await materialImageBlocks(material);
        if (images.length) { children.push(...images); embedded.add(material.id); }
      }
    } else if (node.type === "paragraph") {
      children.push(new Paragraph({ children: inlineRuns(node.children), alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 480 }, spacing: { after: 0, line: 360 } }));
    } else if (node.type === "list") {
      for (const item of node.children) {
        const text = item.children.map((child) => nodeText(child as never)).join(" ");
        children.push(new Paragraph({ children: [textRun(text)], ...(node.ordered ? { numbering: { reference: "bid-numbering", level: 0 } } : { bullet: { level: 0 } }), spacing: { after: 0, line: 360 } }));
      }
    } else if (node.type === "table") children.push(markdownTable(node as never));
    else if (node.type === "blockquote") {
      const text = node.children.map((child) => nodeText(child as never)).join(" ");
      children.push(new Paragraph({ children: [textRun(text, { italics: true, color: MUTED })], indent: { left: 360 }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: "8AB8AE", space: 8 } }, spacing: { before: 80, after: 120 } }));
    } else if (node.type === "code") {
      node.value.split("\n").forEach((line) => children.push(new Paragraph({ children: [textRun(line, { font: "Consolas", size: 18, color: "DDEAE6" })], shading: { fill: "173F37" }, spacing: { after: 0, line: 260 } })));
    } else if (node.type === "thematicBreak") children.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "CFDDD8", space: 8 } }, spacing: { before: 80, after: 120 } }));
  }
  return children;
}

async function imageParagraph(storageKey: string, caption: string) {
  const original = await readStorage(storageKey);
  const png = await sharp(original).rotate().png().toBuffer();
  const metadata = await sharp(png).metadata();
  const sourceWidth = metadata.width ?? 1200;
  const sourceHeight = metadata.height ?? 1600;
  const scale = Math.min(560 / sourceWidth, 760 / sourceHeight, 1);
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  return [
    new Paragraph({ children: [new ImageRun({ data: png, type: "png", transformation: { width, height }, altText: { title: caption, description: caption, name: caption } })], alignment: AlignmentType.CENTER, spacing: { before: 120, after: 160 } })
  ];
}

async function materialAppendix(material: Material) {
  const children: FileChild[] = [
    new Paragraph({ text: material.name, heading: HeadingLevel.HEADING_2 })
  ];
  if (material.content) children.push(...await markdownBlocks(material.content));
  children.push(...await materialImageBlocks(material));
  return children;
}

export async function assembleBidDocx(project: Project, user: User, materials: Material[]) {
  if (!project.businessDraft?.draftMarkdown) throw new Error("商务标尚未完成，禁止装配 DOCX");
  if (!project.technicalDraft?.draftMarkdown) throw new Error("技术标尚未完成，禁止装配 DOCX");
  const missingRequirements = missingMaterialRequirements(project.analysis?.requiredMaterials ?? [], materials);
  const missingBusiness = missingRequirements.filter((item) => item.targetSection === "business").map((item) => item.name);
  const missingTechnical = missingRequirements.filter((item) => item.targetSection === "technical").map((item) => item.name);
  const allEvidence = materials.filter((item) => (item.attachmentPolicy === "embed_original" && Boolean(item.storageKey))
    || (item.attachmentPolicy === "embed_scan_pages" && Boolean(item.extraction?.pageImageKeys.length)));
  const missingEvidence = missingRequirements.filter((item) => (item.targetSection === "evidence" || item.fulfillment === "upload")
    && !allEvidence.some((material) => material.name === item.name));
  const businessMarkdown = sanitizeDraftMarkdown(blankMissingRequirementSections(project.businessDraft.draftMarkdown, missingBusiness), "business");
  const technicalMarkdown = sanitizeDraftMarkdown(blankMissingRequirementSections(project.technicalDraft.draftMarkdown, missingTechnical), "technical");
  const cachedTocEntries = [
    { title: "商务标", level: 1 },
    ...tocEntries(businessMarkdown),
    { title: "技术标", level: 1 },
    ...tocEntries(technicalMarkdown)
  ];
  const embeddedMaterialIds = new Set<string>();
  const body: FileChild[] = [];

  body.push(
    new Paragraph({ alignment: AlignmentType.RIGHT, children: [textRun("正本", { bold: true, size: 32 })], spacing: { after: 1300, line: 360 } }),
    new Paragraph({ spacing: { after: 360 }, alignment: AlignmentType.CENTER, children: [textRun(project.name, { bold: true, size: 32 })] }),
    new Paragraph({ spacing: { before: 900, after: 1500 }, alignment: AlignmentType.CENTER, children: [textRun("投  标  文  件", { bold: true, size: 52, color: COLOR })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [textRun(`投标人：${user.company?.companyName ?? "[[待补充:投标人全称]]"}`, { size: 28 })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 480 }, children: [textRun(`日期：${new Date().toLocaleDateString("zh-CN")}`, { size: 28 })] }),
    new Paragraph({ children: [new PageBreak()] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [textRun("目录", { bold: true, size: 32 })], spacing: { before: 240, after: 320 } }),
    new TableOfContents("目录", { hyperlink: true, headingStyleRange: "1-3", beginDirty: true, cachedEntries: cachedTocEntries }),
    new Paragraph({ children: [new PageBreak()] }),
    new Paragraph({ text: "商务标", heading: HeadingLevel.HEADING_1 })
  );
  body.push(...await markdownBlocks(businessMarkdown, allEvidence, embeddedMaterialIds));
  body.push(new Paragraph({ children: [new PageBreak()] }), new Paragraph({ text: "技术标", heading: HeadingLevel.HEADING_1 }));
  body.push(...await markdownBlocks(technicalMarkdown, allEvidence, embeddedMaterialIds));

  const remainingEvidence = allEvidence.filter((material) => !embeddedMaterialIds.has(material.id));
  if (remainingEvidence.length || missingEvidence.length) {
    body.push(new Paragraph({ children: [new PageBreak()] }), new Paragraph({ text: "资格与证明材料", heading: HeadingLevel.HEADING_1 }));
    for (let index = 0; index < remainingEvidence.length; index += 1) {
      body.push(...await materialAppendix(remainingEvidence[index]));
      if (index < remainingEvidence.length - 1 || missingEvidence.length) body.push(new Paragraph({ children: [new PageBreak()] }));
    }
    for (let index = 0; index < missingEvidence.length; index += 1) {
      body.push(
        new Paragraph({ text: missingEvidence[index].name, heading: HeadingLevel.HEADING_2 }),
        new Paragraph({ children: [textRun("")], spacing: { after: 1200 } })
      );
      if (index < missingEvidence.length - 1) body.push(new Paragraph({ children: [new PageBreak()] }));
    }
  }

  body.push(
    new Paragraph({ children: [new PageBreak()] }),
    new Paragraph({ text: "提交前人工复核声明", heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ children: [textRun("本文件由 AI 辅助组织。报价、资质真实性、法律承诺、签字盖章、装订密封、电子文件一致性及所有废标项，必须由投标、法务、财务和技术负责人逐项复核。", { bold: true })], spacing: { after: 160, line: 320 } })
  );

  const doc = new Document({
    creator: "标书澄明", title: project.name, description: "AI 辅助生成的投标文件初稿",
    features: { updateFields: true },
    numbering: { config: [{ reference: "bid-numbering", levels: [{ level: 0, format: "decimal", text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] },
    styles: {
      default: { document: { run: { font: FONT, size: 24, color: COLOR }, paragraph: { spacing: { after: 0, line: 360 } } } },
      paragraphStyles: [
        { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 44, bold: true, color: COLOR }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 240, after: 240, line: 343 }, keepNext: true } },
        { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 32, bold: true, color: COLOR }, paragraph: { alignment: AlignmentType.LEFT, spacing: { before: 200, after: 120, line: 320 }, keepNext: true } },
        { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 28, bold: true, color: COLOR }, paragraph: { alignment: AlignmentType.LEFT, spacing: { before: 160, after: 80, line: 300 }, keepNext: true } },
        { id: "TOC1", name: "toc 1", basedOn: "Normal", next: "Normal", run: { font: FONT, size: 24, color: COLOR }, paragraph: { indent: { left: 0 }, spacing: { after: 80, line: 300 } } },
        { id: "TOC2", name: "toc 2", basedOn: "Normal", next: "Normal", run: { font: FONT, size: 24, color: COLOR }, paragraph: { indent: { left: 480 }, spacing: { after: 80, line: 300 } } },
        { id: "TOC3", name: "toc 3", basedOn: "Normal", next: "Normal", run: { font: FONT, size: 22, color: COLOR }, paragraph: { indent: { left: 960 }, spacing: { after: 60, line: 280 } } }
      ]
    },
    sections: [{
      properties: {
        page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1786, bottom: 1361, left: 1786, header: 708, footer: 708 } },
        titlePage: false
      },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18, color: MUTED })] })] }) },
      children: body
    }]
  });
  const buffer = await Packer.toBuffer(doc);
  const fileName = `${project.name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60)}-投标文件.docx`;
  const storageKey = outputKey(user.id, project.id, fileName);
  await saveDerived(storageKey, buffer);
  return { fileName, storageKey, size: buffer.length, generatedAt: new Date().toISOString() };
}
