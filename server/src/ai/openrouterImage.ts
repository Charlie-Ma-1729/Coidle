// OpenRouter 生圖（POST /api/v1/images）。金鑰只從呼叫端傳入，這裡不記錄、不輸出。
import { LlmError } from "./openrouter";

export interface ImageRequest {
  apiKey: string;
  model: string;
  prompt: string;
  aspect: "1:1" | "21:9";
  /** 支援的模型可指定輸出格式（檔案小很多） */
  webp?: boolean;
  fetchImpl?: typeof fetch;
}

export interface ImageResult {
  data: Buffer;
  mime: string;
  costUsd: number | null;
}

export type ImageFn = (r: ImageRequest) => Promise<ImageResult>;

export const generateImage: ImageFn = async (r) => {
  const f = r.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await f("https://openrouter.ai/api/v1/images", {
      method: "POST",
      headers: { authorization: `Bearer ${r.apiKey}`, "content-type": "application/json", "x-title": "Coidle" },
      body: JSON.stringify({ model: r.model, prompt: r.prompt, aspect_ratio: r.aspect, ...(r.model.startsWith("openai/") ? { quality: "high" } : {}), ...(r.webp ? { output_format: "webp", output_compression: 82 } : {}) }),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (e) {
    throw new LlmError(`連不到 OpenRouter：${e instanceof Error ? e.name : "error"}`);
  }
  const body = (await res.json().catch(() => null)) as { data?: { b64_json?: string; media_type?: string }[]; usage?: { cost?: number }; error?: { message?: string } } | null;
  const img = body?.data?.[0];
  if (!res.ok || !img?.b64_json) throw new LlmError(`生圖失敗（HTTP ${res.status}）${body?.error?.message ?? ""}`.slice(0, 200), res.status);
  const mime = /^image\/(png|jpeg|webp)$/.test(img.media_type ?? "") ? img.media_type! : "image/png";
  return { data: Buffer.from(img.b64_json, "base64"), mime, costUsd: body?.usage?.cost ?? null };
};
