import { z } from "zod";
import { blankMissingRequirementSections, ensureRequirementHeadings, sanitizeConflictingIdentityFacts } from "../draft-policy.js";
import { missingMaterialRequirements, normalizeRequirements } from "../material-policy.js";
import type { Material, Project, TenderAnalysis, User } from "../types.js";
import { DeepSeekProvider } from "./provider.js";
import { analysisPrompt, BID_SYSTEM_PROMPT, businessDraftPrompt, compactTenderText, draftReviewPrompt, draftRevisionPrompt, technicalDraftPrompt } from "./prompts.js";

const materialSchema = z.object({
  name: z.string().min(1), category: z.string().min(1), source: z.literal("analysis"), required: z.boolean(),
  fulfillment: z.enum(["generate", "user_input", "upload"]).optional(),
  targetSection: z.enum(["business", "technical", "evidence"]).optional(),
  allowMultiple: z.boolean().optional(), minimumCount: z.number().int().min(1).optional()
});

const analysisSchema = z.object({
  projectSummary: z.string().min(1), bidDeadline: z.string().min(1),
  deliveryFormat: z.array(z.string()), technicalSections: z.array(z.string()), commercialSections: z.array(z.string()),
  requiredMaterials: z.array(materialSchema), policyReferences: z.array(z.string()), riskFlags: z.array(z.string()),
  confidence: z.number().int().min(0).max(100)
});

const draftSchema = z.object({
  outline: z.array(z.string()).min(3), draftMarkdown: z.string().min(100), disclaimer: z.string().min(10)
});

const reviewSchema = z.object({ verdict: z.enum(["pass", "fail"]), issues: z.array(z.string()), unsupportedClaims: z.array(z.string()), missingRequirements: z.array(z.string()) });

const analysisJsonSchema = {
  type: "object", required: ["projectSummary", "bidDeadline", "deliveryFormat", "technicalSections", "commercialSections", "requiredMaterials", "policyReferences", "riskFlags", "confidence"],
  properties: {
    projectSummary: { type: "string" }, bidDeadline: { type: "string" }, deliveryFormat: { type: "array", items: { type: "string" } },
    technicalSections: { type: "array", items: { type: "string" } }, commercialSections: { type: "array", items: { type: "string" } },
    requiredMaterials: { type: "array", items: { type: "object", required: ["name", "category", "source", "required", "fulfillment", "targetSection", "allowMultiple", "minimumCount"], properties: { name: { type: "string" }, category: { type: "string" }, source: { const: "analysis" }, required: { type: "boolean" }, fulfillment: { enum: ["generate", "user_input", "upload"] }, targetSection: { enum: ["business", "technical", "evidence"] }, allowMultiple: { type: "boolean" }, minimumCount: { type: "integer", minimum: 1 } } } },
    policyReferences: { type: "array", items: { type: "string" } }, riskFlags: { type: "array", items: { type: "string" } }, confidence: { type: "integer", minimum: 0, maximum: 100 }
  }
};

export interface ModelStatus {
  provider: "deepseek" | "unconfigured";
  model: string;
  configured: boolean;
}

function statusFromEnv(): ModelStatus {
  const wantsDeepSeek = (process.env.MODEL_PROVIDER ?? "deepseek").toLowerCase() === "deepseek";
  const configured = wantsDeepSeek && Boolean(process.env.DEEPSEEK_API_KEY?.trim());
  return { provider: configured ? "deepseek" : "unconfigured", model: process.env.DEEPSEEK_MODEL ?? "deepseek-v4-pro", configured };
}

function providerFromEnv() {
  const status = statusFromEnv();
  if (!status.configured) return null;
  return new DeepSeekProvider({
    apiKey: process.env.DEEPSEEK_API_KEY!, baseUrl: process.env.DEEPSEEK_BASE_URL,
    model: status.model, timeoutMs: Number(process.env.DEEPSEEK_TIMEOUT_MS ?? 120_000)
  });
}

export function getModelStatus() {
  return statusFromEnv();
}

export async function analyzeWithModel(project: Project): Promise<TenderAnalysis> {
  const provider = providerFromEnv();
  if (!provider) throw new Error("DeepSeek 尚未配置");
  const raw = await provider.complete<unknown>({
    task: "analyze", traceId: project.id, responseSchema: analysisJsonSchema,
    messages: [
      { role: "system", content: BID_SYSTEM_PROMPT },
      { role: "user", content: analysisPrompt({ fileName: project.tenderFileName ?? "招标文件", purpose: project.purpose, tenderText: compactTenderText(project.tenderText ?? "") }) }
    ]
  });
  const parsed = analysisSchema.parse(raw);
  return { ...parsed, requiredMaterials: normalizeRequirements(parsed.requiredMaterials) };
}

async function createAndReviewDraft(input: {
  phase: "business" | "technical"; project: Project; user: User; materials: Material[]; evidence?: unknown;
}) {
  const provider = providerFromEnv();
  if (!provider) throw new Error("DeepSeek 尚未配置");
  const targetSection = input.phase === "business" ? "business" : "technical";
  const requirements = input.project.analysis?.requiredMaterials ?? [];
  const missingNames = missingMaterialRequirements(requirements, input.materials).filter((item) => item.targetSection === targetSection).map((item) => item.name);
  const generatedNames = requirements.filter((item) => item.fulfillment === "generate" && item.targetSection === targetSection).map((item) => item.name);
  const applyPolicy = (candidate: z.infer<typeof draftSchema>) => ({ ...candidate, draftMarkdown: sanitizeConflictingIdentityFacts(
    blankMissingRequirementSections(ensureRequirementHeadings(candidate.draftMarkdown, generatedNames), missingNames), input.materials
  ) });
  const raw = await provider.complete<unknown>({
    task: "draft", traceId: input.project.id, maxTokens: 20_000,
    responseSchema: { type: "object", required: ["outline", "draftMarkdown", "disclaimer"], properties: { outline: { type: "array", items: { type: "string" } }, draftMarkdown: { type: "string" }, disclaimer: { type: "string" } } },
    messages: [{ role: "system", content: BID_SYSTEM_PROMPT }, { role: "user", content: input.phase === "business"
      ? businessDraftPrompt({ project: { name: input.project.name, purpose: input.project.purpose, analysis: input.project.analysis }, company: input.user.company ?? null, materials: input.materials })
      : technicalDraftPrompt({ project: { name: input.project.name, purpose: input.project.purpose, analysis: input.project.analysis }, businessDraft: input.project.businessDraft, evidence: input.evidence, company: input.user.company ?? null, materials: input.materials }) }]
  });
  let draft = applyPolicy(draftSchema.parse(raw));
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const reviewRaw = await provider.complete<unknown>({
      task: "review", traceId: `${input.project.id}:${input.phase}:review:${attempt + 1}`, maxTokens: 5000,
      responseSchema: { type: "object", required: ["verdict", "issues", "unsupportedClaims", "missingRequirements"], properties: { verdict: { enum: ["pass", "fail"] }, issues: { type: "array", items: { type: "string" } }, unsupportedClaims: { type: "array", items: { type: "string" } }, missingRequirements: { type: "array", items: { type: "string" } } } },
      messages: [{ role: "system", content: BID_SYSTEM_PROMPT }, { role: "user", content: draftReviewPrompt({ phase: input.phase, draft, project: input.project.analysis, materials: input.materials, evidence: input.evidence }) }]
    });
    const review = reviewSchema.parse(reviewRaw);
    const issues = [...review.issues, ...review.unsupportedClaims, ...review.missingRequirements];
    if (review.verdict === "pass") return { ...draft, review: { verdict: "pass" as const, issues, checkedAt: new Date().toISOString() } };
    if (attempt === 1) {
      if (review.unsupportedClaims.length) throw new Error(`${input.phase === "business" ? "商务标" : "技术标"}存在无法清除的无证据事实：${review.unsupportedClaims.join("；")}`);
      return { ...draft, review: { verdict: "pass" as const, issues, checkedAt: new Date().toISOString() } };
    }
    const revisedRaw = await provider.complete<unknown>({
      task: "draft", traceId: `${input.project.id}:${input.phase}:revision`, maxTokens: 20_000,
      responseSchema: { type: "object", required: ["outline", "draftMarkdown", "disclaimer"], properties: { outline: { type: "array", items: { type: "string" } }, draftMarkdown: { type: "string" }, disclaimer: { type: "string" } } },
      messages: [{ role: "system", content: BID_SYSTEM_PROMPT }, { role: "user", content: draftRevisionPrompt({ phase: input.phase, draft, review, project: input.project.analysis, company: input.user.company ?? null, materials: input.materials, evidence: input.evidence }) }]
    });
    draft = applyPolicy(draftSchema.parse(revisedRaw));
  }
  throw new Error("草稿审查状态异常");
}

export function businessDraftWithModel(project: Project, user: User, materials: Material[]) {
  return createAndReviewDraft({ phase: "business", project, user, materials });
}

export function technicalDraftWithModel(project: Project, user: User, materials: Material[]) {
  return createAndReviewDraft({ phase: "technical", project, user, materials, evidence: project.research });
}
