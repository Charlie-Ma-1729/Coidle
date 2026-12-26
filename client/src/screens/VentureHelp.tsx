// 各事業的「❓ 說明」頁（比照藝人事務所）：新手任務、這個事業在做什麼、通用操作。
import { NEW_SPECS, type GState } from "@coidle/shared";
import { stepsOf } from "./ventureGuide";

const COMMON: [string, string][] = [
  ["下一步", "畫面下面那一條永遠寫著現在最該做的事，點了直接帶你過去。"],
  ["現場狀況", "場景上冒出紅色驚嘆號就點進去處理，隔天結算前處理就好；放著不管那天會少收一點。"],
  ["花錢", "付款前都會先問你。設備和人員下單後要 1–3 天才到。價格直接打百分比，定太高客人會變少。"],
];

export function VentureHelp({ kind, v }: { kind: string; v: GState }) {
  const spec = NEW_SPECS.find((x) => x.kind === kind);
  const about: string[] = spec ? [spec.blurb, ...(spec.tips ?? [])] : ["派遣人員到客戶那裡工作、開補習班收學費；人越多、班越多，收入和固定薪水都越高。"];
  const steps = stepsOf(kind, v);
  return (
    <div class="stack vg-help">
      {steps.length > 0 && (
        <>
          <p class="small">
            <b>新手任務</b>
          </p>
          {steps.map((q, i) => (
            <p key={q.label} class="small">
              {q.done ? "✅" : "⬜"} {i + 1}. {q.label}
            </p>
          ))}
        </>
      )}
      <p class="small">
        <b>這個事業在做什麼</b>
      </p>
      {about.map((t) => (
        <p key={t} class="small">
          {t}
        </p>
      ))}
      {COMMON.map(([title, text]) => (
        <p key={title} class="small">
          <b>{title}</b>
          <br />
          {text}
        </p>
      ))}
    </div>
  );
}
