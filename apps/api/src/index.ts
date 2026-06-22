import "./config.js";
import { randomBytes, randomUUID } from "node:crypto";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { requiredMaterialGaps, taskQueue } from "./queue.js";
import { addCompanyProfile, companyProfileSchema, deleteCompanyProfile, profileFacts, setDefaultCompanyProfile, updateCompanyProfile } from "./company-profiles.js";
import { getResearchStatus } from "./llm/ark-research-provider.js";
import { getModelStatus } from "./llm/runtime.js";
import { getVisionStatus } from "./llm/vision-provider.js";
import { isImageMime } from "./extraction/router.js";
import { resolveStorageKey, saveUpload } from "./storage.js";
import { hashPassword, store, verifyPassword } from "./store.js";
import type { Material, Project, TaskType } from "./types.js";

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
const port = Number(process.env.PORT ?? 8787);

app.use(cors({ origin: true }));
app.use(express.json({ limit: "2mb" }));

const asyncRoute = (handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => void handler(req, res, next).catch(next);

const publicUser = (user: ReturnType<typeof store.data>["users"][number]) => {
  const { passwordHash: _passwordHash, ...safe } = user;
  return safe;
};

const publicProject = (project: Project) => {
  const { tenderStorageKey: _tenderStorageKey, document, ...safe } = project;
  return { ...safe, document: document ? { fileName: document.fileName, generatedAt: document.generatedAt, size: document.size } : undefined };
};

const publicMaterial = (material: Material) => {
  const { storageKey: _storageKey, extraction, ...safe } = material;
  return { ...safe, extraction: extraction ? { ...extraction, pageImageKeys: [] } : undefined };
};

const auth = (req: Request, res: Response, next: NextFunction) => {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  const session = store.data().sessions.find((item) => item.token === token);
  if (!session) return res.status(401).json({ error: "请先登录" });
  req.userId = session.userId;
  next();
};

app.get("/api/health", (_req, res) => {
  const model = getModelStatus();
  res.json({
    ok: true, mode: model.provider, modelProvider: model.provider, model: model.model, configured: model.configured,
    vision: getVisionStatus(), research: getResearchStatus(), export: { format: "docx", configured: true }
  });
});

app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const input = z.object({ email: z.string().email(), password: z.string().min(6) }).parse(req.body);
  const user = store.data().users.find((item) => item.email.toLowerCase() === input.email.toLowerCase());
  if (!user || !verifyPassword(input.password, user.passwordHash)) return res.status(401).json({ error: "邮箱或密码错误" });
  const token = randomBytes(32).toString("hex");
  store.data().sessions.push({ token, userId: user.id, createdAt: new Date().toISOString() });
  await store.save();
  res.json({ token, user: publicUser(user) });
}));

app.post("/api/auth/register", asyncRoute(async (req, res) => {
  const input = z.object({ name: z.string().min(2), email: z.string().email(), password: z.string().min(8) }).parse(req.body);
  if (store.data().users.some((item) => item.email === input.email)) return res.status(409).json({ error: "该邮箱已注册" });
  const user = { id: randomUUID(), name: input.name, email: input.email, passwordHash: hashPassword(input.password), credits: 100, companyProfiles: [], createdAt: new Date().toISOString() };
  store.data().users.push(user);
  const token = randomBytes(32).toString("hex");
  store.data().sessions.push({ token, userId: user.id, createdAt: new Date().toISOString() });
  await store.save();
  res.status(201).json({ token, user: publicUser(user) });
}));

app.get("/api/me", auth, (req, res) => {
  const user = store.data().users.find((item) => item.id === req.userId)!;
  res.json({ user: publicUser(user) });
});

app.put("/api/me/company", auth, asyncRoute(async (req, res) => {
  const company = companyProfileSchema.omit({ alias: true }).parse(req.body);
  const user = store.data().users.find((item) => item.id === req.userId)!;
  const current = user.companyProfiles.find((item) => item.id === user.defaultCompanyProfileId);
  const profile = current
    ? updateCompanyProfile(user, current.id, { ...company, alias: current.alias })!
    : addCompanyProfile(user, { ...company, alias: company.companyName });
  setDefaultCompanyProfile(user, profile.id);
  await store.save();
  res.json({ user: publicUser(user) });
}));

app.post("/api/me/company-profiles", auth, asyncRoute(async (req, res) => {
  const input = companyProfileSchema.parse(req.body);
  const user = store.data().users.find((item) => item.id === req.userId)!;
  const profile = addCompanyProfile(user, input);
  await store.save();
  res.status(201).json({ profile, user: publicUser(user) });
}));

app.put("/api/me/company-profiles/:profileId", auth, asyncRoute(async (req, res) => {
  const input = companyProfileSchema.parse(req.body);
  const user = store.data().users.find((item) => item.id === req.userId)!;
  const profile = updateCompanyProfile(user, String(req.params.profileId), input);
  if (!profile) return res.status(404).json({ error: "常用公司资料不存在" });
  await store.save();
  res.json({ profile, user: publicUser(user) });
}));

app.post("/api/me/company-profiles/:profileId/use", auth, asyncRoute(async (req, res) => {
  const user = store.data().users.find((item) => item.id === req.userId)!;
  const profile = setDefaultCompanyProfile(user, String(req.params.profileId));
  if (!profile) return res.status(404).json({ error: "常用公司资料不存在" });
  await store.save();
  res.json({ profile, user: publicUser(user) });
}));

app.delete("/api/me/company-profiles/:profileId", auth, asyncRoute(async (req, res) => {
  const user = store.data().users.find((item) => item.id === req.userId)!;
  if (!deleteCompanyProfile(user, String(req.params.profileId))) return res.status(404).json({ error: "常用公司资料不存在" });
  await store.save();
  res.json({ user: publicUser(user) });
}));

app.post("/api/credits/purchase", auth, asyncRoute(async (req, res) => {
  const input = z.object({ packageId: z.enum(["starter", "team", "pro"]) }).parse(req.body);
  const packages = { starter: { credits: 500, amount: 99 }, team: { credits: 2000, amount: 299 }, pro: { credits: 10000, amount: 999 } };
  const selected = packages[input.packageId];
  const user = store.data().users.find((item) => item.id === req.userId)!;
  user.credits += selected.credits;
  const purchase = { id: randomUUID(), userId: user.id, ...selected, status: "paid" as const, createdAt: new Date().toISOString() };
  store.data().purchases.push(purchase);
  await store.save();
  res.status(201).json({ purchase, credits: user.credits, mock: true });
}));

app.get("/api/projects", auth, (req, res) => {
  const projects = store.data().projects.filter((item) => item.userId === req.userId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json({ projects: projects.map(publicProject) });
});

app.post("/api/projects", auth, asyncRoute(async (req, res) => {
  const input = z.object({ name: z.string().min(2), purpose: z.string().min(4), companyProfileId: z.string().uuid().optional() }).parse(req.body);
  const user = store.data().users.find((item) => item.id === req.userId)!;
  const companyProfile = input.companyProfileId
    ? user.companyProfiles.find((item) => item.id === input.companyProfileId)
    : user.companyProfiles.find((item) => item.id === user.defaultCompanyProfileId);
  if (input.companyProfileId && !companyProfile) return res.status(400).json({ error: "所选常用公司资料无效" });
  const now = new Date().toISOString();
  const project: Project = {
    id: randomUUID(), userId: req.userId!, name: input.name, purpose: input.purpose,
    companyProfileId: companyProfile?.id, companySnapshot: companyProfile ? profileFacts(companyProfile) : undefined,
    status: "draft", research: [], createdAt: now, updatedAt: now
  };
  store.data().projects.push(project);
  await store.save();
  res.status(201).json({ project });
}));

app.get("/api/projects/:id", auth, (req, res) => {
  const project = store.data().projects.find((item) => item.id === req.params.id && item.userId === req.userId);
  if (!project) return res.status(404).json({ error: "项目不存在" });
  const materials = store.data().materials.filter((item) => item.projectId === project.id);
  const tasks = store.data().tasks.filter((item) => item.projectId === project.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ project: publicProject(project), materials: materials.map(publicMaterial), tasks });
});

app.post("/api/projects/:id/tender", auth, upload.single("file"), asyncRoute(async (req, res) => {
  const project = store.data().projects.find((item) => item.id === req.params.id && item.userId === req.userId);
  if (!project) return res.status(404).json({ error: "项目不存在" });
  const text = String(req.body.text ?? "").trim();
  if (!req.file && text.length < 20) return res.status(400).json({ error: "请上传招标文件，或粘贴至少 20 个字的招标要求" });
  project.tenderText = undefined; project.tenderExtraction = undefined; project.analysis = undefined;
  project.businessDraft = undefined; project.technicalDraft = undefined; project.document = undefined; project.result = undefined; project.research = [];
  if (req.file) {
    const asset = await saveUpload(req.userId!, project.id, req.file);
    project.tenderStorageKey = asset.storageKey; project.tenderMimeType = asset.mimeType; project.tenderFileName = req.file.originalname;
  } else {
    project.tenderStorageKey = undefined; project.tenderMimeType = "text/plain"; project.tenderFileName = "手动粘贴的招标要求.txt";
    project.tenderText = text.slice(0, 800_000);
    project.tenderExtraction = { method: "manual", documentKind: "tender", status: "completed", text: project.tenderText, fields: {}, confidence: 100, pageCount: 1, pageImageKeys: [], warnings: [], routingReason: "用户直接粘贴文本，无需 OCR。" };
  }
  project.status = "analyzing";
  project.updatedAt = new Date().toISOString();
  await store.save();
  const task = await taskQueue.enqueue(req.userId!, project.id, "analysis");
  res.status(202).json({ project: publicProject(project), task });
}));

app.post("/api/projects/:id/tender/confirm", auth, asyncRoute(async (req, res) => {
  const project = store.data().projects.find((item) => item.id === req.params.id && item.userId === req.userId);
  if (!project?.tenderExtraction) return res.status(404).json({ error: "没有待确认的识别结果" });
  const input = z.object({ text: z.string().min(20).optional() }).parse(req.body);
  if (input.text) { project.tenderText = input.text; project.tenderExtraction.text = input.text; }
  project.tenderExtraction.status = "completed"; project.tenderExtraction.reviewedAt = new Date().toISOString();
  await store.save();
  const task = await taskQueue.enqueue(req.userId!, project.id, "analysis");
  res.status(202).json({ project: publicProject(project), task });
}));

app.post("/api/projects/:id/materials", auth, upload.single("file"), asyncRoute(async (req, res) => {
  const project = store.data().projects.find((item) => item.id === req.params.id && item.userId === req.userId);
  if (!project) return res.status(404).json({ error: "项目不存在" });
  const input = z.object({ name: z.string().min(2), category: z.string().min(2), source: z.enum(["analysis", "manual"]).default("manual"), content: z.string().optional() }).parse(req.body);
  if (!req.file && !input.content?.trim()) return res.status(400).json({ error: "请填写资料内容或上传原件" });
  const asset = req.file ? await saveUpload(req.userId!, project.id, req.file) : undefined;
  const attachmentPolicy = asset
    ? asset.mimeType === "application/pdf" ? "embed_scan_pages" as const : isImageMime(asset.mimeType) ? "embed_original" as const : "text_only" as const
    : "text_only" as const;
  const material: Material = {
    id: randomUUID(), projectId: project.id, userId: req.userId!, ...input,
    content: input.content?.trim(), fileName: req.file?.originalname, mimeType: asset?.mimeType, storageKey: asset?.storageKey,
    attachmentPolicy, status: "processing", createdAt: new Date().toISOString()
  };
  store.data().materials.push(material);
  await store.save();
  const task = await taskQueue.enqueue(req.userId!, project.id, "material_extraction", material.id);
  res.status(202).json({ material: publicMaterial(material), task });
}));

app.post("/api/projects/:id/materials/:materialId/confirm", auth, asyncRoute(async (req, res) => {
  const material = store.data().materials.find((item) => item.id === req.params.materialId && item.projectId === req.params.id && item.userId === req.userId);
  if (!material?.extraction) return res.status(404).json({ error: "没有待确认的材料识别结果" });
  const input = z.object({ text: z.string().optional() }).parse(req.body);
  if (input.text) material.extraction.text = input.text;
  material.extraction.status = "completed"; material.extraction.reviewedAt = new Date().toISOString(); material.status = "approved";
  await store.save();
  res.json({ material: publicMaterial(material) });
}));

app.post("/api/projects/:id/materials/:materialId/retry", auth, asyncRoute(async (req, res) => {
  const material = store.data().materials.find((item) => item.id === req.params.materialId && item.projectId === req.params.id && item.userId === req.userId);
  if (!material) return res.status(404).json({ error: "材料不存在" });
  const active = store.data().tasks.some((item) => item.materialId === material.id && ["queued", "running"].includes(item.status));
  if (active) return res.status(409).json({ error: "该材料正在识别" });
  material.status = "processing";
  await store.save();
  const task = await taskQueue.enqueue(req.userId!, material.projectId, "material_extraction", material.id);
  store.data().tasks.filter((item) => item.materialId === material.id && item.status === "failed" && item.id !== task.id).forEach((item) => { item.supersededBy = task.id; });
  await store.save();
  res.status(202).json({ material: publicMaterial(material), task });
}));

app.post("/api/projects/:id/tasks", auth, asyncRoute(async (req, res) => {
  const project = store.data().projects.find((item) => item.id === req.params.id && item.userId === req.userId);
  if (!project) return res.status(404).json({ error: "项目不存在" });
  const { type } = z.object({ type: z.enum(["analysis", "business_generation", "research", "technical_generation", "assembly"]) }).parse(req.body) as { type: TaskType };
  if (type === "analysis" && !project.tenderText && !project.tenderStorageKey) return res.status(400).json({ error: "请先上传招标文件或粘贴要求" });
  if (type !== "analysis" && !project.analysis) return res.status(400).json({ error: "请先完成招标文件分析" });
  const task = await taskQueue.enqueue(req.userId!, project.id, type);
  res.status(202).json({ task });
}));

app.post("/api/projects/:id/pipeline", auth, asyncRoute(async (req, res) => {
  const project = store.data().projects.find((item) => item.id === req.params.id && item.userId === req.userId);
  if (!project?.analysis) return res.status(400).json({ error: "请先完成招标文件分析" });
  const hasActivePipeline = store.data().tasks.some((item) => item.projectId === project.id && ["queued", "running"].includes(item.status) && ["business_generation", "research", "technical_generation", "assembly"].includes(item.type));
  if (hasActivePipeline) return res.status(409).json({ error: "该项目已有生成流水线在执行" });
  const materials = store.data().materials.filter((item) => item.projectId === project.id);
  const gaps = requiredMaterialGaps(project, materials);
  const tasks = await taskQueue.enqueuePipeline(req.userId!, project.id);
  res.status(202).json({ tasks, gaps, message: gaps.length ? "流水线已启动；未提供的资料将在 DOCX 中只保留标题，正文留空。" : "流水线已启动。" });
}));

app.get("/api/projects/:id/document", auth, (req, res) => {
  const project = store.data().projects.find((item) => item.id === req.params.id && item.userId === req.userId);
  if (!project?.document) return res.status(404).json({ error: "DOCX 尚未生成" });
  res.download(resolveStorageKey(project.document.storageKey), project.document.fileName);
});

app.get("/api/tasks", auth, (req, res) => {
  const tasks = store.data().tasks.filter((item) => item.userId === req.userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ tasks, concurrency: { scope: "per-user", maxRunning: 1 } });
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = error instanceof Error ? error.message : "服务器错误";
  res.status(error instanceof z.ZodError ? 400 : 500).json({ error: message });
});

await store.init();
taskQueue.resume();
app.listen(port, () => console.log(`Biaoshu API listening on http://localhost:${port}`));
