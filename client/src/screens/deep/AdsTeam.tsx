// 廣告事業的人員、公益檔、地區市場與年度廣告獎。
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import type { AdsDeep } from "../../../../shared/src/game/deep/adsData";
import { AD_REGIONS, AD_ROLES, AD_SALARY, PSA_MAX, REGION_MAX_BOARDS, REGION_STAGE, regionEntry, regionRemote, regionRent, staffMax } from "../../../../shared/src/game/deep/adsExtra";
import { confirmThen } from "../../components/ConfirmHost";

type Act = (action: string, args: Record<string, unknown>, ok: string) => void;

export function AdsTeam({ a, act }: { a: AdsDeep; act: Act }) {
  const max = staffMax(a.stage);
  return (
    <>
      <Card title="👥 人員與公益檔" right={<Chip tone="dim">每人 {money(AD_SALARY)}／天</Chip>}>
        <div class="stack" data-testid="ads-team">
          {AD_ROLES.map((r) => {
            const n = a.staff?.[r.id] ?? 0;
            return (
              <div key={r.id} class="row">
                <span class="small" style="flex:1">{r.icon} <b>{r.name}</b> ×{n} <span class="dim">{r.desc}（最多 {max} 人）</span></span>
                <Btn small kind="ghost" disabled={n <= 0} onClick={() => confirmThen("解僱一位員工？", () => act("hire", { role: r.id, n: n - 1 }, "已解僱"), { danger: true })}>－</Btn>
                <Btn small kind="ghost" disabled={n >= max} onClick={() => act("hire", { role: r.id, n: n + 1 }, "已僱用")}>＋</Btn>
              </div>
            );
          })}
          <div class="row">
            <span class="small" style="flex:1">📢 公益檔 {a.psa ?? 0} 面 <span class="dim">占用天吊屏、零收入；口碑與媒體分慢慢加，違規較少出事</span></span>
            <Btn small kind="ghost" disabled={(a.psa ?? 0) <= 0} onClick={() => act("psa", { n: (a.psa ?? 0) - 1 }, "已更新")}>－</Btn>
            <Btn small kind="ghost" disabled={(a.psa ?? 0) >= PSA_MAX} onClick={() => act("psa", { n: (a.psa ?? 0) + 1 }, "已更新")}>＋</Btn>
          </div>
          <small class="dim">🏆 年度廣告獎：{a.awards?.length ?? 0} 次（M3 起、口碑 60 以上、結案滿意度平均 70 以上，每年評一次）</small>
        </div>
      </Card>
      <Card title="🗾 地區市場" right={<Chip tone="dim">{a.stage >= REGION_STAGE ? `${Object.keys(a.markets ?? {}).length} 個地區` : `M${REGION_STAGE} 開放`}</Chip>}>
        <div class="stack" data-testid="ads-regions">
          <small class="dim">各地區是獨立的街頭看板網，不接合約；場地租金與遠距維運費每天照付，知名度從 0 累積。</small>
          {AD_REGIONS.map((r) => {
            const m = a.markets?.[r.id];
            return (
              <div key={r.id} class="row">
                <span class="small" style="flex:1">
                  <b>{r.name}</b> <span class="dim">路人 ×{r.flow}、單價 ×{r.cpm}、租金 {money(regionRent(r))}／天{r.d ? `、每面維運 ${money(regionRemote(r))}` : ""}{m ? `・看板 ${m.boards}・知名度 ${Math.floor(m.fame)}` : ""}</span>
                </span>
                {m ? (
                  <>
                    <Btn small kind="ghost" disabled={m.boards <= 0} onClick={() => act("market", { op: "boards", region: r.id, n: m.boards - 1 }, "已拆除")}>－</Btn>
                    <Btn small kind="ghost" disabled={m.boards >= REGION_MAX_BOARDS} onClick={() => act("market", { op: "boards", region: r.id, n: m.boards + 1 }, "已架設")}>＋看板</Btn>
                    <Btn small kind="danger" onClick={() => act("market", { op: "close", region: r.id }, "已撤出")}>撤出</Btn>
                  </>
                ) : (
                  <Btn small kind="ghost" disabled={a.stage < REGION_STAGE} onClick={() => act("market", { op: "open", region: r.id }, `已進入${r.name}`)}>進入 {money(regionEntry(r))}</Btn>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    </>
  );
}
