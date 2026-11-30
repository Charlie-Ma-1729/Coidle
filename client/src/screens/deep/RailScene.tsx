// 私鐵（rail）的專屬畫面：沿線動態場景＋工程與營運面板。規則見 shared/src/game/rail.ts；設計見 docs/venture-rail.md。
import { calendarDay, dayOfTick, dayWeather, railOf, RAIL, RAIL_ROUTES, RAIL_ROUTE_IDS, railCanExtend, railNetOf, railPlannedSegs, RAIL_NODE_BY_ID as NODE_BY_ID, timeInfo, assetOf } from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { RailMap } from "./RailMap";
import { RailStageView } from "./RailStageView";
import { snapshotOf } from "./RailStage.sim";

const ASSET_NAMES: Record<string, string> = { tracks: "區間", stations: "車站", trains: "編成" };
const COSTS: Record<string, number> = { tracks: 6_000_000, stations: 3_000_000, trains: 5_000_000 };
const SERVICE = ["", "疏（每編成 8 趟）", "標準（12 趟）", "密（16 趟）"];

export function RailScene({ s, spec, v, vkey }: DeepSceneProps) {
  const st = railOf(v);
  const today = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const wx = dayWeather(today);
  const input = snapshotOf(v, { day: today, minute: clock.hour * 60 + clock.minute, weather: wx.kind }, !!v.event);
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  const queue = st.queue ?? [];
  const m = v.last?.m ?? {};
  const maxOf = (id: string): number => spec.assets.find((a) => a.id === id)?.max(s.level) ?? 0;
  const have = (id: string): number => assetOf(v, id);
  const planned = (id: string): number => have(id) + queue.filter((q) => q.asset === id).length;
  const lock = (id: string): string | null => {
    if (queue.length >= RAIL.maxQueue) return `同時施工最多 ${RAIL.maxQueue} 件`;
    if (planned(id) >= maxOf(id)) return "已達上限";
    if (id === "trains" && planned("trains") + 1 > planned("tracks") * 2) return "要先蓋區間";
    return null;
  };
  const net = railNetOf(v);
  const mapQueue = queue.map((q) => ({ ...q, progress: Math.max(0, Math.min(1, (today - q.start) / Math.max(1, q.due - q.start))) }));
  const plan = railPlannedSegs(v);
  const buildOnMap = (asset: "tracks" | "stations", args: { route?: string; node?: string }, ok: string): void => void act("build", { asset, ...args }, ok);
  const serv = st.service ?? 2;
  const contract = st.contract ?? 0;
  const running = assetOf(v, "tracks") > 0 && assetOf(v, "stations") >= 2 && assetOf(v, "trains") > 0;
  const off = calendarDay(today).offDay;
  return (
    <>
      <Card title="🗺️ 路線圖" right={<Chip tone={running ? (input.suspended ? "red" : "green") : "dim"}>{running ? (input.suspended ? "颱風停駛" : "營運中") : "尚未通車"}</Chip>}>
        <RailMap input={{ stage: input, net, queue: mapQueue }} eventSeq={today} build={buildOnMap} lock={lock} />
      </Card>
      <Card title="🚃 沿線實景" right={<Chip tone={running ? (input.suspended ? "red" : "green") : "dim"}>{running ? (input.suspended ? "颱風停駛" : "營運中") : "尚未通車"}</Chip>}>
        <div class="stack">
          <RailStageView input={input} />
          <p class="small dim">
            軌道一段段鋪出去，施工中的區段有吊車與進度條；通車後列車來回跑、月台上有乘客排隊（早晚尖峰人更多）。颱風停駛、下雨有雨絲；站前導流契約會讓車站旁的商場亮起光暈。{off ? "今天是假日，行楽客多。" : "今天是平日，通勤客多。"}
          </p>
        </div>
      </Card>
      <Card title="🏗️ 工程與營運">
        <div class="stack">
          <div class="kv-grid">
            <div>
              <small class="dim">昨日載客</small>
              <b>{Math.round(m.riders ?? 0).toLocaleString("en-US")} 人</b>
            </div>
            <div>
              <small class="dim">運能利用率</small>
              <b>{Math.round((m.util ?? 0) * 100)}%</b>
            </div>
            <div>
              <small class="dim">通勤／行楽</small>
              <b>
                {Math.round(m.commuters ?? 0)}／{Math.round(m.leisure ?? 0)}
              </b>
            </div>
          </div>
          {(["tracks", "stations", "trains"] as const).map((id) => {
            const err = lock(id);
            return (
              <div key={id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span class="small">
                  <b>{ASSET_NAMES[id]}</b>　已通車 {have(id)}／施工中 {queue.filter((q) => q.asset === id).length}／上限 {maxOf(id)}　工期 {RAIL.buildDays[id]} 天
                </span>
                {id === "tracks" ? (
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {RAIL_ROUTE_IDS.map((r) => {
                      const why = err ?? railCanExtend(r, net.segs, plan);
                      return (
                        <Btn key={r} small kind="primary" disabled={!!why} onClick={() => act("build", { asset: "tracks", route: r }, `已發包${RAIL_ROUTES[r].name}的區間`)}>
                          {why ? `${RAIL_ROUTES[r].name}：${why}` : `延伸${RAIL_ROUTES[r].name}（${net.segs[r]}／${RAIL_ROUTES[r].maxSegs}）${money(COSTS.tracks!)}`}
                        </Btn>
                      );
                    })}
                  </div>
                ) : (
                  <Btn small kind="primary" disabled={!!err} onClick={() => act("build", { asset: id }, `已發包${ASSET_NAMES[id]}`)}>
                    {err ?? `${id === "stations" ? "自動選址設站" : "發包"} ${money(COSTS[id]!)}`}
                  </Btn>
                )}
              </div>
            );
          })}
          {queue.length > 0 && (
            <div class="stack">
              <b class="small">施工中</b>
              {queue.map((q) => (
                <div key={q.id} class="row" style={{ justifyContent: "space-between", gap: 8 }}>
                  <span class="small">
                    {ASSET_NAMES[q.asset]}
                    {q.asset === "tracks" ? `（${RAIL_ROUTES[q.route ?? "a"].name}）` : q.node ? `（${NODE_BY_ID[q.node]?.name ?? q.node}）` : ""}　剩 {Math.max(0, q.due - today)} 天完工
                  </span>
                  <Btn small kind="ghost" onClick={() => act("cancelBuild", { id: q.id }, "已中止，退 50% 工程款")}>
                    中止（退 50%）
                  </Btn>
                </div>
              ))}
            </div>
          )}
          <div class="stack">
            <b class="small">班次密度</b>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {([1, 2, 3] as const).map((n) => (
                <Btn key={n} small kind={serv === n ? "primary" : "ghost"} onClick={() => act("setService", { level: n }, "已調整班次")}>
                  {SERVICE[n]}
                </Btn>
              ))}
            </div>
            <p class="small dim">班次越密運能越大，但車輛成本也越高（×1／×1.25／×1.6）。運能夠用就好；利用率常年低於 50% 代表編成買太多。</p>
          </div>
          <div class="stack">
            <b class="small">站前導流契約（商場客流加成）</b>
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {([0, 1, 2] as const).map((n) => (
                <Btn key={n} small kind={contract === n ? "primary" : "ghost"} onClick={() => act("setContract", { tier: n }, "已調整契約")}>
                  {n === 0 ? "不簽" : n === 1 ? `標準 +1.5%（${money(RAIL.contractFee[1]!)}/日）` : `加強 +3%（${money(RAIL.contractFee[2]!)}/日）`}
                </Btn>
              ))}
            </div>
            <p class="small dim">要通車營運中才有效，加成依車站數打折，最多 +4%（和其他客流加成共用上限）。商場越大越划算，小商場可能比協力費還少。</p>
          </div>
        </div>
      </Card>
    </>
  );
}
