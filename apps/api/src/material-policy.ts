import type { Material, MaterialRequirement } from "./types.js";

const UPLOAD_PATTERN = /营业执照|身份证|证书|资质|许可证|合同|协议原件|业绩证明|中标通知|验收报告|信用.{0,8}(截图|报告)|查询截图|审计报告|财务报表|纳税证明|社保证明|银行资信|保函|保证金凭证|保险单|检测报告|人员履历证明/;
const USER_INPUT_PATTERN = /报价|价格|金额|单价|费率|税率|响应有效期|服务期限|交付期限|工期|项目负责人信息|拟派人员名单/;
const GENERATED_PATTERN = /响应函|投标函|承诺书|承诺函|廉洁承诺|偏差表|响应表|服务方案|技术方案|实施方案|组织方案|质量保障|安全保障|服务保证|培训方案|售后方案|应急预案|项目理解|需求分析|进度计划|验收方案|封面|目录/;
const TECHNICAL_PATTERN = /服务方案|技术方案|实施方案|组织方案|质量|安全|培训|售后|应急|项目理解|需求分析|进度|验收|人员配备|设备配置/;

type RequirementInput = Omit<MaterialRequirement, "fulfillment" | "targetSection" | "allowMultiple" | "minimumCount">
  & Partial<Pick<MaterialRequirement, "fulfillment" | "targetSection" | "allowMultiple" | "minimumCount">>;

function requiresSingleUpload(input: Pick<MaterialRequirement, "name" | "category">) {
  const text = `${input.name} ${input.category}`;
  if (/身份证/.test(text)) return true;
  if (!/营业执照/.test(input.name)) return false;

  const remainder = input.name.replace(/营业执照/g, "");
  return !/[、,，；;]|以及|或者|和|与|及|等|其他/.test(remainder);
}

export function classifyRequirement(
  input: Pick<MaterialRequirement, "name" | "category"> & Partial<Pick<MaterialRequirement, "fulfillment" | "targetSection">>
): Pick<MaterialRequirement, "fulfillment" | "targetSection"> {
  const text = `${input.name} ${input.category}`;
  if (/授权委托书|法定代表人身份证明/.test(text) && !/复印件|扫描件|影印件|附件/.test(text)) {
    return { fulfillment: "generate", targetSection: "business" };
  }
  if (UPLOAD_PATTERN.test(text)) return { fulfillment: "upload", targetSection: "evidence" };
  if (USER_INPUT_PATTERN.test(text)) return { fulfillment: "user_input", targetSection: "business" };
  if (GENERATED_PATTERN.test(text)) return { fulfillment: "generate", targetSection: TECHNICAL_PATTERN.test(text) ? "technical" : "business" };
  const fulfillment = input.fulfillment ?? "upload";
  return { fulfillment, targetSection: input.targetSection ?? (fulfillment === "generate" ? (TECHNICAL_PATTERN.test(text) ? "technical" : "business") : fulfillment === "user_input" ? "business" : "evidence") };
}

export function normalizeRequirement(
  input: RequirementInput
): MaterialRequirement {
  const policy = classifyRequirement(input);
  const allowMultiple = policy.fulfillment === "upload" && !requiresSingleUpload(input);
  const minimumCount = Math.max(1, Number.isInteger(input.minimumCount) ? Number(input.minimumCount) : 1);
  return { ...input, ...policy, allowMultiple, minimumCount };
}

export function normalizeRequirements(items: RequirementInput[]) {
  const normalized = items.map(normalizeRequirement);
  const expanded: MaterialRequirement[] = [];
  const identitySides = (baseName: string, item: MaterialRequirement) => ([
    { ...item, name: `${baseName}正面（人像面）`, category: "身份证明附件", fulfillment: "upload" as const, targetSection: "evidence" as const, allowMultiple: false, minimumCount: 1 },
    { ...item, name: `${baseName}反面（国徽面）`, category: "身份证明附件", fulfillment: "upload" as const, targetSection: "evidence" as const, allowMultiple: false, minimumCount: 1 }
  ]);
  normalized.forEach((item) => {
    if (item.fulfillment === "upload" && /身份证/.test(item.name)) {
      if (/正面|反面|人像面|国徽面/.test(item.name)) expanded.push(item);
      else if (/法定代表人及委托代理人/.test(item.name)) {
        expanded.push(...identitySides("法定代表人身份证", item), ...identitySides("委托代理人身份证", item));
      } else {
        const baseName = `${item.name.split("身份证")[0]}身份证`;
        expanded.push(...identitySides(baseName, item));
      }
    } else {
      expanded.push(item);
    }
    if (item.fulfillment === "generate" && /授权委托书/.test(item.name)) {
      expanded.push(...identitySides("法定代表人身份证", item), ...identitySides("委托代理人身份证", item));
    } else if (item.fulfillment === "generate" && /法定代表人身份证明/.test(item.name)) {
      expanded.push(...identitySides("法定代表人身份证", item));
    }
  });
  return [...new Map(expanded.map((item) => [item.name, item])).values()];
}

export function missingMaterialRequirements(requirements: MaterialRequirement[], materials: Material[]) {
  const readyCounts = new Map<string, number>();
  materials.filter((item) => ["provided", "approved"].includes(item.status)).forEach((item) => {
    readyCounts.set(item.name, (readyCounts.get(item.name) ?? 0) + 1);
  });
  return requirements.filter((item) => item.required && item.fulfillment !== "generate" && (readyCounts.get(item.name) ?? 0) < item.minimumCount);
}

export function enforceIdentitySide(material: Material) {
  const extraction = material.extraction;
  if (!extraction || !/身份证/.test(material.name)) return;
  const expected = /正面|人像面/.test(material.name) ? "front" : /反面|国徽面/.test(material.name) ? "back" : undefined;
  if (!expected) return;
  const rawSide = extraction.fields.idCardSide?.trim().toLowerCase() ?? "";
  const actual = /^(front|正面|人像面)$/.test(rawSide) ? "front" : /^(back|反面|国徽面)$/.test(rawSide) ? "back" : "unknown";
  if (extraction.documentKind !== "id_card" || actual !== expected) {
    extraction.status = "needs_review";
    const expectedLabel = expected === "front" ? "正面（人像面）" : "反面（国徽面）";
    const actualLabel = actual === "front" ? "正面（人像面）" : actual === "back" ? "反面（国徽面）" : "无法判断";
    extraction.warnings.push(`身份证面别校验未通过：此处需要${expectedLabel}，识别结果为${actualLabel}。`);
  }
}
