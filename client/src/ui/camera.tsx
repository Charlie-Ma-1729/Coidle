// 場景鏡頭：全景之外，可以切到某一塊近看。座標是場景的邏輯座標（和繪圖一樣）。
import { createContext, type ComponentChildren, type RefObject } from "preact";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

/** 事業的據點鏡位：有提供時，鏡頭列改成「進到某個據點裡面」，不再只是把全景放大 */
export interface Places {
  list: { id: string; icon: string; name: string; alert: boolean }[];
  render(id: string): ComponentChildren;
}
export const PlacesContext = createContext<Places | null>(null);

/** 蓋在原場景上面的據點內部（原場景只是藏起來，Pixi 不重建） */
function PlaceBar({ places }: { places: Places }) {
  const [id, setId] = useState("");
  const bar = useRef<HTMLDivElement>(null);
  const cur = places.list.find((p) => p.id === id);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const stage = bar.current?.nextElementSibling as HTMLElement | null;
    if (!stage) return;
    setHeight(stage.offsetHeight);
    stage.style.visibility = cur ? "hidden" : "";
    return () => void (stage.style.visibility = "");
  }, [cur?.id]);
  return (
    <div ref={bar} style={{ position: "relative" }}>
      <div class="cam-bar" role="group" aria-label="鏡位">
        {[{ id: "", icon: "🗺️", name: "全景", alert: false }, ...places.list].map((p) => (
          <button key={p.id} type="button" class={`btn btn-sm ${(cur?.id ?? "") === p.id ? "btn-primary" : "btn-ghost"}`} onClick={() => setId(p.id)}>
            {p.icon} {p.name}
            {p.alert ? " ❗" : ""}
          </button>
        ))}
      </div>
      {cur && <div style={{ position: "absolute", top: "100%", left: 0, right: 0, height, zIndex: 5, overflow: "hidden" }}>{places.render(cur.id)}</div>}
    </div>
  );
}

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
  const places = useContext(PlacesContext);
  const [id, setId] = useState("");
  const cur = cams.find((c) => c.id === id) ?? null;
  // 場景內容變了（多蓋一間），鏡頭範圍跟著更新
  useEffect(() => {
    stage.current?.setCamera(cur);
  }, [cur?.id, cur?.x, cur?.y, cur?.w, cur?.h]);
  if (places && places.list.length > 0) return <PlaceBar places={places} />;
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
