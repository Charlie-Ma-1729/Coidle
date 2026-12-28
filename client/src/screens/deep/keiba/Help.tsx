// 賽馬事業的新手說明（比照藝人事務所的「說明」）：規則重點＋新手任務。任務同時給下面的「下一步」用。
import { keibaOf, orderedOf, type GState } from "@coidle/shared";
import type { AreaId } from "./grounds";

export interface KeibaQuest {
  label: string;
  /** 「下一步」列上的說法 */
  todo: string;
  done: boolean;
  area: AreaId;
}

export function keibaTutorial(v: GState): KeibaQuest[] {
  const d = keibaOf(v);
  // 訂了還沒到貨也算做完這一步
  const has = (id: string): boolean => (v.assets[id] ?? 0) + orderedOf(v, `a:${id}`) > 0;
  return [
    { label: "選定賽馬場用地", todo: "選定賽馬場用地", done: !!d.site, area: "track" },
    { label: "蓋跑道與場地", todo: "蓋跑道與場地，主辦方才會排開賽", done: has("course"), area: "track" },
    { label: "蓋看台", todo: "點「看台」，蓋第一區一般看台", done: has("stand"), area: "stand" },
    { label: "蓋停車場或接駁車", todo: "點「停車接駁」，讓更多人進得來", done: has("parking") || has("shuttle"), area: "parking" },
    { label: "招第一個攤位", todo: "到攤位街，點一塊招租中的空地", done: (d.shops ?? []).length > 0, area: "stalls" },
    { label: "蓋廄舍收寄養馬", todo: "點「廄舍」蓋第一棟，每天收寄養費", done: has("stable"), area: "stable" },
    { label: "聘練馬師", todo: "在廄舍招募並聘一位練馬師", done: (d.hired ?? []).length > 0, area: "stable" },
    { label: "讓母馬配種", todo: "在繁殖牧場買母馬，挑種公馬配種", done: (d.nextFoal ?? 0) > 0, area: "pasture" },
  ];
}

const HELP: string[] = [
  "經營賽馬場的設施、攤位、廄舍和牧場；比賽與馬票是主辦方的事。",
  "門票、停車、攤位只有開賽日有收入；廄舍和牧場每天都有。",
  "紅色驚嘆號當天結算前點掉。",
];

export function KeibaHelp({ v }: { v: GState }) {
  return (
    <div class="stack kv-help">
      <p class="small">
        <b>新手任務</b>
      </p>
      {keibaTutorial(v).map((q, i) => (
        <p key={q.label} class="small">
          {q.done ? "✅" : "⬜"} {i + 1}. {q.label}
        </p>
      ))}
      <p class="small">
        <b>重點</b>
      </p>
      {HELP.map((t) => (
        <p key={t} class="small">
          ・{t}
        </p>
      ))}
    </div>
  );
}
