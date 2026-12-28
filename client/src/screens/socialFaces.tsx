// 町聲的頭像與橫幅：誰有圖、畫哪一格；玩家自己上傳（先在瀏覽器裁切縮小）。
import { signal } from "@preact/signals";
import { useRef } from "preact/hooks";
import { api, type SocialFaces } from "../api";
import { groupPage, mallId, state, toast } from "../store";

/** 現在用哪個集團／事業帳號發言（null＝目前的商場） */
export const actingAs = signal<{ key: string; name: string; mall: number } | null>(null);
/** 所在頁面的官方帳號：集團首頁＝集團、事業畫面＝該事業；商場回 undefined（伺服器預設就是商場） */
export const pageLock = (): string | undefined => {
  const s = state.value;
  const id = mallId.value;
  if (!s?.group || id === null) return undefined;
  const page = groupPage.value;
  if (page === "home" || (s.hq && page === "mall")) return `g:${id}`;
  return page === "mall" ? undefined : `v:${id}:${page}`;
};
/** 只能在「這一頁的官方帳號」和個人帳號之間切換 */
export const actingKey = (): string | undefined => {
  const picked = actingAs.value && actingAs.value.mall === mallId.value ? actingAs.value.key : undefined;
  return picked?.startsWith("u:") ? picked : pageLock();
};

export const faces = signal<SocialFaces>({ faces: {}, pending: [], rejected: [] });
let loadedAt = 0;
let loadedFor = "";

export function loadFaces(force = false): void {
  const id = mallId.value;
  const as = actingKey();
  const want = `${id}:${as ?? ""}`;
  if (id === null || (!force && loadedFor === want && Date.now() - loadedAt < 5 * 60_000)) return;
  loadedFor = want;
  loadedAt = Date.now();
  api.socialFaces(id, as).then(
    (f) => (faces.value = f),
    () => (loadedAt = 0),
  );
}

const src = (art: number) => `/api/social/art/${art}`;

/** 頭像圖片（沒有就回 null，用預設的字母頭像）。cell ≥ 0＝2×2 大圖裡的那一格，放大一點蓋掉格線 */
export function faceImage(key: string) {
  const a = faces.value.faces[key]?.a;
  if (!a) return null;
  const [art, cell] = a;
  return <img src={src(art)} alt="" loading="lazy" style={cell < 0 ? { width: "100%", height: "100%", objectFit: "cover" } : { width: "220%", left: `${-((cell % 2) * 110 + 5)}%`, top: `${-(Math.floor(cell / 2) * 110 + 5)}%` }} />;
}

export function Banner({ k }: { k: string }) {
  const b = faces.value.faces[k]?.b;
  return <div class="sx-banner">{b !== undefined && <img src={src(b)} alt="" loading="lazy" />}</div>;
}

const SIZE = { a: [256, 256], b: [960, 320] } as const;
const MAX_URL = 60_000;

/** 置中裁切成固定比例、縮小，轉成 data URL */
async function shrink(file: File, slot: "a" | "b"): Promise<string> {
  const bmp = await createImageBitmap(file);
  const [w, h] = SIZE[slot];
  // 正式站的 nginx 只收 64KB 以內的請求：先試 WebP（小很多；不支援的瀏覽器退回 JPEG），還是太大就把尺寸縮小
  for (const scale of [1, 0.75, 0.55, 0.4]) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const k = Math.max(canvas.width / bmp.width, canvas.height / bmp.height);
    canvas.getContext("2d")!.drawImage(bmp, (canvas.width - bmp.width * k) / 2, (canvas.height - bmp.height * k) / 2, bmp.width * k, bmp.height * k);
    for (const q of [0.86, 0.7, 0.55]) {
      let url = canvas.toDataURL("image/webp", q);
      if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", q);
      if (url.length < MAX_URL) return url;
    }
  }
  throw new Error("圖片太大，換一張試試");
}

export function FaceEditor({ k }: { k: string }) {
  const inputs = { a: useRef<HTMLInputElement>(null), b: useRef<HTMLInputElement>(null) };
  const save = async (slot: "a" | "b", file: File | null) => {
    const id = mallId.value;
    if (id === null) return;
    try {
      await api.socialArt(id, slot, file ? await shrink(file, slot) : null, actingKey());
      loadFaces(true);
      // 審核通常幾秒就好，再讀兩次讓結果自己出現
      if (file) for (const ms of [8_000, 30_000]) setTimeout(() => loadFaces(true), ms);
      toast(file ? "上傳了，審核通過後大家就看得到" : "換回預設了", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "失敗了", "error");
    }
  };
  return (
    <div class="sx-face-edit">
      {(["a", "b"] as const).map((slot) => {
        const label = slot === "a" ? "頭像" : "橫幅";
        const has = slot === "a" ? faces.value.faces[k]?.a : faces.value.faces[k]?.b;
        return (
          <span key={slot}>
            <input
              ref={inputs[slot]}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              aria-label={`上傳${label}`}
              onChange={(e) => {
                const el = e.target as HTMLInputElement;
                if (el.files?.[0]) void save(slot, el.files[0]);
                el.value = "";
              }}
            />
            <button type="button" class="sx-mini" onClick={() => inputs[slot].current?.click()}>
              換{label}
            </button>
            {has !== undefined && (
              <button type="button" class="sx-mini" onClick={() => void save(slot, null)}>
                移除
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}
