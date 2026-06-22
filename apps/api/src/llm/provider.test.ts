import { describe, expect, it, vi } from "vitest";
import { DeepSeekProvider } from "./provider.js";

describe("DeepSeekProvider", () => {
  it("uses the official chat endpoint and parses JSON output", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '{"ok":true}' } }]
    }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
    const provider = new DeepSeekProvider({ apiKey: "test-key", model: "deepseek-v4-pro", fetchImpl });

    const result = await provider.complete<{ ok: boolean }>({
      task: "analyze", traceId: "trace-1", responseSchema: { type: "object" },
      messages: [{ role: "user", content: "输出 JSON" }]
    });

    expect(result).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0];
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("deepseek-v4-pro");
    expect(body.response_format).toEqual({ type: "json_object" });
  });

  it("does not retry authentication failures", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { message: "Unauthorized" } }), {
      status: 401, headers: { "content-type": "application/json" }
    })) as unknown as typeof fetch;
    const provider = new DeepSeekProvider({ apiKey: "bad-key", fetchImpl });

    await expect(provider.complete({ task: "analyze", traceId: "trace-2", responseSchema: {}, messages: [] })).rejects.toThrow("401");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
