export interface CompanyProfile { companyName: string; creditCode: string; legalRepresentative: string; address: string; summary: string; contact: string; phone: string }
export interface SavedCompanyProfile extends CompanyProfile { id: string; alias: string; createdAt: string; updatedAt: string }
export interface User {
  id: string; name: string; email: string; credits: number;
  company?: CompanyProfile; companyProfiles: SavedCompanyProfile[]; defaultCompanyProfileId?: string;
}
export interface ExtractionResult {
  method: "native_text" | "doubao_vision" | "manual"; documentKind: string;
  status: "pending" | "processing" | "completed" | "needs_review" | "failed";
  text: string; fields: Record<string, string>; confidence: number; pageCount: number;
  warnings: string[]; routingReason: string; reviewedAt?: string;
}
export interface Analysis {
  projectSummary: string; bidDeadline: string; deliveryFormat: string[]; technicalSections: string[]; commercialSections: string[];
  requiredMaterials: MaterialRequirement[];
  policyReferences: string[]; riskFlags: string[]; confidence: number;
}
export interface MaterialRequirement { name: string; category: string; source: "analysis" | "manual"; required: boolean; fulfillment: "generate" | "user_input" | "upload"; targetSection: "business" | "technical" | "evidence"; allowMultiple: boolean; minimumCount: number }
export interface Project {
  id: string; name: string; purpose: string; status: string; tenderFileName?: string; analysis?: Analysis;
  companyProfileId?: string; companySnapshot?: CompanyProfile;
  tenderMimeType?: string; tenderExtraction?: ExtractionResult;
  research: Array<{ title: string; source: string; relevance: string; url?: string; publisher?: string; publishedAt?: string; status: string }>;
  businessDraft?: DraftArtifact; technicalDraft?: DraftArtifact;
  document?: { fileName: string; generatedAt: string; size: number };
  result?: { outline: string[]; draftMarkdown?: string; generatedAt: string; disclaimer: string; provider: "deepseek"; model: string }; updatedAt: string;
}
export interface DraftArtifact { outline: string[]; draftMarkdown: string; disclaimer: string; provider: "deepseek"; model: string; generatedAt: string; review?: { verdict: "pass" | "fail"; issues: string[]; checkedAt: string } }
export interface Material { id: string; name: string; category: string; source: "analysis" | "manual"; fileName?: string; content?: string; mimeType?: string; attachmentPolicy: string; extraction?: ExtractionResult; status: "missing" | "processing" | "failed" | "provided" | "needs_review" | "approved" }
export type TaskType = "analysis" | "material_extraction" | "business_generation" | "research" | "technical_generation" | "assembly";
export interface Task { id: string; projectId: string; type: TaskType; materialId?: string; status: "queued" | "running" | "completed" | "failed" | "cancelled"; progress: number; title: string; createdAt: string; provider?: "deepseek" | "doubao" | "volcengine" | "local"; model?: string; error?: string; supersededBy?: string; events: Array<{ at: string; code: string; message: string; level: "info" | "warning" | "error" }> }
export interface ProjectDetail { project: Project; materials: Material[]; tasks: Task[] }
export interface EngineStatus { ok: boolean; mode: "deepseek" | "unconfigured"; modelProvider: string; model: string; configured: boolean; vision: { configured: boolean; provider: string; model: string }; research: { configured: boolean; provider: string; model: string }; export: { format: "docx"; configured: boolean } }
