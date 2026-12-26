// 藝人作品首發與上架（docs/talent-media.md）。事業頁（傳 venture）是事務所端；招商頁（不傳）是商場端。總開關關閉時不出現。
import { useEffect, useState } from "preact/hooks";
import { CATEGORY_BY_ID, MEDIA_KINDS, TALENT_MEDIA, type MediaDealView, type MediaKind, type MediaView } from "@coidle/shared";
import { api } from "../api";
import { errMsg, mallId, spectating, toast } from "../store";
import { money } from "../format";
import { talentById } from "../../../shared/src/game/talent/pool";
import { Btn, Card, Chip } from "./ui";
import { confirmThen } from "./ConfirmHost";

const STATUS: Record<string, string> = { open: "等商場回覆", live: "首發中", listing: "上架期", done: "已結束", declined: "沒談成", expired: "逾期作廢" };
export const mediaArtistName = (id: string): string => talentById(id)?.name ?? id;
const catNames = (k: MediaKind) => MEDIA_KINDS[k].categories.map((c) => CATEGORY_BY_ID[c]?.name ?? c).join("、");
const title = (d: { artist: string; kind: MediaKind }) => `${MEDIA_KINDS[d.kind].icon} ${mediaArtistName(d.artist)}的${MEDIA_KINDS[d.kind].name}`;

export function MediaCard({ venture, onData }: { venture?: string; onData?: (d: MediaView) => void }) {
  const id = mallId.value;
  const [data, setData] = useState<MediaView | null>(null);
  const [pick, setPick] = useState("");
  const [target, setTarget] = useState("");
  const take = (d: MediaView) => {
    setData(d);
    onData?.(d);
  };
  useEffect(() => {
    if (id !== null) api.media(id).then(take, () => setData(null));
  }, [id]);
  if (id === null || !data?.enabled) return null;
  const go = (p: Promise<MediaView>, ok: string) =>
    p.then(
      (d) => {
        take(d);
        toast(ok, "ok");
      },
      (e) => toast(errMsg(e), "error"),
    );
  const ro = spectating.value;
  const line = (d: MediaDealView) => (
    <div key={d.id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
      <span class="small">
        <b>{title(d)}</b>　{venture ? `→ ${d.mallName}` : d.groupName ? `來自集團「${d.groupName}」` : `來自「${d.ownerName}」`}　<Chip tone={d.status === "live" ? "green" : d.status === "open" ? "amber" : "dim"}>{STATUS[d.status] ?? d.status}</Chip>
      </span>
      <span class="small dim">
        對應店 {d.shops} 間（{catNames(d.kind)}）・需求 ×{d.boost.toFixed(2)}・首發 {d.days} 天{d.status === "live" ? `（第 ${Math.min(d.days, d.day + 1)} 天）` : ""}
        {venture ? `・宣傳費 ${money(d.fee)}・累計分成 ${money(d.earned)}` : ""}
        {venture && d.status === "listing" ? `・全國 ${d.listedMalls} 座商場上架中（第 ${d.listDay + 1}／${TALENT_MEDIA.listDays} 天）` : ""}
      </span>
      {d.status === "open" && !ro ? (
        <div class="row" style={{ gap: 6 }}>
          {!venture ? (
            <Btn small kind="primary" onClick={() => confirmThen("同意首發？\n宣傳費立刻支付，簽售會照排程舉辦。", () => go(api.mediaAct(id, d.id, "accept"), "已同意首發"))}>
              同意首發
            </Btn>
          ) : null}
          <Btn small kind="ghost" onClick={() => go(api.mediaAct(id, d.id, "decline"), venture ? "已收回申請" : "已婉拒")}>
            {venture ? "收回申請" : "婉拒"}
          </Btn>
        </div>
      ) : null}
    </div>
  );

  if (venture) {
    const works = data.works.filter((w) => w.vkey === venture);
    const deals = data.deals.filter((d) => d.mine && d.vkey === venture);
    const [wid, kind] = pick.split(":") as [string, MediaKind | undefined];
    const work = works.find((w) => String(w.id) === wid);
    const mall = data.targets.find((t) => String(t.mallId) === target);
    return (
      <Card title="💽 作品首發" right={<Chip tone="dim">{`${works.length} 件待首發`}</Chip>}>
        <div class="stack" data-testid="media-agency">
          <p class="small dim">
            藝人完成專輯、單曲、動畫、寫真集等案子後會得到一件作品，{TALENT_MEDIA.keepDays} 天內找一座商場首發（商場主同意才付宣傳費）。首發完有 {TALENT_MEDIA.listDays} 天上架期，任何有對應店的商場都能上架；熱度每天下降，分成跟著遞減。
          </p>
          {works.length && !ro ? (
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <select value={pick} onChange={(e) => setPick((e.currentTarget as HTMLSelectElement).value)}>
                <option value="">選作品…</option>
                {works.flatMap((w) =>
                  w.kinds.map((k) => (
                    <option key={`${w.id}:${k}`} value={`${w.id}:${k}`}>
                      {title({ artist: w.artist, kind: k })}（宣傳費 {money(w.fee)}）
                    </option>
                  )),
                )}
              </select>
              <select value={target} onChange={(e) => setTarget((e.currentTarget as HTMLSelectElement).value)}>
                <option value="">選商場…</option>
                {data.targets.map((t) => (
                  <option key={t.mallId} value={String(t.mallId)}>
                    {t.name}
                    {kind ? `（對應店 ${t.shops[kind] ?? 0}）` : ""}
                  </option>
                ))}
              </select>
              <Btn small kind="primary" disabled={!work || !kind || !mall || !mall.shops[kind]} onClick={() => go(api.mediaOffer(id, venture, work!.id, kind!, mall!.mallId), "已送出首發申請")}>
                申請首發
              </Btn>
            </div>
          ) : null}
          {deals.slice(0, 6).map(line)}
        </div>
      </Card>
    );
  }

  const requests = data.deals.filter((d) => d.side === "mall" && (d.status === "open" || d.status === "live"));
  const shelf = data.shelf.filter((x) => x.shops > 0 || x.listed);
  if (!requests.length && !shelf.length) return null;
  return (
    <Card title="💽 藝人新作" right={<Chip tone="dim">{`上架中 ${data.shelf.filter((x) => x.listed).length}／${TALENT_MEDIA.listCap}`}</Chip>}>
      <div class="stack" data-testid="media-mall">
        {requests.map(line)}
        {shelf.length ? <p class="small dim">上架期的作品擺進自己的店就能吃到人氣（需求加成是首發的一半、逐日下降），不用付錢。同一件只能上架一次。</p> : null}
        {shelf.map((x) => (
          <div key={x.id} class="row between" style={{ gap: 8 }}>
            <span class="small">
              <b>{title(x)}</b>（{x.ownerName}）　對應店 {x.shops} 間・需求 ×{x.boost.toFixed(2)}・剩 {x.daysLeft} 天
            </span>
            {ro ? null : x.listed ? (
              <Btn small kind="ghost" onClick={() => go(api.mediaAct(id, x.id, "delist"), "已下架")}>
                下架
              </Btn>
            ) : x.used ? (
              <Chip tone="dim">上架過了</Chip>
            ) : (
              <Btn small kind="primary" onClick={() => go(api.mediaAct(id, x.id, "list"), "已上架")}>
                上架
              </Btn>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
