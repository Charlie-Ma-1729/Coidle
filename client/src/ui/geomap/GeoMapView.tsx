import { useEffect, useRef, useState } from "preact/hooks";
import { GEO_PREF_BY_ID, groupName } from "@coidle/shared";
import type { GeoMapScene } from "./geomapScene";
import { SCALES, choroplethDomain, colorScale, cssHex } from "./geomapModel";
import type { GeoHit, GeoMapProps, GeoView } from "./types";
import "./geomap.css";

function defaultTip(hit: GeoHit, p: GeoMapProps): string | null {
  if (hit.kind === "pin") {
    const pin = p.pins?.find((x) => x.id === hit.id);
    return pin ? [pin.label ?? pin.id, pin.sub].filter(Boolean).join("　") : null;
  }
  if (hit.kind === "link") return p.links?.find((x) => x.id === hit.id)?.label ?? null;
  if (hit.kind === "circle") return p.circles?.find((x) => x.id === hit.id)?.label ?? null;
  if (hit.kind === "region") {
    const group = p.groupBy ?? "prefecture";
    const st = p.regions?.[hit.id];
    const name = st?.label ?? groupName(group, hit.id);
    const v = p.choropleth?.values[hit.id];
    const val = v !== undefined && p.choropleth?.format ? p.choropleth.format(v, hit.id) : st?.sub;
    const extra = group !== "prefecture" ? `（${GEO_PREF_BY_ID[hit.pref].short}）` : "";
    return val ? `${name}${extra}　${val}` : `${name}${extra}`;
  }
  return null;
}

/**
 * 共用日本互動地圖（Pixi）。進到有地圖的頁面才載入 Pixi，離開就銷毀。
 * 三個事業只靠 props 資料驅動；介面說明見 docs/geomap.md。
 */
export function GeoMapView(props: GeoMapProps) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GeoMapScene | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [hint, setHint] = useState(false);
  const hintTimer = useRef<number | undefined>(undefined);
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);

  useEffect(() => {
    let dead = false;
    void import("./geomapScene").then(async ({ GeoMapScene }) => {
      if (dead || !host.current) return;
      const sc = await GeoMapScene.create(host.current, {
        onHover: (hit, x, y) => {
          const p = latest.current;
          const text = hit ? (p.tooltip ? p.tooltip(hit) : defaultTip(hit, p)) : null;
          setTip((old) => (text ? { text, x, y } : old ? null : old));
        },
        onPick: (hit) => latest.current.onPick?.(hit),
        onView: (v: GeoView) => latest.current.onViewChange?.(v),
        onWheelBlocked: () => {
          setHint(true);
          window.clearTimeout(hintTimer.current);
          hintTimer.current = window.setTimeout(() => setHint(false), 1400);
        },
      });
      if (dead) return sc.destroy();
      scene.current = sc;
      sc.setProps(latest.current);
    });
    return () => {
      dead = true;
      window.clearTimeout(hintTimer.current);
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  // 每次 render 都把最新資料交給場景（場景自己比對、只重畫有變的）
  useEffect(() => {
    scene.current?.setProps(props);
  });

  const ch = props.choropleth;
  const dom = ch ? choroplethDomain(ch) : null;
  const ctl = props.controls !== false;
  const sc = ch?.scale ?? "heat";
  const stops = Array.from({ length: 9 }, (_, i) => cssHex(colorScale(sc, i / 8)));
  void SCALES;

  return (
    <div class={`gm-root ${props.class ?? ""}`} role="img" aria-label={props.ariaLabel ?? "日本地圖"}>
      <div class="gm-host" ref={host} />
      {hint ? <div class="gm-hint">按住 Ctrl（Mac 為 ⌘）並滾動滾輪來縮放</div> : null}
      {tip ? (
        <div class="gm-tip" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </div>
      ) : null}
      {ch?.legend && dom ? (
        <div class="gm-legend">
          <b>{ch.legend.title}</b>
          <i style={{ background: `linear-gradient(90deg, ${stops.join(",")})` }} />
          <span>
            <em>{ch.legend.lo ?? String(Math.round(dom.lo))}</em>
            {ch.legend.mid ? <em>{ch.legend.mid}</em> : null}
            <em>{ch.legend.hi ?? String(Math.round(dom.hi))}</em>
          </span>
        </div>
      ) : null}
      {ctl ? (
        <div class="gm-ctl">
          <button type="button" aria-label="放大" onClick={() => scene.current?.zoomBy(1.6)}>＋</button>
          <button type="button" aria-label="縮小" onClick={() => scene.current?.zoomBy(1 / 1.6)}>－</button>
          {typeof props.controls === "object" && props.controls.japan === false ? null : (
            <button type="button" class="wide" onClick={() => scene.current?.moveTo("japan")}>全日本</button>
          )}
          {typeof props.controls === "object" && props.controls.kinki === false ? null : (
            <button type="button" class="wide" onClick={() => scene.current?.moveTo("kinki")}>近畿</button>
          )}
        </div>
      ) : null}
    </div>
  );
}
