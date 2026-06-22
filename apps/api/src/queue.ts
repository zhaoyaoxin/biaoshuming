import { randomUUID } from "node:crypto";
import { assembleBidDocx } from "./docx/assembler.js";
import { extractAsset } from "./extraction/service.js";
import { enforceIdentitySide, missingMaterialRequirements } from "./material-policy.js";
import { getResearchStatus, researchWithArk } from "./llm/ark-research-provider.js";
import { analyzeWithModel, businessDraftWithModel, getModelStatus, technicalDraftWithModel } from "./llm/runtime.js";
import { getVisionStatus } from "./llm/vision-provider.js";
import { store } from "./store.js";
import type { Material, Project, Task, TaskType, User } from "./types.js";

const COST: Record<TaskType, number> = {
  analysis: 20, material_extraction: 5, business_generation: 40, research: 20, technical_generation: 60, assembly: 10
};
const TITLES: Record<TaskType, string> = {
  analysis: "识别并分析招标文件", material_extraction: "识别投标材料", business_generation: "生成并审查商务标",
  research: "联网检索政策与技术资料", technical_generation: "生成并审查技术标", assembly: "装配 DOCX 投标文件"
};
const DEPENDENCIES: Partial<Record<TaskType, TaskType[]>> = {
  business_generation: ["research", "technical_generation", "assembly"],
  research: ["technical_generation", "assembly"], technical_generation: ["assembly"]
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function event(task: Task, code: string, message: string, level: "info" | "warning" | "error" = "info") {
  task.events ??= [];
  task.events.push({ at: new Date().toISOString(), code, message, level });
}

export function requiredMaterialGaps(project: Project, materials: Material[]) {
  const readyCounts = new Map<string, number>();
  materials.filter((item) => ["provided", "approved"].includes(item.status)).forEach((item) => readyCounts.set(item.name, (readyCounts.get(item.name) ?? 0) + 1));
  return missingMaterialRequirements(project.analysis?.requiredMaterials ?? [], materials)
    .map((item) => `${item.name}（还需 ${item.minimumCount - (readyCounts.get(item.name) ?? 0)} 份）`);
}

class UserTaskQueue {
  private activeUsers = new Set<string>();

  resume() {
    queueMicrotask(() => this.pump());
  }

  async enqueue(userId: string, projectId: string, type: TaskType, materialId?: string) {
    const tasks = await this.enqueueMany(userId, projectId, [{ type, materialId }]);
    return tasks[0];
  }

  async enqueuePipeline(userId: string, projectId: string) {
    return this.enqueueMany(userId, projectId, [
      { type: "business_generation" }, { type: "research" }, { type: "technical_generation" }, { type: "assembly" }
    ]);
  }

  private async enqueueMany(userId: string, projectId: string, specs: Array<{ type: TaskType; materialId?: string }>) {
    const db = store.data();
    const user = db.users.find((item) => item.id === userId);
    if (!user) throw new Error("用户不存在");
    const totalCost = specs.reduce((sum, item) => sum + COST[item.type], 0);
    if (user.credits < totalCost) throw new Error(`额度不足，本次任务需要 ${totalCost} 额度`);
    user.credits -= totalCost;
    const now = Date.now();
    const tasks = specs.map((spec, index): Task => ({
      id: randomUUID(), userId, projectId, type: spec.type, materialId: spec.materialId,
      status: "queued", progress: 0, title: TITLES[spec.type], events: [{ at: new Date().toISOString(), code: "queued", message: "任务已进入单用户串行队列。", level: "info" }],
      createdAt: new Date(now + index).toISOString()
    }));
    db.tasks.push(...tasks);
    await store.save();
    this.pump();
    return tasks;
  }

  private pump() {
    const queued = store.data().tasks
      .filter((task) => task.status === "queued" && !this.activeUsers.has(task.userId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const nextByUser = new Map<string, Task>();
    queued.forEach((task) => { if (!nextByUser.has(task.userId)) nextByUser.set(task.userId, task); });
    nextByUser.forEach((task) => void this.run(task));
  }

  private setProjectStatus(project: Project, type: TaskType) {
    if (type === "analysis") project.status = "analyzing";
    else if (type === "business_generation") project.status = "business_generating";
    else if (type === "research") project.status = "researching";
    else if (type === "technical_generation") project.status = "technical_generating";
    else if (type === "assembly") project.status = "assembling";
  }

  private async execute(task: Task, project: Project, user: User, materials: Material[]) {
    const model = getModelStatus();
    const research = getResearchStatus();
    const bidUser: User = project.companySnapshot ? { ...user, company: project.companySnapshot } : user;
    task.provider = task.type === "material_extraction" ? (getVisionStatus().configured ? "doubao" : "local")
      : task.type === "research" ? "volcengine"
        : task.type === "assembly" ? "local" : "deepseek";
    task.model = task.type === "material_extraction" ? (process.env.ARK_VISION_MODEL ?? "doubao-1-5-vision-pro-32k-250115")
      : task.type === "research" ? research.model
        : task.type === "assembly" ? "docx" : model.model;

    if (task.type === "analysis") {
      if (!project.tenderText && project.tenderStorageKey && project.tenderMimeType) {
        event(task, "extract_start", "正在自动判断原生解析或豆包视觉识别。 ");
        project.tenderExtraction = await extractAsset({
          userId: user.id, projectId: project.id, groupId: "tender", storageKey: project.tenderStorageKey,
          mimeType: project.tenderMimeType, fileName: project.tenderFileName ?? "招标文件",
          onEvent: (code, message, level) => event(task, code, message, level)
        });
        project.tenderText = project.tenderExtraction.text;
      }
      if (!project.tenderText || project.tenderText.trim().length < 20) throw new Error("招标文件未识别出足够文本，禁止继续分析");
      if (project.tenderExtraction?.status === "needs_review" && !project.tenderExtraction.reviewedAt) {
        throw new Error("招标文件识别结果未通过自动质量门，请人工确认识别文本后重试分析");
      }
      if (!model.configured) throw new Error("DeepSeek 未配置，禁止执行招标文件分析");
      event(task, "llm_analysis", "DeepSeek 正在拆分格式、商务标、技术标与材料要求。");
      project.analysis = await analyzeWithModel(project);
      event(task, "analysis_complete", `分析完成：识别 ${project.analysis.technicalSections.length} 个技术章节、${project.analysis.commercialSections.length} 个商务章节、${project.analysis.requiredMaterials.length} 项材料。`);
      project.status = "preparing";
      return;
    }

    if (task.type === "material_extraction") {
      const material = materials.find((item) => item.id === task.materialId);
      if (!material) throw new Error("待识别材料不存在");
      if (!material.storageKey || !material.mimeType || !material.fileName) {
        material.extraction = { method: "manual", documentKind: "unknown", status: "completed", text: material.content ?? "", fields: {}, confidence: 100, pageCount: 0, pageImageKeys: [], warnings: [], routingReason: "用户直接输入标题和资料内容。" };
        material.status = "provided";
        return;
      }
      material.status = "processing";
      material.extraction = await extractAsset({
        userId: user.id, projectId: project.id, groupId: material.id, storageKey: material.storageKey,
        mimeType: material.mimeType, fileName: material.fileName, manualText: material.content, preservePdfPages: material.attachmentPolicy === "embed_scan_pages",
        onEvent: (code, message, level) => event(task, code, message, level)
      });
      enforceIdentitySide(material);
      material.status = material.extraction.status === "needs_review" ? "needs_review" : "provided";
      event(task, "material_complete", material.status === "needs_review" ? "材料已识别，但必须人工确认后才能参与生成。" : "材料识别完成，原件已保留用于 DOCX 附件。", material.status === "needs_review" ? "warning" : "info");
      return;
    }

    if (!project.analysis) throw new Error("招标分析未完成，禁止启动生成流水线");
    if (task.type === "business_generation") {
      const gaps = requiredMaterialGaps(project, materials);
      if (gaps.length) event(task, "material_gaps_retained", `以下资料未提供，将只保留标题并留空正文：${gaps.join("、")}`, "warning");
      if (materials.some((item) => item.status === "needs_review")) event(task, "unreviewed_material_omitted", "待人工确认的材料不会交给模型，将按未提供处理并在 DOCX 中留空。", "warning");
      if (!model.configured) throw new Error("DeepSeek 未配置，禁止生成商务标");
      event(task, "business_draft", "正在严格生成商务标，技术方案内容已被提示词隔离。 ");
      const usableMaterials = materials.filter((item) => ["provided", "approved"].includes(item.status));
      project.businessDraft = {
        ...await businessDraftWithModel(project, bidUser, usableMaterials), provider: "deepseek", model: model.model, generatedAt: new Date().toISOString()
      };
      event(task, "business_review_passed", "商务标已通过独立模型审查，允许进入资料研究。 ");
      project.status = "preparing";
      return;
    }
    if (task.type === "research") {
      if (!project.businessDraft?.review || project.businessDraft.review.verdict !== "pass") throw new Error("商务标未通过审查，禁止联网研究和技术标生成");
      if (!research.configured) throw new Error("火山方舟 Web Search 未配置，禁止执行政策研究");
      event(task, "research_start", "正在根据投标目的、政策引用和评分要求进行联网检索。 ");
      project.research = await researchWithArk(project);
      if (!project.research.some((item) => item.status === "retrieved" || item.status === "verified")) throw new Error("联网研究没有返回带 URL 的证据，禁止继续技术标");
      event(task, "research_complete", `研究完成：获得 ${project.research.length} 条资料证据。`);
      project.status = "preparing";
      return;
    }
    if (task.type === "technical_generation") {
      if (!project.businessDraft?.review || project.businessDraft.review.verdict !== "pass") throw new Error("商务标未通过审查");
      if (!project.research.length) throw new Error("政策与技术资料研究未完成");
      if (!project.research.some((item) => ["retrieved", "verified"].includes(item.status))) throw new Error("没有可追溯 URL 的研究证据，禁止生成技术标");
      if (!model.configured) throw new Error("DeepSeek 未配置，禁止生成技术标");
      event(task, "technical_draft", "正在基于招标目的与检索证据生成技术标。 ");
      const usableMaterials = materials.filter((item) => ["provided", "approved"].includes(item.status));
      project.technicalDraft = {
        ...await technicalDraftWithModel(project, bidUser, usableMaterials), provider: "deepseek", model: model.model, generatedAt: new Date().toISOString()
      };
      project.result = {
        outline: [...project.businessDraft.outline, ...project.technicalDraft.outline],
        draftMarkdown: `${project.businessDraft.draftMarkdown}\n\n${project.technicalDraft.draftMarkdown}`,
        generatedAt: new Date().toISOString(), disclaimer: project.technicalDraft.disclaimer,
        provider: "deepseek", model: model.model
      };
      event(task, "technical_review_passed", "技术标已通过独立模型审查，允许装配 DOCX。 ");
      project.status = "preparing";
      return;
    }
    if (task.type === "assembly") {
      if (project.businessDraft?.review?.verdict !== "pass" || project.technicalDraft?.review?.verdict !== "pass") throw new Error("商务标或技术标未通过审查，禁止生成 DOCX");
      event(task, "docx_assembly", "正在装配 DOCX，并按原图/扫描页策略插入证明材料。 ");
      project.document = await assembleBidDocx(project, bidUser, materials);
      event(task, "docx_complete", `DOCX 已生成：${project.document.fileName}`);
      project.status = "completed";
    }
  }

  private cancelDependents(task: Task) {
    const types = DEPENDENCIES[task.type] ?? [];
    if (!types.length) return;
    const db = store.data();
    const user = db.users.find((item) => item.id === task.userId);
    db.tasks.filter((item) => item.projectId === task.projectId && item.status === "queued" && types.includes(item.type)).forEach((item) => {
      item.status = "cancelled"; item.error = `前置任务“${task.title}”失败，已取消并退回额度`; item.finishedAt = new Date().toISOString();
      event(item, "cancelled", item.error, "error");
      if (user) user.credits += COST[item.type];
    });
  }

  private async run(task: Task) {
    if (this.activeUsers.has(task.userId) || task.status !== "queued") return;
    this.activeUsers.add(task.userId);
    task.status = "running"; task.startedAt = new Date().toISOString(); task.progress = 5;
    event(task, "started", "任务开始执行。 ");
    const db = store.data();
    const project = db.projects.find((item) => item.id === task.projectId);
    const user = db.users.find((item) => item.id === task.userId);
    if (project) this.setProjectStatus(project, task.type);
    await store.save();
    const timer = setInterval(() => { task.progress = Math.min(92, task.progress + 4); void store.save(); }, 1_000);
    try {
      if (!project || !user) throw new Error("项目或用户不存在");
      const materials = db.materials.filter((item) => item.projectId === project.id);
      await this.execute(task, project, user, materials);
      task.status = "completed"; task.progress = 100; task.finishedAt = new Date().toISOString();
    } catch (error) {
      task.status = "failed"; task.error = error instanceof Error ? error.message : "任务失败"; task.finishedAt = new Date().toISOString();
      event(task, "failed", task.error, "error");
      if (task.type === "material_extraction" && task.materialId) {
        const material = db.materials.find((item) => item.id === task.materialId && item.projectId === task.projectId);
        if (material) material.status = "failed";
      }
      if (user) user.credits += COST[task.type];
      if (project) project.status = project.analysis ? "preparing" : "draft";
      this.cancelDependents(task);
    } finally {
      clearInterval(timer); this.activeUsers.delete(task.userId);
      if (project) project.updatedAt = new Date().toISOString();
      await store.save(); this.pump();
    }
  }
}

export const taskQueue = new UserTaskQueue();
export const taskCost = COST;
