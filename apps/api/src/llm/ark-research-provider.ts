import { z } from "zod";
import type { Project, ResearchItem } from "../types.js";

const researchOutputSchema = z.object({
  evidence: z.array(z.object({
    title: z.string().min(1), url: z.string().url().optional(), publisher: z.string().default(""),
    publishedAt: z.string().default(""), excerpt: z.string().default(""), relevance: z.string().min(1)
  })).min(1)
});

const RESEARCH_SYSTEM = `你是投标技术资料检索器。必须使用 web_search 获取公开资料，不得依赖模型记忆冒充搜索结果。

严格规则：
1. 优先级：国家法律法规数据库、国务院及部委、地方政府、国家/行业标准发布机构、采购人官网；营销软文和无来源转载不得作为关键证据。
2. 每条证据必须提供可访问 URL、标题、发布机构、发布日期或“日期未标明”、与项目的具体关联。
3. 不得编造标准号、发布日期、政策状态、URL 或原文摘录。
4. 搜索结果与招标文件冲突时只报告冲突，不得修改招标要求。
5. 只输出 JSON：{"evidence":[{"title":"","url":"","publisher":"","publishedAt":"","excerpt":"","relevance":""}]}。`;

function collectOutputText(value: unknown, found: string[] = []): string[] {
  if (!value || typeof value !== "object") return found;
  if (Array.isArray(value)) {
    value.forEach((item) => collectOutputText(item, found));
    return found;
  }
  const item = value as Record<string, unknown>;
  if ((item.type === "output_text" || item.type === "text") && typeof item.text === "string") found.push(item.text);
  Object.values(item).forEach((child) => collectOutputText(child, found));
  return found;
}

export async function researchWithArk(project: Project): Promise<ResearchItem[]> {
  const apiKey = process.env.ARK_API_KEY?.trim();
  if (!apiKey) throw new Error("技术标研究需要联网检索，请先配置 ARK_API_KEY 并开通火山方舟 Web Search 插件。");
  const baseUrl = (process.env.ARK_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3").replace(/\/$/, "");
  const prompt = `项目名称：${project.name}\n投标目的：${project.purpose}\n招标分析：${JSON.stringify(project.analysis)}\n\n请搜索文件引用政策的现行版本、适用行业标准、项目所在地主管部门要求及可用于技术方案的权威资料。`;
  const response = await fetch(`${baseUrl}/responses`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: process.env.ARK_SEARCH_MODEL ?? "doubao-seed-2-0-lite-260215", stream: false, max_tool_calls: 5,
      tools: [{ type: "web_search", max_keyword: 3, limit: 10 }],
      input: [
        { role: "system", content: [{ type: "input_text", text: RESEARCH_SYSTEM }] },
        { role: "user", content: [{ type: "input_text", text: prompt }] }
      ]
    }),
    signal: AbortSignal.timeout(Number(process.env.ARK_TIMEOUT_MS ?? 180_000))
  });
  const payload = await response.json() as Record<string, unknown>;
  if (!response.ok) {
    const error = payload.error as { message?: string } | undefined;
    throw new Error(`火山方舟联网研究 ${response.status}: ${error?.message ?? "请求失败"}`);
  }
  const content = collectOutputText(payload).at(-1)?.trim();
  if (!content) throw new Error("联网研究未返回可用证据文本");
  const parsed = researchOutputSchema.parse(JSON.parse(content.replace(/^```json\s*/i, "").replace(/\s*```$/, "")));
  return parsed.evidence.map((item) => ({
    title: item.title, source: item.publisher || new URL(item.url ?? "https://invalid.local").hostname,
    url: item.url, publisher: item.publisher, publishedAt: item.publishedAt,
    relevance: `${item.relevance}${item.excerpt ? `\n摘录：${item.excerpt}` : ""}`,
    status: item.url ? "retrieved" as const : "planned" as const
  }));
}

export function getResearchStatus() {
  const configured = Boolean(process.env.ARK_API_KEY?.trim());
  return { configured, provider: configured ? "volcengine-web-search" : "unconfigured", model: process.env.ARK_SEARCH_MODEL ?? "doubao-seed-2-0-lite-260215" };
}
