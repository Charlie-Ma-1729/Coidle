import { useEffect, useMemo, useState } from "preact/hooks";
import { GEO_PREF_BY_ID, GEO_POWER_AREAS, GEO_REGIONS, PREF_IDS, type GeoGroup } from "@coidle/shared";
import { GeoMapView } from "./GeoMapView";
import type { GeoCircle, GeoHit, GeoLink, GeoPin, GeoViewSpec, GeoWeatherKind } from "./types";

/** 開發用示範（假資料）：client/geomap-demo.html。三種接法：物流／飯店溫泉／電力 */
type Mode = "logistics" | "hotel" | "energy";

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
};
const P = (id: keyof typeof GEO_PREF_BY_ID): { lon: number; lat: number } => ({ lon: GEO_PREF_BY_ID[id].lon, lat: GEO_PREF_BY_ID[id].lat });

function logistics(): { pins: GeoPin[]; links: GeoLink[]; circles: GeoCircle[]; values: Record<string, number> } {
  const hubs: [string, string, keyof typeof GEO_PREF_BY_ID, number][] = [
    ["osaka-hub", "大阪總站", "osaka", 0.92], ["tokyo", "東京轉運", "tokyo", 0.8], ["nagoya", "名古屋", "aichi", 0.55], ["fukuoka", "福岡", "fukuoka", 0.6],
    ["sapporo", "札幌", "hokkaido", 0.35], ["sendai", "仙台", "miyagi", 0.45], ["hiroshima", "廣島", "hiroshima", 0.4], ["okinawa", "那霸", "okinawa", 0.2],
  ];
  const pins: GeoPin[] = hubs.map(([id, label, pref, load], i) => ({ id, label, sub: `稼動 ${Math.round(load * 100)}%`, ...P(pref), icon: i === 0 ? "warehouse" : id === "okinawa" ? "port" : "box", color: i === 0 ? 0xffc857 : 0x59d6a0, size: i === 0 ? 1.4 : 1, ring: load, priority: i === 0 ? 50 : 10, alert: load > 0.9 ? "warn" : undefined, pulse: i === 1 ? "t" : undefined }));
  const links: GeoLink[] = [
    { id: "l1", from: "osaka-hub", to: "tokyo", flow: 0.95, mover: "truck", both: true, state: "ok", label: "東名・新東名" },
    { id: "l2", from: "osaka-hub", to: "nagoya", flow: 0.6, mover: "truck", both: true },
    { id: "l3", from: "osaka-hub", to: "hiroshima", flow: 0.5, mover: "truck" },
    { id: "l4", from: "hiroshima", to: "fukuoka", flow: 0.45, mover: "truck", state: "warn" },
    { id: "l5", from: "tokyo", to: "sendai", flow: 0.5, mover: "truck" },
    { id: "l6", from: "sendai", to: "sapporo", flow: 0.25, mover: "ship", state: "ok", dashed: true },
    { id: "l7", from: "osaka-hub", to: "okinawa", flow: 0.2, mover: "ship", state: "idle" },
  ];
  const values: Record<string, number> = {};
  for (const r of GEO_REGIONS) values[r.id] = 20 + Math.round(hash(r.id) * 75);
  return { pins, links, circles: [{ id: "c1", ...P("osaka"), radiusKm: 60, color: 0xffc857, dashed: true, label: "當日配送圈" }], values };
}

function hotel(): { pins: GeoPin[]; values: Record<string, number> } {
  const sites: [string, string, keyof typeof GEO_PREF_BY_ID, "hotel" | "onsen" | "drill", number, number, number][] = [
    ["h1", "梅田旗艦", "osaka", "hotel", 0, 0, 0], ["h2", "京都祇園", "kyoto", "hotel", 0, 0.01, 0.02], ["o1", "有馬溫泉", "hyogo", "onsen", 0.2, -0.2, 0], ["o2", "白濱溫泉", "wakayama", "onsen", 0.3, -0.05, 0], ["o3", "別府", "oita", "onsen", 0, 0, 0],
    ["d1", "試掘中", "nagano", "drill", 0, 0, 0], ["h3", "札幌", "hokkaido", "hotel", 0, 0, 0], ["o4", "登別", "hokkaido", "onsen", 0.9, -0.5, 0], ["d2", "候補地", "kumamoto", "drill", 0.1, 0.1, 0],
  ];
  const pins: GeoPin[] = sites.map(([id, label, pref, icon, dx, dy], i) => ({ id, label, sub: icon === "drill" ? "挖掘候補" : icon === "onsen" ? "溫泉 62°C" : `住房率 ${60 + Math.round(hash(id) * 35)}%`, lon: P(pref).lon + dx, lat: P(pref).lat + dy, icon, color: icon === "onsen" ? 0xff9f6b : icon === "drill" ? 0xb59cff : 0x7cc4ff, dim: id === "d2", ring: icon === "hotel" ? 0.55 + hash(id) * 0.4 : undefined, priority: 10 - i, pulse: id === "o1" ? "e1" : undefined }));
  const values: Record<string, number> = {};
  for (const id of PREF_IDS) values[id] = Math.round(35 + hash(id) * 60);
  return { pins, values };
}

function energy(): { pins: GeoPin[]; links: GeoLink[]; circles: GeoCircle[]; values: Record<string, number> } {
  const values: Record<string, number> = { hokkaido: 0.4, tohoku: 0.3, tokyo: 0.95, chubu: 0.62, hokuriku: 0.2, kansai: 0.78, chugoku: 0.35, shikoku: 0.25, kyushu: 0.12, okinawa: 0.7 };
  const pins: GeoPin[] = [
    { id: "p1", label: "大阪灣火力", ...P("osaka"), lat: 34.62, lon: 135.4, icon: "plant", color: 0xffc857, size: 1.3, priority: 60, ring: 0.8 },
    { id: "p2", label: "九州太陽光", lon: 131.0, lat: 33.0, icon: "sun", color: 0xffe08a, priority: 20 },
    { id: "p3", label: "北海道風力", lon: 141.6, lat: 43.3, icon: "wind", color: 0x7ee3c5, priority: 20 },
    { id: "p4", label: "東京需要", ...P("tokyo"), icon: "bolt", color: 0xf2514a, alert: "danger", priority: 70, size: 1.2, sub: "缺 −420MW" },
    { id: "p5", label: "名古屋", ...P("aichi"), icon: "bolt", color: 0xf5c451, alert: "warn", priority: 30, sub: "缺 −90MW" },
  ];
  const links: GeoLink[] = [
    { id: "e1", from: "p1", to: "p4", flow: 0.9, mover: "bolt", state: "ok", label: "東西連接 FC 90萬kW", speed: 1.6 },
    { id: "e2", from: "p1", to: "p5", flow: 0.5, mover: "bolt", state: "ok" },
    { id: "e3", from: "p2", to: "p1", flow: 0.4, mover: "bolt", state: "warn" },
    { id: "e4", from: "p3", to: "p4", flow: 0.3, mover: "bolt", state: "idle", dashed: true },
  ];
  return { pins, links, circles: [{ id: "oc", lon: 139.69, lat: 35.69, radiusKm: 55, color: 0xf2514a, alpha: 0.16, dashed: true, label: "停電風險圈" }], values };
}

export function GeoMapDemo() {
  const [mode, setMode] = useState<Mode>((location.hash.slice(1) as Mode) || "logistics");
  const [view, setView] = useState<GeoViewSpec>(location.hash.includes("kinki") ? "kinki" : "japan");
  const [group, setGroup] = useState<GeoGroup>(mode === "energy" ? "power" : "prefecture");
  const [minute, setMinute] = useState(12 * 60);
  const [weather, setWeather] = useState<GeoWeatherKind>("clear");
  const [playing, setPlaying] = useState(false);
  const [picked, setPicked] = useState<GeoHit | null>(null);
  const [pulse, setPulse] = useState(0);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setMinute((m) => (m + 12) % 1440), 200);
    return () => clearInterval(t);
  }, [playing]);
  useEffect(() => {
    const t = setInterval(() => setPulse((n) => n + 1), 4000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setGroup(mode === "energy" ? "power" : mode === "logistics" ? "region" : "prefecture");
    setPicked(null);
  }, [mode]);

  const data = useMemo(() => (mode === "logistics" ? logistics() : mode === "hotel" ? hotel() : energy()), [mode]);
  const pins = useMemo(() => data.pins.map((p) => (p.pulse ? { ...p, pulse: `${p.pulse}${pulse}` } : p)), [data, pulse]);
  const links: GeoLink[] = "links" in data ? (data.links as GeoLink[]) : [];
  const circles: GeoCircle[] = "circles" in data ? (data.circles as GeoCircle[]) : [];
  const values = data.values;

  const choropleth =
    mode === "energy"
      ? { values, scale: "shortage" as const, domain: [0, 1] as [number, number], legend: { title: "電力供需（紅＝缺電、藍＝過剩）", lo: "過剩", hi: "缺電" }, format: (v: number) => (v > 0.66 ? "缺電" : v < 0.34 ? "過剩" : "平衡") }
      : mode === "logistics"
        ? { values, scale: "seq" as const, domain: [0, 100] as [number, number], legend: { title: "分區負載 %", lo: "0", hi: "100" }, format: (v: number) => `${v}%` }
        : { values, scale: "occupancy" as const, domain: [30, 100] as [number, number], legend: { title: "住房率 %", lo: "30", hi: "100" }, format: (v: number) => `${v}%` };

  const btn = (on: boolean) => ({ style: { padding: "5px 10px", borderRadius: 8, border: "1px solid #3a4a73", background: on ? "#2b4a8c" : "#121a33", color: "#e6eefc", cursor: "pointer", fontFamily: "inherit" } });
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh", background: "#05070f", color: "#e6eefc", fontFamily: '"Microsoft JhengHei",system-ui,sans-serif' }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: 8, alignItems: "center", fontSize: 13 }}>
        {(["logistics", "hotel", "energy"] as Mode[]).map((m) => (
          <button key={m} {...btn(mode === m)} onClick={() => setMode(m)}>{m === "logistics" ? "物流" : m === "hotel" ? "飯店溫泉" : "電力"}</button>
        ))}
        <span>｜分組</span>
        {(["prefecture", "region", "power"] as GeoGroup[]).map((g) => (
          <button key={g} {...btn(group === g)} onClick={() => setGroup(g)}>{g === "prefecture" ? "縣" : g === "region" ? "地方" : "電力管內"}</button>
        ))}
        <span>｜</span>
        {(["clear", "rain", "snow", "cloud"] as GeoWeatherKind[]).map((w) => (
          <button key={w} {...btn(weather === w)} onClick={() => setWeather(w)}>{w === "clear" ? "晴" : w === "rain" ? "雨" : w === "snow" ? "雪" : "雲"}</button>
        ))}
        <button {...btn(playing)} onClick={() => setPlaying(!playing)}>{playing ? "暫停時間" : "播放時間"}</button>
        <input type="range" min={0} max={1439} value={minute} onInput={(e) => setMinute(+(e.target as HTMLInputElement).value)} />
        <span>{String(Math.floor(minute / 60)).padStart(2, "0")}:{String(minute % 60).padStart(2, "0")}</span>
        <span style={{ marginLeft: 8, opacity: 0.8 }}>選取：{picked ? (picked.kind === "sea" ? "海" : picked.kind === "region" ? `${picked.id}` : `${picked.kind}:${picked.id}`) : "—"}</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: "0 8px 8px" }}>
        <GeoMapView
          groupBy={group}
          choropleth={mode === "hotel" && group !== "prefecture" ? { ...choropleth, values: Object.fromEntries(GEO_POWER_AREAS.map((a) => [a.id, 50])) } : choropleth}
          pins={pins}
          links={links}
          circles={circles}
          layers={{ freqLine: mode === "energy" }}
          view={view}
          minute={minute}
          weather={weather}
          selected={picked}
          onPick={setPicked}
        />
      </div>
      <div style={{ padding: "0 8px 8px", fontSize: 12, opacity: 0.7 }}>
        視角：<button {...btn(view === "japan")} onClick={() => setView("japan")}>全日本</button> <button {...btn(view === "kinki")} onClick={() => setView("kinki")}>近畿</button>
      </div>
    </div>
  );
}
