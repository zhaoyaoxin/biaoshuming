import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { DoubaoVisionProvider } from "./vision-provider.js";

describe("DoubaoVisionProvider", () => {
  it("sends the image to the requested 32k vision model and validates JSON", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      documentKind: "business_license", rawText: "营业执照", fields: { companyName: "测试公司" }, confidence: 96,
      legible: true, cropped: false, blurred: false, rotated: false, warnings: []
    }) } }] }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
    const image = await sharp({ create: { width: 50, height: 50, channels: 3, background: "white" } }).png().toBuffer();
    const provider = new DoubaoVisionProvider({ apiKey: "test-key", model: "doubao-1-5-vision-pro-32k-250115", fetchImpl });

    const result = await provider.analyzePage(image, 1, 1);
    expect(result.documentKind).toBe("business_license");
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0];
    expect(url).toBe("https://ark.cn-beijing.volces.com/api/v3/chat/completions");
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("doubao-1-5-vision-pro-32k-250115");
    expect(body.messages[1].content[0].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
    expect(body.messages[1].content[0].image_url.detail).toBe("high");
  });

  it("normalizes an empty document kind without discarding OCR content", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      documentKind: "", rawText: "可用识别文本", fields: {}, confidence: 88,
      legible: true, cropped: false, blurred: false, rotated: false, warnings: []
    }) } }] }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
    const image = await sharp({ create: { width: 20, height: 20, channels: 3, background: "white" } }).png().toBuffer();
    const result = await new DoubaoVisionProvider({ apiKey: "test-key", fetchImpl }).analyzePage(image, 1, 1);
    expect(result.documentKind).toBe("unknown");
    expect(result.rawText).toBe("可用识别文本");
  });

  it("retries once when the first JSON response is truncated", async () => {
    const valid = { documentKind: "certificate", rawText: "资质证书", fields: {}, confidence: 90, legible: true, cropped: false, blurred: false, rotated: false, warnings: [] };
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '{"documentKind":"certificate","rawText":"未闭合' } }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(valid) } }] }), { status: 200 })) as unknown as typeof fetch;
    const image = await sharp({ create: { width: 20, height: 20, channels: 3, background: "white" } }).png().toBuffer();
    const result = await new DoubaoVisionProvider({ apiKey: "test-key", fetchImpl }).analyzePage(image, 1, 1);
    expect(result.rawText).toBe("资质证书");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String(vi.mocked(fetchImpl).mock.calls[1][1]?.body));
    expect(secondBody.max_tokens).toBe(12_000);
  });
});
