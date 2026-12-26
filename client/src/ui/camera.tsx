// 場景鏡頭：全景之外，可以切到某一塊近看。座標是場景的邏輯座標（和繪圖一樣）。
import type { RefObject } from "preact";
import { useEffect, useState } from "preact/hooks";

export interface Cam {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const cam = (id: string, label: string, x: number, y: number, w: number, h: number): Cam => ({ id, label, x, y, w, h });

interface World {
  scale: { set(v: number): void };
  position: { set(x: number, y: number): void };
}

/**
 * 把場景擺進畫布。沒選鏡頭＝整個場景置中（放大倍率取 0.25 的倍數，像素才整齊）；
 * 選了鏡頭＝放大到那一塊，並且不露出場景外面。
 */
export function placeWorld(world: World, sw: number, sh: number, W: number, H: number, c: Cam | null): void {
  const fit = Math.min(sw / W, sh / H);
  const full = fit >= 1 ? Math.floor(fit * 4) / 4 : fit;
  const sc = c ? Math.max(full, Math.min(sw / c.w, sh / c.h)) : full;
  const axis = (screen: number, size: number, center: number) => {
    const len = size * sc;
    if (len <= screen) return (screen - len) / 2;
    return Math.min(0, Math.max(screen - len, screen / 2 - center * sc));
  };
  world.scale.set(sc);
  world.position.set(Math.round(axis(sw, W, c ? c.x + c.w / 2 : W / 2)), Math.round(axis(sh, H, c ? c.y + c.h / 2 : H / 2)));
}

/** 鏡頭切換列。cams 只放可看的區塊（不含全景） */
export function CameraBar({ stage, cams }: { stage: RefObject<{ setCamera(c: Cam | null): void } | null>; cams: Cam[] }) {
  const [id, setId] = useState("");
  const cur = cams.find((c) => c.id === id) ?? null;
  // 場景內容變了（多蓋一間），鏡頭範圍跟著更新
  useEffect(() => {
    stage.current?.setCamera(cur);
  }, [cur?.id, cur?.x, cur?.y, cur?.w, cur?.h]);
  if (cams.length === 0) return null;
  return (
    <div class="cam-bar" role="group" aria-label="鏡頭">
      {[{ id: "", label: "全景" }, ...cams].map((c) => (
        <button key={c.id} type="button" class={`btn btn-sm ${(cur?.id ?? "") === c.id ? "btn-primary" : "btn-ghost"}`} onClick={() => setId(c.id)}>
          🎥 {c.label}
        </button>
      ))}
    </div>
  );
}
