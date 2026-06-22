export interface ExtractionDecision {
  method: "native_text" | "doubao_vision";
  confidence: number;
  requiresHumanReview: boolean;
  reason: string;
}

const imageMimes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp", "image/tiff", "image/heic", "image/heif"]);

export function textQuality(text: string) {
  const compact = text.replace(/\s/g, "");
  if (!compact.length) return { score: 0, characters: 0, garbledRatio: 1 };
  const valid = compact.match(/[\u3400-\u9fffA-Za-z0-9，。；：、（）()《》“”"'\-_.]/g)?.length ?? 0;
  const replacement = compact.match(/[�□\u0000-\u0008]/g)?.length ?? 0;
  const validRatio = valid / compact.length;
  const garbledRatio = replacement / compact.length;
  const lengthScore = Math.min(1, compact.length / 500);
  return { score: Math.round(Math.max(0, (validRatio * 0.72 + lengthScore * 0.28 - garbledRatio) * 100)), characters: compact.length, garbledRatio };
}

export function decideExtraction(mimeType: string, nativeText = ""): ExtractionDecision {
  if (imageMimes.has(mimeType)) {
    return { method: "doubao_vision", confidence: 100, requiresHumanReview: false, reason: "输入为图片，按业务规则强制使用豆包视觉模型识别并保留原图。" };
  }
  const quality = textQuality(nativeText);
  if (mimeType === "application/pdf" && (quality.characters < 200 || quality.score < 72 || quality.garbledRatio > 0.015)) {
    return { method: "doubao_vision", confidence: 92, requiresHumanReview: true, reason: `PDF 原生文本质量不足（${quality.characters} 字，质量 ${quality.score}/100），判定为扫描件或异常编码，转逐页视觉识别。` };
  }
  if (mimeType.includes("wordprocessingml") && quality.characters < 80) {
    return { method: "doubao_vision", confidence: 78, requiresHumanReview: true, reason: "DOCX 可提取文本过少，可能以扫描图为主，需要渲染后视觉识别。" };
  }
  return { method: "native_text", confidence: quality.score, requiresHumanReview: quality.score < 85, reason: `原生文本可用（${quality.characters} 字，质量 ${quality.score}/100），无需 OCR，避免视觉识别引入误差。` };
}

export function isImageMime(mimeType?: string) {
  return Boolean(mimeType && imageMimes.has(mimeType));
}
