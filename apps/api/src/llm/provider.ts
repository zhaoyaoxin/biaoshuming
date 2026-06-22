export interface ModelMessage {
  role: "system" | "user";
  content: string;
}

export interface ModelRequest {
  task: "analyze" | "research" | "draft" | "review";
  messages: ModelMessage[];
  responseSchema: Record<string, unknown>;
  traceId: string;
  maxTokens?: number;
}

export interface ModelProvider {
  complete<T>(request: ModelRequest): Promise<T>;
}

export class UnconfiguredModelProvider implements ModelProvider {
  async complete<T>(): Promise<T> {
    throw new Error("DeepSeek 尚未配置，真实模型任务已被阻断。");
  }
}

interface DeepSeekProviderOptions {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface DeepSeekResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  error?: { message?: string; type?: string };
}

const retryable = new Set([408, 409, 429, 500, 502, 503, 504]);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class DeepSeekProvider implements ModelProvider {
  readonly name = "deepseek";
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: DeepSeekProviderOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? "https://api.deepseek.com").replace(/\/$/, "");
    this.model = options.model ?? "deepseek-v4-pro";
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async complete<T>(request: ModelRequest): Promise<T> {
    const schemaInstruction = `只输出一个有效 JSON 对象，不要使用 Markdown 代码围栏。输出必须符合以下 JSON Schema：\n${JSON.stringify(request.responseSchema)}`;
    const body = {
      model: this.model,
      messages: [...request.messages, { role: "system", content: schemaInstruction }],
      response_format: { type: "json_object" },
      thinking: { type: "enabled" },
      reasoning_effort: request.task === "draft" ? "high" : "medium",
      temperature: request.task === "draft" ? 0.35 : 0.1,
      max_tokens: request.maxTokens ?? 8192,
      stream: false
    };

    let lastError = "DeepSeek API 请求失败";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs)
        });
        const payload = await response.json() as DeepSeekResponse;
        if (!response.ok) {
          lastError = `DeepSeek API ${response.status}: ${payload.error?.message ?? "请求失败"}`;
          if (retryable.has(response.status) && attempt < 2) {
            await wait(600 * 2 ** attempt);
            continue;
          }
          throw new Error(lastError);
        }
        const content = payload.choices?.[0]?.message?.content?.trim();
        if (!content) throw new Error("DeepSeek API 返回了空内容");
        return JSON.parse(content.replace(/^```json\s*/i, "").replace(/\s*```$/, "")) as T;
      } catch (error) {
        lastError = error instanceof Error ? error.message : lastError;
        if (attempt < 2 && (error instanceof TypeError || error instanceof DOMException)) {
          await wait(600 * 2 ** attempt);
          continue;
        }
        throw new Error(lastError);
      }
    }
    throw new Error(lastError);
  }
}
