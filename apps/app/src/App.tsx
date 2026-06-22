import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowRight, BadgeCheck, BookOpenText, Building2, Check, ChevronRight, CircleDollarSign,
  ClipboardCheck, Download, FileCheck2, FileSearch, FileText, FolderKanban, LogOut, Menu, Plus,
  RefreshCw, Search, ShieldCheck, Sparkles, Star, Trash2, UploadCloud, WalletCards, X, Zap
} from "lucide-react";
import { api, ApiError } from "./api";
import type { CompanyProfile, EngineStatus, MaterialRequirement, Project, ProjectDetail, SavedCompanyProfile, Task, TaskType, User } from "./types";

const statusLabel: Record<string, string> = { draft: "待上传", analyzing: "分析中", preparing: "待补充", business_generating: "商务标生成中", researching: "资料研究中", technical_generating: "技术标生成中", assembling: "DOCX 装配中", completed: "已完成" };
const taskLabel: Record<string, string> = { queued: "排队中", running: "执行中", completed: "已完成", failed: "失败", cancelled: "已取消" };

function Logo() {
  return <div className="logo"><span className="logo-mark"><FileCheck2 size={19} /></span><span>标书澄明<small>BID INTELLIGENCE</small></span></div>;
}

function Login({ onLogin, engine }: { onLogin: (user: User) => void; engine: EngineStatus | null }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = mode === "login" ? await api.login(email, password) : await api.register(name, email, password);
      localStorage.setItem("biaoshu_token", result.token);
      onLogin(result.user);
    } catch (err) { setError(err instanceof Error ? err.message : "登录失败"); }
    finally { setBusy(false); }
  };
  return <main className="login-shell">
    <section className="login-story">
      <a className="login-logo" href="http://localhost:4321"><Logo /></a>
      <div className="story-copy">
        <span className="eyebrow"><Sparkles size={14} /> 招投标内容工程平台</span>
        <h1>把一份复杂招标文件，<br />变成一套可执行的响应计划。</h1>
        <p>识别格式、拆分技术标与商务标、汇总材料缺口，再把研究和撰写放进一条有序队列。</p>
        <div className="story-steps">
          <span><b>01</b> 文件结构分析</span><span><b>02</b> 材料清单归集</span><span><b>03</b> 标书初稿生成</span>
        </div>
      </div>
      <div className="story-orbit" aria-hidden="true"><i /><i /><i /></div>
    </section>
    <section className="login-panel">
      <form className="login-card" onSubmit={submit}>
        <div><span className="quiet-kicker">{mode === "login" ? "WELCOME BACK" : "CREATE ACCOUNT"}</span><h2>{mode === "login" ? "登录工作台" : "注册账号"}</h2><p>{mode === "login" ? "继续处理你的投标项目" : "创建独立账号并开始第一个项目"}</p></div>
        {mode === "register" && <label>姓名<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} autoComplete="name" /></label>}
        <label>邮箱<input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required /></label>
        <label>密码<input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required minLength={mode === "register" ? 8 : 6} /></label>
        {error && <div className="error">{error}</div>}
        <button className="button primary wide" disabled={busy}>{busy ? "正在提交…" : mode === "login" ? "进入工作台" : "注册并进入"}<ArrowRight size={17} /></button>
        <button className="auth-switch" type="button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>{mode === "login" ? "还没有账号？立即注册" : "已有账号？返回登录"}</button>
        <p className="demo-note"><ShieldCheck size={15} />模型服务：{engine?.configured ? "DeepSeek" : "未配置"}；图片识别：{engine?.vision.configured ? "豆包视觉" : "未配置"}；仅支付为 Mock。</p>
      </form>
    </section>
  </main>;
}

function Sidebar({ view, setView, user, onLogout }: { view: string; setView: (v: string) => void; user: User; onLogout: () => void }) {
  const nav = [
    ["projects", FolderKanban, "项目工作台"], ["company", Building2, "公司资料库"], ["credits", WalletCards, "额度与账单"]
  ] as const;
  return <aside className="sidebar">
    <Logo />
    <nav>{nav.map(([id, Icon, label]) => <button key={id} className={view === id ? "active" : ""} onClick={() => setView(id)}><Icon size={18} />{label}</button>)}</nav>
    <div className="sidebar-bottom">
      <div className="credit-chip"><Zap size={16} /><span><small>可用额度</small><strong>{user.credits.toLocaleString()}</strong></span></div>
      <button className="profile"><span>{user.name.slice(0, 1)}</span><span><strong>{user.name}</strong><small>{user.email}</small></span><LogOut size={16} onClick={onLogout} /></button>
    </div>
  </aside>;
}

function Header({ title, subtitle, onMenu, engine }: { title: string; subtitle: string; onMenu: () => void; engine: EngineStatus | null }) {
  return <header className="app-header"><button className="menu-button" onClick={onMenu}><Menu /></button><div><h1>{title}</h1><p>{subtitle}</p></div><div className={`mode-pill ${engine?.configured ? "live" : ""}`}><span /> {engine?.configured ? engine.model.toUpperCase() : "MODEL REQUIRED"}</div></header>;
}

function EmptyProjects({ onCreate }: { onCreate: () => void }) {
  return <div className="empty-state"><div className="empty-icon"><FileSearch /></div><h2>从第一份招标文件开始</h2><p>创建项目后上传 PDF、DOCX 或粘贴招标要求，系统会先拆结构，再列材料。</p><button className="button primary" onClick={onCreate}><Plus size={17} />新建投标项目</button></div>;
}

function NewProjectModal({ user, onClose, onCreated }: { user: User; onClose: () => void; onCreated: (project: Project) => void }) {
  const [name, setName] = useState(""); const [purpose, setPurpose] = useState(""); const [error, setError] = useState("");
  const [companyProfileId, setCompanyProfileId] = useState(user.defaultCompanyProfileId ?? "");
  const submit = async (e: FormEvent) => { e.preventDefault(); try { onCreated((await api.createProject(name, purpose, companyProfileId)).project); } catch (err) { setError(err instanceof Error ? err.message : "创建失败"); } };
  return <div className="modal-backdrop"><form className="modal" onSubmit={submit}><button type="button" className="modal-close" onClick={onClose}><X /></button><span className="eyebrow">NEW BID PROJECT</span><h2>创建投标项目</h2><p>先说明项目名称与投标目的，并选择本项目要调用的常用公司资料。创建后会保存快照，后续切换公司不会影响该项目。</p><label>项目名称<input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：智慧园区运维服务采购项目" required minLength={2} /></label><label>调用公司资料<select value={companyProfileId} onChange={(e) => setCompanyProfileId(e.target.value)}><option value="">本项目暂不关联公司</option>{user.companyProfiles.map((profile) => <option value={profile.id} key={profile.id}>{profile.alias} · {profile.companyName}</option>)}</select></label><label>投标目的<textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="说明采购范围、目标客户、希望突出的方法或优势" required minLength={4} rows={4} /></label>{error && <div className="error">{error}</div>}<button className="button primary wide">创建并进入<ArrowRight size={17} /></button></form></div>;
}

function ProjectsView({ projects, onSelect, onCreate }: { projects: Project[]; onSelect: (id: string) => void; onCreate: () => void }) {
  if (!projects.length) return <EmptyProjects onCreate={onCreate} />;
  return <>
    <div className="view-actions"><div className="search"><Search size={17} /><input placeholder="搜索项目" /></div><button className="button primary" onClick={onCreate}><Plus size={17} />新建项目</button></div>
    <section className="metric-grid"><div><small>全部项目</small><strong>{projects.length}</strong><FolderKanban /></div><div><small>正在处理</small><strong>{projects.filter(p => !["draft", "preparing", "completed"].includes(p.status)).length}</strong><Zap /></div><div><small>已完成</small><strong>{projects.filter(p => p.status === "completed").length}</strong><BadgeCheck /></div></section>
    <section className="project-list"><div className="section-heading"><h2>最近项目</h2><span>按更新时间排序</span></div>{projects.map(project => <button className="project-row" key={project.id} onClick={() => onSelect(project.id)}><span className="file-tile"><FileText /></span><span className="project-main"><strong>{project.name}</strong><small>{project.purpose}</small></span><span className={`status ${project.status}`}>{statusLabel[project.status] ?? project.status}</span><span className="project-time">{new Date(project.updatedAt).toLocaleDateString("zh-CN")}</span><ChevronRight size={19} /></button>)}</section>
  </>;
}

function TaskQueue({ tasks }: { tasks: Task[] }) {
  const visibleTasks = tasks.filter((task) => !task.supersededBy);
  return <aside className="queue-panel"><div className="section-heading"><h3>任务队列</h3><span>单账号 1 个任务运行</span></div>{visibleTasks.length === 0 ? <p className="muted">上传文件后，识别和生成任务会显示在这里。</p> : visibleTasks.map(task => { const latest = task.events?.at(-1); return <div className="task-item" key={task.id}><div className="task-top"><span className={`task-dot ${task.status}`} /><strong>{task.title}</strong><small>{taskLabel[task.status]}</small></div><div className="progress"><i style={{ width: `${task.progress}%` }} /></div><span className={`task-meta ${latest?.level ?? ""}`}>{task.status === "queued" ? "等待前序任务完成" : latest?.message ?? task.error ?? `${task.model ?? "待分配引擎"} · 进度 ${task.progress}%`}</span></div>; })}</aside>;
}

function TenderUpload({ project, refresh }: { project: Project; refresh: () => void }) {
  const [file, setFile] = useState<File>(); const [text, setText] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const submit = async () => { setBusy(true); setError(""); const data = new FormData(); if (file) data.append("file", file); else data.append("text", text); try { await api.uploadTender(project.id, data); refresh(); } catch (err) { setError(err instanceof Error ? err.message : "上传失败"); } finally { setBusy(false); } };
  return <section className="workflow-card tender-upload"><div className="step-tag">STEP 01</div><h2>导入招标文件</h2><p>支持 PDF、DOCX、TXT、MD，单文件不超过 50 MB。上传后自动判断原生解析或逐页视觉识别，并立即显示处理反馈。</p><label className="dropzone"><UploadCloud /><strong>{file?.name ?? "选择招标文件"}</strong><span>点击选择本地文件</span><input type="file" accept=".pdf,.docx,.txt,.md" onChange={(e) => setFile(e.target.files?.[0])} /></label><div className="or"><span>或粘贴文本</span></div><textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="粘贴招标要求、评分办法、响应格式等内容（至少 20 个字）" />{error && <div className="error">{error}</div>}<button className="button primary" disabled={busy || (!file && text.length < 20)} onClick={submit}>{busy ? "正在上传并创建分析任务…" : "上传并自动分析"}<ArrowRight size={17} /></button></section>;
}

function AnalysisPending({ detail, retry, confirm }: { detail: ProjectDetail; retry: () => void; confirm: (text: string) => void }) {
  const task = detail.tasks.find((item) => item.type === "analysis");
  const extraction = detail.project.tenderExtraction;
  const [text, setText] = useState(extraction?.text ?? "");
  if (extraction?.status === "needs_review" && !extraction.reviewedAt) return <section className="workflow-card review-gate"><div className="step-tag">HUMAN GATE</div><h2>识别结果需要人工确认</h2><p>{extraction.routingReason}</p><div className="confidence-line"><span>识别置信度</span><strong>{extraction.confidence}%</strong></div>{extraction.warnings.map((warning) => <div className="warning" key={warning}>{warning}</div>)}<label>识别文本<textarea rows={14} value={text} onChange={(e) => setText(e.target.value)} /></label><button className="button primary" onClick={() => confirm(text)}><Check size={17} />确认文本并重新分析</button></section>;
  const active = task && ["queued", "running"].includes(task.status);
  return <section className="workflow-card analysis-ready"><div className="scan-visual"><FileSearch /><span /><span /><span /></div><div><div className="step-tag">STEP 02</div><h2>{active ? "正在识别并分析文件" : task?.status === "failed" ? "分析未通过" : "文件等待分析"}</h2><p>{task?.events?.at(-1)?.message ?? "系统将自动选择原生解析或豆包视觉识别，再拆分技术标、商务标与材料要求。"}</p><div className="file-ready"><FileText /><span><strong>{detail.project.tenderFileName}</strong><small>{task ? `${taskLabel[task.status]} · ${task.progress}%` : "等待任务"}</small></span>{active ? <RefreshCw className="spin" /> : task?.status === "completed" ? <Check /> : null}</div>{task?.status === "failed" && <><div className="error">{task.error}</div><button className="button primary" onClick={retry}><RefreshCw size={17} />重试严格分析</button></>}</div></section>;
}

function ExtraMaterialForm({ onSubmit }: { onSubmit: (name: string, content: string, file?: File) => void }) {
  const [open, setOpen] = useState(false); const [name, setName] = useState(""); const [content, setContent] = useState(""); const [file, setFile] = useState<File>();
  if (!open) return <button className="button secondary add-material" onClick={() => setOpen(true)}><Plus size={16} />添加额外资料</button>;
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit(name, content, file); setName(""); setContent(""); setFile(undefined); setOpen(false); };
  return <form className="extra-material-form" onSubmit={submit}><div className="section-heading"><h3>添加额外资料</h3><button type="button" onClick={() => setOpen(false)}><X size={16} /></button></div><label>资料标题<input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：公司同类项目优势说明" required minLength={2} /></label><label>资料内容<textarea rows={5} value={content} onChange={(e) => setContent(e.target.value)} placeholder="填写可被模型引用的已确认内容；如有原件可同时上传" /></label><label>原件（可选）<input type="file" accept=".pdf,.docx,.txt,.md,image/*" onChange={(e) => setFile(e.target.files?.[0])} /></label><button className="button primary">提交并识别</button></form>;
}

function RequirementInput({ item, onSubmit }: { item: MaterialRequirement; onSubmit: (name: string, content: string) => void }) {
  const [open, setOpen] = useState(false); const [content, setContent] = useState("");
  if (!open) return <button className="review-button" onClick={() => setOpen(true)}>填写信息</button>;
  return <form className="requirement-input" onSubmit={(event) => { event.preventDefault(); onSubmit(item.name, content); setOpen(false); setContent(""); }}><textarea rows={3} value={content} onChange={(event) => setContent(event.target.value)} placeholder={`填写${item.name}所需的已确认事实，系统会据此生成文书`} required /><div><button type="button" onClick={() => setOpen(false)}>取消</button><button className="button primary">保存信息</button></div></form>;
}

export function MarkdownPreview({ content }: { content: string }) {
  return <div className="markdown-preview"><ReactMarkdown
    remarkPlugins={[remarkGfm]}
    components={{ a: ({ children, ...props }) => <a {...props} target="_blank" rel="noreferrer">{children}</a> }}
  >{content}</ReactMarkdown></div>;
}

function PipelineCard({ detail, start, download }: { detail: ProjectDetail; start: () => void; download: () => void }) {
  const phases: Array<[TaskType, string]> = [["business_generation", "1. 商务标生成与审查"], ["research", "2. 政策与技术资料联网研究"], ["technical_generation", "3. 技术标生成与审查"], ["assembly", "4. DOCX 装配与原件插入"]];
  const pipelineActive = detail.tasks.some((task) => phases.some(([type]) => type === task.type) && ["queued", "running"].includes(task.status));
  const readyCounts = new Map<string, number>();
  detail.materials.filter((item) => ["provided", "approved"].includes(item.status)).forEach((item) => readyCounts.set(item.name, (readyCounts.get(item.name) ?? 0) + 1));
  const gaps = (detail.project.analysis?.requiredMaterials ?? []).filter((item) => item.required && item.fulfillment !== "generate" && (readyCounts.get(item.name) ?? 0) < item.minimumCount).map((item) => `${item.name}（还需 ${item.minimumCount - (readyCounts.get(item.name) ?? 0)} 份）`);
  return <>
    <section className="generate-card pipeline-card"><div className="generate-glow" /><div><span className="step-tag light">STEP 04-07</span><h3>严格顺序生成流水线</h3><p>{gaps.length ? `仍可生成：${gaps.join("、")}未提供，对应标题会保留，正文保持空白。` : "商务标成功后才联网研究；研究获得可追溯 URL 后才写技术标；两份草稿审查通过后才装配 DOCX。"}</p></div>{detail.project.document ? <button className="button light-button" onClick={download}><Download size={17} />下载 DOCX</button> : <button className="button light-button" disabled={pipelineActive} onClick={start}><Sparkles size={17} />{pipelineActive ? "流水线执行中" : "开始完整生成 · 130 额度"}</button>}</section>
    <section className="content-card pipeline-status"><div className="section-heading"><h3>生成阶段</h3><span>缺失资料保留空白标题</span></div>{phases.map(([type, label]) => { const task = detail.tasks.find((item) => item.type === type); return <div className="phase-row" key={type}><span className={`task-dot ${task?.status ?? "waiting"}`} /><strong>{label}</strong><em>{task ? taskLabel[task.status] : "等待启动"}</em><small>{task?.events?.at(-1)?.message}</small></div>; })}</section>
    {detail.project.research.length > 0 && <section className="research-card"><div><span className="step-tag">EVIDENCE</span><h3>政策与技术资料证据</h3><p>技术标只允许引用带 URL 的已检索资料。</p></div><div className="research-results">{detail.project.research.map((item) => <div key={`${item.title}-${item.url}`}><ShieldCheck /><span><strong>{item.title}</strong><small>{item.publisher || item.source}{item.url ? ` · ${item.url}` : ""}</small></span><em>{item.status.toUpperCase()}</em></div>)}</div></section>}
    {(detail.project.businessDraft || detail.project.technicalDraft) && <section className="content-card result-card"><div className="section-heading"><h3>阶段产物</h3><span>通过审查后才解锁下一步</span></div>{detail.project.businessDraft && <details className="draft-preview"><summary>商务标初稿 · {detail.project.businessDraft.review?.verdict.toUpperCase()}</summary><MarkdownPreview content={detail.project.businessDraft.draftMarkdown} /></details>}{detail.project.technicalDraft && <details className="draft-preview"><summary>技术标初稿 · {detail.project.technicalDraft.review?.verdict.toUpperCase()}</summary><MarkdownPreview content={detail.project.technicalDraft.draftMarkdown} /></details>}</section>}
  </>;
}

interface AnalysisActions {
  retryAnalysis: () => void; confirmTender: (text: string) => void;
  uploadMaterial: (name: string, category: string, file: File) => Promise<void>;
  retryMaterial: (materialId: string) => void;
  addMaterial: (name: string, content: string, file?: File) => void;
  confirmMaterial: (materialId: string, text?: string) => void;
  startPipeline: () => void; download: () => void;
}

function AnalysisView({ detail, actions }: { detail: ProjectDetail; actions: AnalysisActions }) {
  const { project, materials } = detail; const analysis = project.analysis;
  if (!analysis) return <AnalysisPending detail={detail} retry={actions.retryAnalysis} confirm={actions.confirmTender} />;
  const readyStatuses = new Set(["provided", "approved"]);
  const generatedRequirements = analysis.requiredMaterials.filter((item) => item.fulfillment === "generate");
  const suppliedRequirements = analysis.requiredMaterials.filter((item) => item.fulfillment !== "generate");
  const readyCount = (name: string) => materials.filter((item) => item.name === name && readyStatuses.has(item.status)).length;
  return <div className="analysis-stack">
    <section className="analysis-hero"><div><span className="eyebrow"><BadgeCheck size={14} /> 分析完成 · 置信度 {analysis.confidence}%</span><h2>{project.name}</h2><p>{analysis.projectSummary}</p></div><div className="deadline"><small>投标截止</small><strong>{analysis.bidDeadline}</strong></div></section>
    <section className="split-grid"><div className="content-card"><div className="card-icon cyan"><FileCheck2 /></div><h3>技术标目录</h3>{analysis.technicalSections.map((x, i) => <p key={x}><span>{String(i + 1).padStart(2, "0")}</span>{x}</p>)}</div><div className="content-card"><div className="card-icon amber"><ClipboardCheck /></div><h3>商务标目录</h3>{analysis.commercialSections.map((x, i) => <p key={x}><span>{String(i + 1).padStart(2, "0")}</span>{x}</p>)}</div></section>
    {generatedRequirements.length > 0 && <section className="content-card generated-documents"><div className="section-heading"><div><span className="step-tag">AUTO DRAFT</span><h3>系统将自动生成</h3></div><span>{generatedRequirements.length} 份文书，无需上传成品</span></div>{generatedRequirements.map((item) => <div className="generated-row" key={item.name}><span><Sparkles size={15} /></span><div><strong>{item.name}</strong><small>{item.category} · {item.targetSection === "technical" ? "技术标阶段生成" : "商务标阶段生成"}</small></div><em>自动起草</em></div>)}</section>}
    <section className="content-card"><div className="section-heading"><div><span className="step-tag">STEP 03</span><h3>需要用户提供的信息与原件</h3></div><span>{suppliedRequirements.filter((item) => readyCount(item.name) >= item.minimumCount).length}/{suppliedRequirements.length} 已通过</span></div><div className="material-list">{suppliedRequirements.map((item) => { const itemMaterials = materials.filter((candidate) => candidate.name === item.name); const readyMaterials = itemMaterials.filter((candidate) => readyStatuses.has(candidate.status)); const pendingMaterial = [...itemMaterials].reverse().find((candidate) => !readyStatuses.has(candidate.status)); const ready = readyMaterials.length >= item.minimumCount; const identitySide = /身份证.*(正面|反面|人像面|国徽面)/.test(item.name); const canAdd = item.fulfillment === "upload" && (!ready || item.allowMultiple); return <div className={`material-row ${item.fulfillment}`} key={item.name}><span className={`material-check ${ready ? "done" : ""}`}>{ready ? <Check /> : null}</span><span className="material-copy"><strong>{item.name}</strong><small>{item.category} · {identitySide ? "身份证正反面需分别上传图片" : item.fulfillment === "upload" ? item.allowMultiple ? `可上传多份 · 已通过 ${readyMaterials.length} 份 · 至少 ${item.minimumCount} 份` : "需要证明原件" : "只需填写已确认事实"}</small>{item.allowMultiple && itemMaterials.length > 0 && <span className="material-files">{itemMaterials.map((entry, index) => <i className={entry.status} key={entry.id}>{index + 1}. {entry.fileName || "文本资料"} · {entry.status}</i>)}</span>}</span><div className="material-actions">{pendingMaterial?.status === "processing" ? <em>识别中</em> : pendingMaterial?.status === "failed" ? <button className="review-button" onClick={() => actions.retryMaterial(pendingMaterial.id)}><RefreshCw size={13} />重新识别</button> : pendingMaterial?.status === "needs_review" ? <button className="review-button" onClick={() => actions.confirmMaterial(pendingMaterial.id, pendingMaterial.extraction?.text)}>人工确认</button> : item.fulfillment === "user_input" && !ready ? <RequirementInput item={item} onSubmit={(name, content) => actions.addMaterial(name, content)} /> : ready && !item.allowMultiple ? <em>已通过</em> : null}{canAdd && <label className="upload-small">{readyMaterials.length > 0 ? "继续添加" : item.allowMultiple ? `批量上传${identitySide ? "图片" : "原件"}` : `上传${identitySide ? "图片" : "原件"}`}<input type="file" accept={identitySide ? "image/*" : ".pdf,.docx,image/*"} multiple={item.allowMultiple} onChange={async (e) => { const files = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ""; for (const file of files) await actions.uploadMaterial(item.name, item.category, file); }} /></label>}</div></div>; })}</div><ExtraMaterialForm onSubmit={actions.addMaterial} />{materials.filter((item) => item.source === "manual" && !analysis.requiredMaterials.some((requirement) => requirement.name === item.name)).map((item) => <div className="extra-item" key={item.id}><strong>{item.name}</strong><span>{item.status} · {item.fileName || "文本资料"}</span>{item.status === "failed" ? <button className="review-button" onClick={() => actions.retryMaterial(item.id)}><RefreshCw size={13} />重新识别</button> : item.status === "needs_review" && <button className="review-button" onClick={() => actions.confirmMaterial(item.id, item.extraction?.text)}>人工确认</button>}</div>)}</section>
    <PipelineCard detail={detail} start={actions.startPipeline} download={actions.download} />
  </div>;
}

function ProjectWorkspace({ detail, onBack, refresh, notify }: { detail: ProjectDetail; onBack: () => void; refresh: () => void; notify: (message: string) => void }) {
  const createTask = async (type: Exclude<TaskType, "material_extraction">) => { try { await api.createTask(detail.project.id, type); notify("任务已加入队列"); refresh(); } catch (err) { notify(err instanceof Error ? err.message : "创建任务失败"); } };
  const uploadMaterial = async (name: string, category: string, file: File) => { const data = new FormData(); data.append("name", name); data.append("category", category); data.append("source", "analysis"); data.append("file", file); try { await api.uploadMaterial(detail.project.id, data); notify("材料已上传，正在自动识别"); refresh(); } catch (err) { notify(err instanceof Error ? err.message : "上传失败"); } };
  const addMaterial = async (name: string, content: string, file?: File) => { const data = new FormData(); data.append("name", name); data.append("category", "额外资料"); data.append("source", "manual"); if (content) data.append("content", content); if (file) data.append("file", file); try { await api.uploadMaterial(detail.project.id, data); notify("额外资料已提交"); refresh(); } catch (err) { notify(err instanceof Error ? err.message : "提交失败"); } };
  const actions: AnalysisActions = {
    retryAnalysis: () => void createTask("analysis"),
    confirmTender: async (text) => { try { await api.confirmTender(detail.project.id, text); notify("识别文本已确认，重新分析中"); refresh(); } catch (err) { notify(err instanceof Error ? err.message : "确认失败"); } },
    uploadMaterial, addMaterial,
    retryMaterial: async (materialId) => { try { await api.retryMaterial(detail.project.id, materialId); notify("材料已重新进入豆包识别队列"); refresh(); } catch (err) { notify(err instanceof Error ? err.message : "重试失败"); } },
    confirmMaterial: async (materialId, text) => { try { await api.confirmMaterial(detail.project.id, materialId, text); notify("材料已人工确认"); refresh(); } catch (err) { notify(err instanceof Error ? err.message : "确认失败"); } },
    startPipeline: async () => { try { await api.startPipeline(detail.project.id); notify("商务标、研究、技术标和 DOCX 任务已按顺序入队"); refresh(); } catch (err) { notify(err instanceof Error ? err.message : "启动失败"); } },
    download: async () => { if (!detail.project.document) return; try { await api.downloadDocument(detail.project.id, detail.project.document.fileName); } catch (err) { notify(err instanceof Error ? err.message : "下载失败"); } }
  };
  return <><button className="back-link" onClick={onBack}>← 返回项目列表</button><div className="workspace-heading"><div><span className={`status ${detail.project.status}`}>{statusLabel[detail.project.status]}</span><h1>{detail.project.name}</h1><p>{detail.project.purpose}</p></div><span className="project-id">ID {detail.project.id.slice(0, 8).toUpperCase()}</span></div><div className="workspace-grid"><main>{!detail.project.tenderFileName ? <TenderUpload project={detail.project} refresh={refresh} /> : <AnalysisView detail={detail} actions={actions} />}</main><TaskQueue tasks={detail.tasks} /></div></>;
}

export function CompanyView({ user, onSaved }: { user: User; onSaved: (u: User) => void }) {
  type Draft = CompanyProfile & { alias: string };
  const empty: Draft = { alias: "", companyName: "", creditCode: "", legalRepresentative: "", address: "", summary: "", contact: "", phone: "" };
  const [draft, setDraft] = useState<Draft>(empty); const [editingId, setEditingId] = useState<string>(); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  const fields: Array<[keyof CompanyProfile, string]> = [["companyName", "企业全称"], ["creditCode", "统一社会信用代码"], ["legalRepresentative", "法定代表人"], ["address", "注册地址"], ["contact", "投标联系人"], ["phone", "联系电话"]];
  const edit = (profile: SavedCompanyProfile) => { setEditingId(profile.id); setDraft({ alias: profile.alias, companyName: profile.companyName, creditCode: profile.creditCode, legalRepresentative: profile.legalRepresentative, address: profile.address, summary: profile.summary, contact: profile.contact, phone: profile.phone }); setMessage(""); };
  const reset = () => { setEditingId(undefined); setDraft(empty); setMessage(""); };
  const save = async (e: FormEvent) => { e.preventDefault(); setBusy(true); try { const result = editingId ? await api.updateCompanyProfile(editingId, draft) : await api.addCompanyProfile(draft); onSaved(result.user); setEditingId(result.profile.id); setMessage(editingId ? "常用公司资料已更新" : "已一键保存为常用公司"); } catch (err) { setMessage(err instanceof Error ? err.message : "保存失败"); } finally { setBusy(false); } };
  const useProfile = async (id: string) => { setBusy(true); try { const result = await api.useCompanyProfile(id); onSaved(result.user); setMessage(`已将“${result.profile.alias}”设为默认公司`); } catch (err) { setMessage(err instanceof Error ? err.message : "设置失败"); } finally { setBusy(false); } };
  const remove = async (id: string) => { setBusy(true); try { const result = await api.deleteCompanyProfile(id); onSaved(result.user); if (editingId === id) reset(); setMessage("常用公司资料已删除"); } catch (err) { setMessage(err instanceof Error ? err.message : "删除失败"); } finally { setBusy(false); } };
  return <div className="company-library"><section className="settings-card"><div className="settings-intro"><div className="card-icon cyan"><Building2 /></div><div><h2>常用公司资料</h2><p>资料存储在当前用户下。设为默认后，新项目会自动预选；每个项目仍会保存独立快照。</p></div><button className="button secondary" onClick={reset}><Plus size={16} />新增公司</button></div>{user.companyProfiles.length ? <div className="company-profile-grid">{user.companyProfiles.map((profile) => <article className={`company-profile-card ${user.defaultCompanyProfileId === profile.id ? "default" : ""}`} key={profile.id}><div><span className="company-avatar">{profile.alias.slice(0, 1)}</span><span><strong>{profile.alias}</strong><small>{profile.companyName}</small></span>{user.defaultCompanyProfileId === profile.id && <em><Star size={12} />默认</em>}</div><p>{profile.creditCode}</p><div className="company-card-actions"><button disabled={busy} onClick={() => edit(profile)}>编辑</button>{user.defaultCompanyProfileId !== profile.id && <button disabled={busy} onClick={() => void useProfile(profile.id)}>设为默认</button>}<button className="danger-link" disabled={busy} onClick={() => void remove(profile.id)}><Trash2 size={13} />删除</button></div></article>)}</div> : <div className="company-empty">还没有常用公司。填写下方资料后即可一键保存。</div>}</section><section className="settings-card company-editor"><div className="section-heading"><h3>{editingId ? "编辑常用公司" : "新增常用公司"}</h3><span>{editingId ? "修改后会同步更新默认公司信息" : "保存后可在新项目中直接调用"}</span></div><form className="company-form" onSubmit={save}><label>资料别名<input value={draft.alias} onChange={(e) => setDraft({ ...draft, alias: e.target.value })} placeholder="例如：上海总部" required minLength={2} /></label>{fields.map(([key, label]) => <label key={key}>{label}<input value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} required /></label>)}<label className="full">公司简介<textarea rows={5} value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} required minLength={10} /></label><div className="form-footer"><span>{message}</span><button className="button primary" disabled={busy}>{busy ? "正在保存…" : editingId ? "更新常用公司" : "一键保存为常用公司"}</button></div></form></section></div>;
}

function CreditsView({ user, refresh }: { user: User; refresh: () => void }) {
  const packages = [{ id: "starter", name: "轻量包", credits: 500, price: 99, featured: false }, { id: "team", name: "项目包", credits: 2000, price: 299, featured: true }, { id: "pro", name: "团队包", credits: 10000, price: 999, featured: false }] as const;
  const buy = async (id: typeof packages[number]["id"]) => { await api.purchase(id); refresh(); };
  return <><section className="balance-banner"><div><span>当前可用额度</span><strong>{user.credits.toLocaleString()}</strong><small>文件分析 20 / 材料识别 5 / 完整生成流水线 130 额度</small></div><CircleDollarSign /></section><section className="package-grid">{packages.map(p => <div className={p.featured ? "featured" : ""} key={p.id}>{p.featured && <em>推荐</em>}<h3>{p.name}</h3><strong>{p.credits.toLocaleString()} <small>额度</small></strong><p>¥{p.price} <span>/ 次</span></p><button className={`button ${p.featured ? "primary" : "secondary"}`} onClick={() => buy(p.id)}>Mock 购买</button></div>)}</section><div className="mock-notice"><ShieldCheck />支付接口尚未接入；点击购买会直接增加额度并创建一条 mock 已支付订单。</div></>;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null); const [projects, setProjects] = useState<Project[]>([]); const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [view, setView] = useState("projects"); const [modal, setModal] = useState(false); const [toast, setToast] = useState(""); const [mobileNav, setMobileNav] = useState(false); const [engine, setEngine] = useState<EngineStatus | null>(null);
  const load = useCallback(async () => { if (!localStorage.getItem("biaoshu_token")) return; try { const [me, list] = await Promise.all([api.me(), api.projects()]); setUser(me.user); setProjects(list.projects); if (detail) setDetail(await api.project(detail.project.id)); } catch (err) { if (err instanceof ApiError && err.message === "请先登录") localStorage.removeItem("biaoshu_token"); } }, [detail?.project.id]);
  useEffect(() => { void load(); void api.health().then(setEngine).catch(() => undefined); }, []);
  useEffect(() => { if (!user) return; const timer = window.setInterval(() => void load(), 1200); return () => clearInterval(timer); }, [user, load]);
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2600); };
  const selectProject = async (id: string) => { setDetail(await api.project(id)); };
  const title = useMemo(() => view === "company" ? ["公司资料库", "维护可复用的企业基础信息"] : view === "credits" ? ["额度与账单", "查看用量并购买 mock 额度"] : ["项目工作台", "从文件分析到标书初稿的完整流程"], [view]);
  if (!user) return <Login engine={engine} onLogin={(u) => { setUser(u); void load(); }} />;
  return <div className={`app-shell ${mobileNav ? "nav-open" : ""}`}>
    <div className="mobile-overlay" onClick={() => setMobileNav(false)} /><Sidebar view={view} setView={(v) => { setView(v); setDetail(null); setMobileNav(false); }} user={user} onLogout={() => { localStorage.removeItem("biaoshu_token"); setUser(null); }} />
    <div className="app-body"><Header title={title[0]} subtitle={title[1]} onMenu={() => setMobileNav(true)} engine={engine} /><div className="app-content">{view === "projects" ? (detail ? <ProjectWorkspace detail={detail} onBack={() => setDetail(null)} refresh={() => void load()} notify={notify} /> : <ProjectsView projects={projects} onSelect={(id) => void selectProject(id)} onCreate={() => setModal(true)} />) : view === "company" ? <CompanyView user={user} onSaved={setUser} /> : <CreditsView user={user} refresh={() => void load()} />}</div></div>
    {modal && <NewProjectModal user={user} onClose={() => setModal(false)} onCreated={(project) => { setProjects([project, ...projects]); setModal(false); void selectProject(project.id); }} />}{toast && <div className="toast"><Check />{toast}</div>}
  </div>;
}
