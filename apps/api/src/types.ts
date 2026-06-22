export type TaskType = "analysis" | "material_extraction" | "business_generation" | "research" | "technical_generation" | "assembly";
export type TaskStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type ExtractionMethod = "native_text" | "doubao_vision" | "manual";
export type DocumentKind = "tender" | "business_license" | "id_card" | "contract_performance" | "certificate" | "credit_screenshot" | "company_profile" | "technical_reference" | "unknown";

export interface ExtractionResult {
  method: ExtractionMethod;
  documentKind: DocumentKind;
  status: "pending" | "processing" | "completed" | "needs_review" | "failed";
  text: string;
  fields: Record<string, string>;
  confidence: number;
  pageCount: number;
  pageImageKeys: string[];
  warnings: string[];
  routingReason: string;
  reviewedAt?: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  credits: number;
  company?: CompanyProfile;
  companyProfiles: SavedCompanyProfile[];
  defaultCompanyProfileId?: string;
  createdAt: string;
}

export interface CompanyProfile {
  companyName: string;
  creditCode: string;
  legalRepresentative: string;
  address: string;
  summary: string;
  contact: string;
  phone: string;
}

export interface SavedCompanyProfile extends CompanyProfile {
  id: string;
  alias: string;
  createdAt: string;
  updatedAt: string;
}

export interface TenderAnalysis {
  projectSummary: string;
  bidDeadline: string;
  deliveryFormat: string[];
  technicalSections: string[];
  commercialSections: string[];
  requiredMaterials: MaterialRequirement[];
  policyReferences: string[];
  riskFlags: string[];
  confidence: number;
}

export interface MaterialRequirement {
  name: string;
  category: string;
  source: "analysis" | "manual";
  required: boolean;
  fulfillment: "generate" | "user_input" | "upload";
  targetSection: "business" | "technical" | "evidence";
  allowMultiple: boolean;
  minimumCount: number;
}

export interface ResearchItem {
  title: string;
  source: string;
  relevance: string;
  url?: string;
  publisher?: string;
  publishedAt?: string;
  status: "planned" | "retrieved" | "verified";
}

export interface Material {
  id: string;
  projectId: string;
  userId: string;
  name: string;
  category: string;
  source: "analysis" | "manual";
  fileName?: string;
  content?: string;
  mimeType?: string;
  storageKey?: string;
  attachmentPolicy: "embed_original" | "embed_scan_pages" | "text_only";
  extraction?: ExtractionResult;
  status: "missing" | "processing" | "failed" | "provided" | "needs_review" | "approved";
  createdAt: string;
}

export interface DraftArtifact {
  outline: string[];
  draftMarkdown: string;
  disclaimer: string;
  provider: "deepseek";
  model: string;
  generatedAt: string;
  review?: { verdict: "pass" | "fail"; issues: string[]; checkedAt: string };
}

export interface Project {
  id: string;
  userId: string;
  name: string;
  purpose: string;
  companyProfileId?: string;
  companySnapshot?: CompanyProfile;
  status: "draft" | "analyzing" | "preparing" | "business_generating" | "researching" | "technical_generating" | "assembling" | "completed";
  tenderFileName?: string;
  tenderMimeType?: string;
  tenderStorageKey?: string;
  tenderText?: string;
  tenderExtraction?: ExtractionResult;
  analysis?: TenderAnalysis;
  research: ResearchItem[];
  businessDraft?: DraftArtifact;
  technicalDraft?: DraftArtifact;
  document?: { fileName: string; storageKey: string; generatedAt: string; size: number };
  result?: {
    outline: string[];
    draftMarkdown?: string;
    generatedAt: string;
    disclaimer: string;
    provider: "deepseek";
    model: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  userId: string;
  projectId: string;
  type: TaskType;
  status: TaskStatus;
  progress: number;
  title: string;
  error?: string;
  supersededBy?: string;
  provider?: "deepseek" | "doubao" | "volcengine" | "local";
  model?: string;
  events: Array<{ at: string; code: string; message: string; level: "info" | "warning" | "error" }>;
  materialId?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface Purchase {
  id: string;
  userId: string;
  credits: number;
  amount: number;
  status: "paid";
  createdAt: string;
}

export interface Database {
  users: User[];
  projects: Project[];
  materials: Material[];
  tasks: Task[];
  purchases: Purchase[];
  sessions: Array<{ token: string; userId: string; createdAt: string }>;
}
