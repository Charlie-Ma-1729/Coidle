// 藝人經紀事務所的面板：事務所實景（Pixi）＋專攻、藝人名單（排案、課程、休養、續約）、徵選、設施與自動排檔、案子目錄。
import { HOUSE, facilitySellBlocker, facilityOf, isLeased, APPRAISAL_RATE, EXT_JOBS, OFFER, talentAppraisal, JOBS, JOB_BY_ID, LESSONS, NPC_AGENCIES, groupBlocker, groupMult, isGroupArea, merchRoyalty, troupeOfArtist, troupesOf, alumniOf, areasOf, auditionDiscount, ROOM_SLOTS, SPECIALTIES, SPECIALTY_NAME, STUDIO_SLOTS, TALENT, artistsOf, dayOfTick, fansOf, jobBlocker, jobsOf, canLesson, rosterMax, roomsOf, studiosOf, talentOf, timeInfo, SPECS, type LessonKind, type Specialty, type TalentArtist, type TalentPlan } from "@coidle/shared";
import { useState } from "preact/hooks";
import { BrandEntryCard } from "../../components/BrandEntryCard";
import { MediaCard } from "../../components/MediaCard";
import { Btn, Card, Chip, Meter } from "../../components/ui";
import { money } from "../../format";
import { openSocialTag, run } from "../../store";
import { askOf, balanceOf, groupById, talentById, traitLabels } from "../../../../shared/src/game/talent/pool";
import type { DeepSceneProps } from "./index";
import { TalentGame, type Sel } from "./talent/TalentGame";
import { tutorialOf } from "./talent/office";

const OFFERS = [0.9, 1, 1.2] as const;
const PLAN_NAME: Record<TalentPlan, string> = { rest: "休養", normal: "一般", push: "衝刺" };
const AREA_NOTE: Record<Specialty, string> = {
  singer: "現場、專輯與音樂祭：案子短、報酬高、體力消耗大；夏祭與年末最忙。",
  voice: "廣播劇、遊戲、外語配音與新番動畫：案子偏長、要錄音室，穩定但起步慢。",
  idol: "握手會、綜藝通告與團體公演：組成團體（3–5 人）才有大型演唱會與單曲發行；默契與編成平衡決定團體案子的報酬，還能簽周邊授權。",
  band: "錄音室樂手、廣告歌與團體演出（Live House、音樂祭、全國巡迴）：樂團要有主唱與鼓手；團體案子高報酬、默契是關鍵。",
  comedian: "小劇場、綜藝來賓與固定談話節目：體力負擔輕、人氣漲得快；12 月有年度漫才大賽。",
  model: "棚拍、雜誌、廣告與寫真集：換季與 3／9 月時裝週最忙，案子輕巧、對人氣敏感。",
  stage: "工作坊、公演與音樂劇巡演：案子長、吃實力，演技課效果最好；春秋公演季才有大舞台主演。",
  host: "廣播、活動、益智與新聞播報：體力負擔最小、報酬穩；運動賽季有轉播案。",
};

function stateText(a: TalentArtist, day: number): string {
  if ((a.hurt ?? 0) > day) return `強制休養到第 ${a.hurt! - day} 天後`;
  if (a.job) {
    const j = JOBS.find((x) => x.id === a.job!.id);
    return `${j?.icon ?? ""} ${j?.name ?? a.job.id}（剩 ${Math.max(0, a.job.due - day)} 天，品質 ×${a.job.q.toFixed(2)}）`;
  }
  if (a.lesson) return `${LESSONS[a.lesson.kind].icon} ${LESSONS[a.lesson.kind].name}（剩 ${Math.max(0, a.lesson.until - day)} 天）`;
  return `待命・${PLAN_NAME[a.plan ?? "normal"]}`;
}

interface Ctx {
  s: DeepSceneProps["s"];
  v: DeepSceneProps["v"];
  vkey: string;
}

function useTalent({ s, v, vkey }: Ctx) {
  const day = dayOfTick(s.tick);
  const t = talentOf(v);
  const artists = artistsOf(v);
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  return { day, t, artists, act, max: rosterMax(v), m: v.last?.m ?? {}, area: t.area };
}

function ArtistCard(p: Ctx & { a: TalentArtist }) {
  const { v, a } = p;
  const { day, act } = useTalent(p);
  const tl = talentById(a.id);
  const left = a.end - day;
  const busy = !!(a.job || a.lesson);
  const troupe = troupeOfArtist(v, a.id);
  const jobs = jobsOf(a.area).filter((j) => !j.group);
  const open = jobs.filter((j) => !jobBlocker(v, a, j, day));
  const shut = jobs.filter((j) => jobBlocker(v, a, j, day));
  const noLesson = canLesson(v, a, day);
  return (
    <div class="stack">
      <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <Chip tone="cyan">{stateText(a, day)}</Chip>
        <Chip tone={left <= 60 ? "amber" : "dim"}>{`合約剩 ${Math.max(0, left)} 天`}</Chip>
        {troupe && <Chip tone="pink">{`🎼 ${groupById(troupe.id)?.name ?? ""}`}</Chip>}
      </div>
      <div class="kv-grid">
        <Meter label="人氣" value={a.pop} hint={a.pop.toFixed(0)} tone="pink" />
        <Meter label={`實力（上限 ${a.pot}）`} value={a.skill} hint={a.skill.toFixed(0)} tone="cyan" />
        <Meter label="體力" value={a.stamina} hint={a.stamina.toFixed(0)} />
        <Meter label="士氣" value={a.morale} hint={a.morale.toFixed(0)} />
        <Meter label="忠誠" value={a.loyalty} hint={a.loyalty.toFixed(0)} tone="amber" />
      </div>

      {a.poach && (
        <div class="tg-cand">
          <Chip tone="red">{`📨 ${NPC_AGENCIES[a.poach.by]} 挖角，剩 ${Math.max(0, a.poach.until - day)} 天`}</Chip>
          <small class="dim">{a.loyalty >= TALENT.poachStay ? "忠誠夠高，不處理也會婉拒。" : "不處理就會跳槽。"}</small>
          <Btn small kind="primary" onClick={() => act("counter", { id: a.id }, "已慰留")}>
            慰留 {money(Math.round(askOf(a.pop, a.pot) * TALENT.counterFee * a.poach.raise))}
          </Btn>
        </div>
      )}
      {left <= 60 && (
        <div class="tg-cand">
          <b>續約</b>
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {OFFERS.map((o) => (
              <Btn key={o} small kind={o === 1 ? "primary" : "ghost"} disabled={(a.renewLock ?? 0) > day} onClick={() => act("renew", { id: a.id, offer: o }, "已送出續約條件（結果看日誌）")}>
                ×{o} {money(Math.round(askOf(a.pop, a.pot) * TALENT.renewMult * o))}
              </Btn>
            ))}
          </div>
          <small class="dim">忠誠和士氣越高越容易談成；失敗忠誠 −6。</small>
        </div>
      )}

      {a.job ? (
        <Btn small kind="ghost" onClick={() => act("cancelJob", { id: a.id }, "已取消案子（士氣 −3）")}>
          取消案子
        </Btn>
      ) : busy ? (
        <p class="small dim">上完課就能接案。</p>
      ) : (
        <>
          <b>接案子</b>
          {open.map((j) => (
            <button key={j.id} type="button" class="tg-person" onClick={() => act("book", { id: a.id, job: j.id }, `已排「${j.name}」`)}>
              <b>
                {j.icon} {j.name}
              </b>
              <small class="dim">
                {j.days} 天・每天約 {money(j.perDay)}・體力 −{j.drain}／天
              </small>
            </button>
          ))}
          {shut.map((j) => (
            <small key={j.id} class="dim">
              🔒 {j.icon} {j.name}：{jobBlocker(v, a, j, day)}
            </small>
          ))}
          <b>上課（{TALENT.lessonDays} 天）</b>
          {noLesson ? (
            <small class="dim">{noLesson}</small>
          ) : (
            (Object.keys(LESSONS) as LessonKind[]).map((k) => (
              <button key={k} type="button" class="tg-person" onClick={() => act("lesson", { id: a.id, kind: k }, `已報名${LESSONS[k].name}`)}>
                <b>
                  {LESSONS[k].icon} {LESSONS[k].name} {money(TALENT.lessonFee[k])}
                </b>
                <small class="dim">{LESSONS[k].hint}</small>
              </button>
            ))
          )}
          <b>平常怎麼排</b>
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {(["rest", "normal", "push"] as TalentPlan[]).map((x) => (
              <Btn key={x} small kind={(a.plan ?? "normal") === x ? "primary" : "ghost"} onClick={() => act("setPlan", { id: a.id, plan: x }, PLAN_NAME[x])}>
                {PLAN_NAME[x]}
              </Btn>
            ))}
          </div>
          <small class="dim">{(a.plan ?? "normal") === "rest" ? "體力快速回復，沒有收入。" : a.plan === "push" ? "小通告收入 ×1.5，體力和士氣慢慢掉。" : "體力慢慢回復，空檔接小通告。"}</small>
        </>
      )}

      {tl && (
        <Btn small kind="ghost" onClick={() => openSocialTag(tl.name.replace(/\s+/g, ""))}>
          💬 町聲上的 #{tl.name.replace(/\s+/g, "")}
        </Btn>
      )}
      {tl && (
        <small class="dim">
          {traitLabels(tl).join("・")}・{tl.birthplace}。{tl.persona}
        </small>
      )}
      <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {a.pop >= TALENT.gradPop && (a.done ?? 0) >= TALENT.gradDone && (
          <Btn small kind="ghost" onClick={() => act("graduate", { id: a.id }, "畢業了！")}>
            🎓 風光畢業
          </Btn>
        )}
        <Btn small kind="danger" onClick={() => act("release", { id: a.id }, "已解約")}>
          解約 {money(Math.round(askOf(a.pop, a.pot) * TALENT.releaseFee))}
        </Btn>
      </div>
    </div>
  );
}

function PickArea(p: Ctx) {
  const { act } = useTalent(p);
  return (
    <div class="stack">
      <p class="small dim">先選一個專攻：決定你能簽哪種藝人、接哪種案子。簽了藝人之後不能改，之後可以再開第二專攻。</p>
      {SPECIALTIES.map((a) => (
        <button key={a} type="button" class="tg-person" onClick={() => act("setSpecialty", { area: a }, `專攻領域：${SPECIALTY_NAME[a]}`)}>
          <b>{SPECIALTY_NAME[a]}</b>
          <small class="dim">{AREA_NOTE[a]}</small>
        </button>
      ))}
    </div>
  );
}

function Offers(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  return (
        <Card title="📨 外部邀約" right={<Chip tone={(t.offers ?? []).length ? "amber" : "dim"}>{`待回覆 ${(t.offers ?? []).length} 件`}</Chip>}>
          <div class="stack">
            <p class="small dim">
              電視台、音樂祭、動畫製作與廣告主會依你的藝人人氣寄來邀約（每個 {OFFER.validDays} 天內回覆；報酬倍率 ×{OFFER.xMin}–×{OFFER.xMax}、依伺服器日期決定性結算，不會因為離線而變）。
              自動排檔開著時，會直接派最有名氣、體力夠的藝人去接。已完成 {t.extDone ?? 0} 件。
            </p>
            {(t.offers ?? []).length === 0 && <p class="small dim">目前沒有待回覆的邀約。人氣越高、領域越多，邀約越容易出現。</p>}
            {(t.offers ?? []).map((o) => {
              const job = JOB_BY_ID[o.job];
              if (!job) return null;
              const eligible = artists.filter((a) => !job.ext?.areas || job.ext.areas.includes(a.area));
              return (
                <div key={o.id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span>
                      <b>
                        {job.icon} {o.client}：{job.name}
                      </b>{" "}
                      <span class="small dim">
                        {job.days} 天・每日 {money(Math.round(job.perDay * o.x))}（再乘人氣與品質）・人氣 ≥ {job.minPop}・實力 ≥ {job.minSkill}
                      </span>
                    </span>
                    <Chip tone={o.until - day <= 1 ? "red" : "amber"}>{`×${o.x.toFixed(2)}・剩 ${Math.max(0, o.until - day)} 天`}</Chip>
                  </div>
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {eligible.length === 0 && <span class="small dim">沒有符合領域的藝人</span>}
                    {eligible.map((a) => {
                      const why = jobBlocker(v, a, job, day, "offer");
                      return (
                        <Btn key={a.id} small kind="primary" disabled={!!why} title={why ?? `派 ${talentById(a.id)?.name ?? a.id} 去（人氣 ${Math.round(a.pop)}、實力 ${Math.round(a.skill)}）`} onClick={() => act("acceptOffer", { id: o.id, artist: a.id }, `已接下 ${o.client} 的邀約`)}>
                          {talentById(a.id)?.name ?? a.id}
                        </Btn>
                      );
                    })}
                    <Btn small kind="ghost" onClick={() => act("declineOffer", { id: o.id }, "已婉拒")}>
                      婉拒
                    </Btn>
                  </div>
                </div>
              );
            })}
            <p class="small dim">外部邀約不在案子目錄裡：{EXT_JOBS.map((j) => `${j.icon}${j.name}`).join("、")}。</p>
          </div>
        </Card>
  );
}

function Appraisal(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  return (
        <Card title="📈 事務所評價（集團 IPO 估值）" right={<Chip tone="cyan">{money(talentAppraisal(s))}</Chip>}>
          <div class="stack">
            <p class="small">
              每位藝人以簽約金估價的 {Math.round(APPRAISAL_RATE * 100)}% 計入評價，合計 <b>{money(talentAppraisal(s))}</b>。
            </p>
            <p class="small dim">
              這不是現金、不能領出：它會被加進集團（商場）的股權估值，所以日後集團公開發行新股（IPO）時發行價會比較高；藝人離開、解約或畢業就不再計。
              上市的單位永遠是集團，事務所本身不會單獨發行股票。募到的錢進集團現金，再自己用「集團內轉帳」撥給事業。
            </p>
          </div>
        </Card>
  );
}

function VenueFilm(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  const [pickCast, setPickCast] = useState<string[]>([]);
  return (
        <Card title="🎪 商場場地演出・🎥 自製電影" right={<Chip tone="cyan">{`已演出 ${t.venues ?? 0} 場・拍片 ${t.films ?? 0} 部`}</Chip>}>
          <div class="stack">
            <p class="small dim">
              事務所和自家商場互相拉抬：藝人到商場的活動場地／會議中心演出（場租進商場營收、演出費進事務所）；自製電影拍完上映在自家影城（熱度看主演人氣）。沒有這些設施就不能排。
            </p>
            {(["event_space", "conference"] as const).map((k) => {
              const f = facilityOf(s, k);
              const name = k === "event_space" ? "活動場地" : "會議中心";
              const mine = (f?.ops?.bookings ?? []).filter((b) => b.kind === "artist" && b.day >= day);
              const ready = !!f && !f.building && f.units > 0 && !isLeased(f);
              return (
                <div key={k} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <b>🎪 {name}</b>
                    <Chip tone={ready ? "green" : "dim"}>{ready ? `${f!.units} 間・排了 ${mine.length} 場` : f?.building ? "興建中" : f && isLeased(f) ? "已招商" : "尚未興建"}</Chip>
                  </div>
                  {ready && (
                    <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      {artists.map((a) => {
                        const why = jobBlocker(v, a, JOB_BY_ID.xvenue!, day, "special");
                        return (
                          <Btn key={a.id} small kind="primary" disabled={!!why} title={why ?? `明天在${name}演出（場租 ×${(1 + Math.min(HOUSE.venueCap, a.pop / HOUSE.venuePopDiv)).toFixed(2)}）`} onClick={() => act("bookVenue", { artist: a.id, kind: k }, `已排 ${talentById(a.id)?.name ?? a.id} 明天在${name}演出`)}>
                            {talentById(a.id)?.name ?? a.id}
                          </Btn>
                        );
                      })}
                      {artists.length === 0 && <span class="small dim">還沒有藝人</span>}
                    </div>
                  )}
                  {mine.map((b) => (
                    <p key={`${b.day}-${b.unit}-${b.slot}`} class="small dim">
                      第 {b.day} 日・{b.client}・場租 {money(b.fee)}
                      {b.paid ? "（已結算）" : ""}
                    </p>
                  ))}
                </div>
              );
            })}
            {(() => {
              const cin = facilityOf(s, "cinema");
              const cinOk = !!cin && !cin.building && cin.units > 0 && !isLeased(cin);
              return (
                <div class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <b>🎥 自製電影</b>
                    <Chip tone={t.film ? "amber" : t.screening && t.screening.until >= day ? "green" : "dim"}>
                      {t.film ? `拍攝中・${Math.max(0, t.film.ready - day)} 天後上映` : t.screening && t.screening.until >= day ? `上映中・剩 ${t.screening.until - day + 1} 天` : cinOk ? "可以開拍" : "沒有影城"}
                    </Chip>
                  </div>
                  {t.film && (
                    <p class="small">
                      「{t.film.name}」主演：{t.film.cast.map((id) => talentById(id)?.name ?? id).join("、")}・預期熱度 ×{t.film.heat.toFixed(2)}
                    </p>
                  )}
                  {!t.film && t.screening && t.screening.until >= day && <p class="small">「{t.screening.name}」在影城上映中（授權費 {Math.round(HOUSE.licensePct * 100)}%）。</p>}
                  {!t.film && cinOk && (
                    <>
                      <p class="small dim">
                        製作費 {money(HOUSE.filmFee)}、主演 {HOUSE.filmMin}–{HOUSE.filmMax} 位（人氣 ≥ {JOB_BY_ID.xfilm!.minPop}）、拍 {HOUSE.filmDays} 天、上映 {HOUSE.filmRun} 天。
                      </p>
                      <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                        {artists.map((a) => {
                          const why = jobBlocker(v, a, JOB_BY_ID.xfilm!, day, "special");
                          const on = pickCast.includes(a.id);
                          return (
                            <Btn key={a.id} small kind={on ? "primary" : "ghost"} disabled={!!why} title={why ?? "選為主演"} onClick={() => setPickCast(on ? pickCast.filter((x) => x !== a.id) : [...pickCast, a.id].slice(0, HOUSE.filmMax))}>
                              {on ? "✔ " : ""}
                              {talentById(a.id)?.name ?? a.id}
                            </Btn>
                          );
                        })}
                      </div>
                      <Btn kind="primary" disabled={pickCast.length < HOUSE.filmMin} onClick={() => {
                          act("makeFilm", { ids: pickCast }, "開拍自製電影");
                          setPickCast([]);
                        }}>
                        開拍（{pickCast.length} 位主演）
                      </Btn>
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        </Card>
  );
}

function Troupes(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  const [pickMembers, setPickMembers] = useState<string[]>([]);
  const troupes = troupesOf(v);
  return (
        <Card title="🎼 團體" right={<Chip tone="dim">{`${troupes.length} 個團體`}</Chip>}>
          <div class="stack">
            {troupes.map((g) => {
              const gi = groupById(g.id);
              const jobs = jobsOf(g.area).filter((j) => j.group);
              const merchOn = !!g.merch && g.merch.until > day;
              const ms = artists.filter((a) => g.members.includes(a.id));
              const doing = ms.find((a) => a.job && JOB_BY_ID[a.job.id]?.group)?.job;
              return (
                <div key={g.id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span>
                      <b>{gi?.name ?? g.id}</b> <span class="small dim">{SPECIALTY_NAME[g.area]}・{g.members.length} 人・成立 {Math.max(0, day - g.since)} 天・完成 {g.done ?? 0} 案</span>
                    </span>
                    <Chip tone={merchOn ? "amber" : "dim"}>{merchOn ? `🧸 周邊授權中（剩 ${g.merch!.until - day} 天）` : "未授權周邊"}</Chip>
                  </div>
                  {gi && <p class="small dim">{gi.concept}</p>}
                  <p class="small">成員：{ms.map((a) => talentById(a.id)?.name ?? a.id).join("、")}</p>
                  <div class="kv-grid">
                    <Meter label="默契" value={g.chem} hint={g.chem.toFixed(0)} tone="pink" />
                    <Meter label="編成平衡" value={g.bal * 100} hint={`${Math.round(g.bal * 100)}%`} tone="cyan" />
                  </div>
                  <p class="small dim">
                    團體案子報酬 ×{groupMult(g).toFixed(2)}（默契與編成加成）　
                    {merchOn ? `周邊授權金約 ${money(Math.round(merchRoyalty(g, artists, s.shops.filter((x) => x.category === "claw" || x.category === "anime_goods").length, day)))}／日` : "簽周邊授權後，每日依成員粉絲數與默契入帳；商場有夾娃娃機或動漫周邊店還有加成"}
                  </p>
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {doing ? (
                      <Chip tone="pink">{`${JOB_BY_ID[doing.id]?.icon ?? ""} ${JOB_BY_ID[doing.id]?.name ?? doing.id}（剩 ${Math.max(0, doing.due - day)} 天）`}</Chip>
                    ) : (
                      jobs.map((j) => {
                        const why = groupBlocker(v, g, j, day);
                        return (
                          <Btn key={j.id} small kind="primary" disabled={!!why} title={why ?? `${j.hint}（${j.days} 天）`} onClick={() => act("bookGroup", { id: g.id, job: j.id }, `已排團體案子「${j.name}」`)}>
                            {j.icon} {j.name}
                          </Btn>
                        );
                      })
                    )}
                    <Btn small kind={merchOn ? "ghost" : "primary"} disabled={merchOn || g.chem < 25} title={g.chem < 25 ? "默契 25 以上才有廠商願意簽" : "一期 30 天；授權金依粉絲數、默契與商場周邊店鋪"} onClick={() => act("licenseMerch", { id: g.id }, "周邊聯名開賣")}>
                      🧸 周邊授權 {money(TALENT.merchFee)}
                    </Btn>
                    <Btn small kind="danger" disabled={!!doing} onClick={() => act("disbandGroup", { id: g.id }, "團體已解散")}>
                      解散
                    </Btn>
                  </div>
                </div>
              );
            })}
            {(() => {
              const free = artists.filter((a) => isGroupArea(a.area) && !troupeOfArtist(v, a.id));
              const sel = pickMembers.filter((id) => free.some((a) => a.id === id));
              const selArea = free.find((a) => a.id === sel[0])?.area;
              const bal = selArea && isGroupArea(selArea) && sel.length >= 2 ? balanceOf(selArea as "idol" | "band", sel) : null;
              const why = s.level < TALENT.groupMinLevel ? `商場 Lv${TALENT.groupMinLevel} 才能組團` : sel.length < TALENT.groupMin || sel.length > TALENT.groupMax ? `選 ${TALENT.groupMin}–${TALENT.groupMax} 位同領域成員` : null;
              return (
                <div class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <p class="small">
                    <b>成立新團體</b>：勾選 {TALENT.groupMin}–{TALENT.groupMax} 位同領域的偶像／樂手。偶像要有「中心位」、樂團要有「主唱」與「鼓手」，編成才完整。
                  </p>
                  {free.length === 0 && <p class="small dim">沒有可組團的藝人（先簽偶像或樂手）。</p>}
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {free.map((a) => {
                      const on = sel.includes(a.id);
                      const diff = !!selArea && selArea !== a.area;
                      return (
                        <Btn key={a.id} small kind={on ? "primary" : "ghost"} disabled={diff} onClick={() => setPickMembers(on ? sel.filter((x) => x !== a.id) : [...sel, a.id])}>
                          {on ? "✔ " : ""}{talentById(a.id)?.name ?? a.id}（{traitLabels(talentById(a.id)!).slice(0, 2).join("・")}）
                        </Btn>
                      );
                    })}
                  </div>
                  <div class="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <Btn small kind="primary" disabled={!!why} title={why ?? ""} onClick={() => { act("formGroup", { ids: sel }, "團體成立了！"); setPickMembers([]); }}>
                      {why ?? `成立團體 ${money(TALENT.groupFee)}`}
                    </Btn>
                    {bal !== null && <Chip tone={bal >= 0.8 ? "green" : "amber"}>{`編成平衡 ${Math.round(bal * 100)}%`}</Chip>}
                  </div>
                </div>
              );
            })()}
          </div>
        </Card>
  );
}

function Recruit(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  const [pickArea, setPickArea] = useState<Specialty>(area ?? "singer");
  return (
        <Card title="🔍 徵選" right={<Chip tone={t.pending ? "amber" : "dim"}>{t.pending ? `報名中・剩 ${Math.max(1, t.pending.due - dayOfTick(s.tick))} 天` : t.cands?.length ? `候選 ${t.cands.length} 位` : "尚無候選"}</Chip>}>
          <div class="stack">
            {areasOf(t).length > 1 && (
              <div class="row" style={{ gap: 6 }}>
                {areasOf(t).map((x) => (
                  <Btn key={x} small kind={pickArea === x ? "primary" : "ghost"} onClick={() => setPickArea(x)}>
                    {SPECIALTY_NAME[x]}
                  </Btn>
                ))}
              </div>
            )}
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {([1, 2, 3] as const).map((n) => (
                <Btn key={n} small kind={n === 2 ? "primary" : "ghost"} disabled={!!t.pending} onClick={() => act("audition", { tier: n, area: pickArea }, "徵選開始，候選人幾天後出爐")}>
                  {n === 1 ? "公開徵選" : n === 2 ? "星探推薦" : "挖角名單"} {money(Math.round(TALENT.audition[n] * (1 - auditionDiscount(t))))}・{TALENT.auditionDays[n]} 天
                </Btn>
              ))}
            </div>
            {alumniOf(t) > 0 && <p class="small dim">畢業生 {alumniOf(t)} 位：徵選費 −{Math.round(auditionDiscount(t) * 100)}%、候選人人氣 +{Math.min(10, alumniOf(t) * 2)}。</p>}
            <p class="small dim">每次抽 {TALENT.candCount} 位候選（取代上一批）。公開徵選多是新人、素質普通；星探推薦已有些人氣；挖角名單人氣與素質都高，簽約金也貴。</p>
            {(t.cands ?? []).map((c) => {
              const tl = talentById(c.id);
              const locked = (t.locks?.[c.id] ?? 0) > day;
              const why = artists.length >= max ? `事務所最多 ${max} 位` : locked ? "剛談不成，幾天後再談" : null;
              return (
                <div key={c.id} class="tg-cand">
                  <b>{tl?.name ?? c.id}</b>
                  <small class="dim">{tl ? traitLabels(tl).join("・") : ""}</small>
                  <span class="small">
                    人氣 {c.pop}・實力 {c.skill}・潛力 {c.pot}
                  </span>
                  {tl && <small class="dim">{tl.persona}</small>}
                  {why ? (
                    <small class="dim">{why}</small>
                  ) : (
                    <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      {([1, 0.9, 1.2] as const).map((o) => (
                        <Btn key={o} small kind={o === 1 ? "primary" : "ghost"} onClick={() => act("sign", { id: c.id, offer: o }, "已送出簽約條件（結果看日誌）")}>
                          {o === 1 ? "簽約" : o < 1 ? "壓價" : "高薪"} {money(Math.round(c.ask * o))}
                        </Btn>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
  );
}

function Slots(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  return (
        <Card title="🎯 專攻槽" right={<Chip tone="dim">{t.area2 ? "2／2" : "1／2"}</Chip>}>
          <div class="stack">
            <p class="small">
              專攻 1：<b>{SPECIALTY_NAME[area!]}</b>
              {t.area2 && (
                <>
                  　專攻 2：<b>{SPECIALTY_NAME[t.area2]}</b>
                </>
              )}
              　專精度：{areasOf(t).map((x) => `${SPECIALTY_NAME[x]} ${Math.floor(v.xp[x] ?? 0)}`).join("、")}
            </p>
            {!t.area2 && (
              <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {SPECIALTIES.filter((x) => x !== area).map((x) => {
                  const why = s.level < TALENT.secondMinLevel ? `商場 Lv${TALENT.secondMinLevel} 才能開` : artists.filter((a) => a.area === area).length < TALENT.secondMinArtists ? `第一專攻要有 ${TALENT.secondMinArtists} 位藝人` : null;
                  return (
                    <Btn key={x} small kind="ghost" disabled={!!why} title={why ?? ""} onClick={() => act("openSecond", { area: x }, `已開第二專攻：${SPECIALTY_NAME[x]}`)}>
                      {why ?? `開第二專攻：${SPECIALTY_NAME[x]} ${money(TALENT.secondFee)}`}
                    </Btn>
                  );
                })}
              </div>
            )}
            <p class="small dim">多角化的代價：沒設為重點的領域單價 94 折、再收 2.5% 管理費，專精度也分散；換來案子與季節互補。</p>
          </div>
        </Card>
  );
}

function Facilities(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  const spec = SPECS.talent!;
  const rooms = roomsOf(v);
  const studios = studiosOf(v);
  const roomAsset = spec.assets.find((a) => a.id === "rehearsal")!;
  const studioAsset = spec.assets.find((a) => a.id === "studio")!;
  return (
        <Card title="🏢 設施與排檔">
          <div class="stack">
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <Btn small kind="ghost" onClick={() => act("buildFacility", { id: "rehearsal" }, "已增設練習室")}>
                {roomAsset.icon} 練習室（{rooms}／{roomAsset.max(s.level)}）＋1 {money(roomAsset.cost)}
              </Btn>
              <Btn small kind="ghost" onClick={() => act("buildFacility", { id: "studio" }, "已增設錄音室")}>
                {studioAsset.icon} 錄音室（{studios}／{studioAsset.max(s.level)}）＋1 {money(studioAsset.cost)}
              </Btn>
              {[roomAsset, studioAsset].map((a) => {
                const why = facilitySellBlocker(v, a.id as "rehearsal" | "studio");
                return (
                  <Btn key={a.id} small kind="ghost" disabled={!!why} onClick={() => act("sellFacility", { id: a.id }, `已賣掉一間${a.name}`)}>
                    賣 1 間{a.name}（{why ?? `回收 ${money(a.cost * a.refund)}`}）
                  </Btn>
                );
              })}
              <Btn small kind={t.auto ? "primary" : "ghost"} onClick={() => act("setAuto", { on: !t.auto }, t.auto ? "已關閉自動排檔" : "已開啟自動排檔")}>
                自動排檔：{t.auto ? "開" : "關"}
              </Btn>
            </div>
            <p class="small dim">
              練習室每間同時 {ROOM_SLOTS} 位上課、事務所多收 2 位藝人（基本 3 位，上限 {TALENT.rosterMaxHard}）；錄音室每間同時 {STUDIO_SLOTS} 個錄音案。自動排檔：閒置的藝人自動接最划算的案子、體力低於 40 自動休養到 85；課程與徵選要自己安排。
              通告報酬倍率在「帳本」的「定價」調，略高於 1 持平，過 1 客戶開始砍案子。
            </p>
          </div>
        </Card>
  );
}

function Catalog(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  return (
        <Card title="📋 案子目錄">
          <div class="stack">
            {areasOf(t).flatMap((x) => jobsOf(x)).map((j) => (
              <p key={j.id} class="small">
                <b>
                  {j.icon} {j.name}
                </b>
                　{j.days} 天・每日 {money(j.perDay)}（再乘人氣與品質）・人氣 ≥ {j.minPop}・實力 ≥ {j.minSkill}・體力 −{j.drain}／天{j.studio ? "・要錄音室" : ""}
                {j.months ? `・${j.months.join("／")} 月開案` : ""}
                {j.group ? "・團體案子" : ""}
                <span class="dim">　{j.hint}</span>
              </p>
            ))}
          </div>
        </Card>
  );
}

const HELP = [
  "事務所簽下藝人、替他們排案子賺錢。藝人有人氣、實力、體力、士氣，照顧得好案子越接越大。",
  "點樓裡的房間或藝人就能操作：櫃台徵選與收邀約、練習室上課、錄音室配音錄歌、舞台排大案子、休息室看誰閒著、社長室看帳。",
  "嫌排檔麻煩，就在「經營」開自動排檔：閒置的藝人自己接案、累了自己休息。",
];

/** 每個房間／底部按鈕打開什麼內容 */
function PanelBody(p: Ctx & { sel: Sel; common: DeepSceneProps["common"]; go: (s: Sel) => void }) {
  const { s, v, vkey, sel, go } = p;
  const { day, t, artists, act, area } = useTalent(p);
  const c = { s, v, vkey };
  const list = (who: TalentArtist[], empty: string) =>
    who.length === 0 ? (
      <p class="small dim">{empty}</p>
    ) : (
      <div class="tg-people">
        {who.map((a) => (
          <button key={a.id} type="button" class="tg-person" onClick={() => go({ kind: "artist", id: a.id })}>
            <b>{talentById(a.id)?.name ?? a.id}</b>
            <small class="dim">{stateText(a, day)}</small>
            <small class="dim">
              人氣 {Math.round(a.pop)}・體力 {Math.round(a.stamina)}
            </small>
          </button>
        ))}
      </div>
    );
  const needArea = (
    <Btn kind="primary" onClick={() => go({ kind: "room", room: "desk" })}>
      先到櫃台決定專攻
    </Btn>
  );

  if (sel.kind === "artist") {
    const a = artists.find((x) => x.id === sel.id);
    return a ? <ArtistCard {...c} a={a} /> : <p class="small dim">這位藝人已經不在事務所了。</p>;
  }
  if (sel.kind === "room") {
    switch (sel.room) {
      case "desk":
        return area ? (
          <>
            {(t.offers ?? []).length > 0 && <Offers {...c} />}
            <Recruit {...c} />
            {(t.offers ?? []).length === 0 && <Offers {...c} />}
          </>
        ) : (
          <PickArea {...c} />
        );
      case "practice":
        return area ? (
          <>
            <p class="small dim">點一位藝人送去上課。</p>
            {list(artists, "還沒有藝人。")}
            <Facilities {...c} />
          </>
        ) : (
          needArea
        );
      case "studio":
        return area ? (
          <>
            {list(artists.filter((a) => a.job && JOB_BY_ID[a.job.id]?.studio), "現在沒有人在錄音。配音、專輯這類案子要有錄音室，從藝人身上排。")}
            <Facilities {...c} />
          </>
        ) : (
          needArea
        );
      case "stage":
        return area ? (
          <>
            {list(artists.filter((a) => a.job && !JOB_BY_ID[a.job.id]?.studio), "舞台上現在沒人。點休息室的藝人幫他們接案。")}
            {areasOf(t).some(isGroupArea) && <Troupes {...c} />}
            <VenueFilm {...c} />
          </>
        ) : (
          needArea
        );
      case "lounge":
        return list(artists.filter((a) => !a.job && !a.lesson), artists.length ? "大家都在忙。" : "還沒有藝人，到櫃台徵選。");
      default:
        return (
          <>
            {p.common}
            {area && <Appraisal {...c} />}
          </>
        );
    }
  }
  switch (sel.tab) {
    case "people":
      return (
        <>
          {list(artists, "還沒有藝人，到櫃台徵選。")}
          {area && (
            <Btn kind="primary" onClick={() => go({ kind: "room", room: "desk" })}>
              去徵選
            </Btn>
          )}
        </>
      );
    case "jobs":
      return area ? (
        <>
          <Offers {...c} />
          {areasOf(t).some(isGroupArea) && <Troupes {...c} />}
          <VenueFilm {...c} />
          <Catalog {...c} />
        </>
      ) : (
        needArea
      );
    case "run":
      return area ? (
        <>
          <Btn kind={t.auto ? "primary" : "ghost"} onClick={() => act("setAuto", { on: !t.auto }, t.auto ? "已關閉自動排檔" : "已開啟自動排檔")}>
            自動排檔：{t.auto ? "開" : "關"}（閒置自動接案、累了自動休息）
          </Btn>
          <Facilities {...c} />
          <Slots {...c} />
          <MediaCard venture={vkey} />
          <BrandEntryCard venture={vkey} />
        </>
      ) : (
        needArea
      );
    case "books":
      return (
        <>
          {p.common}
          {area && <Appraisal {...c} />}
        </>
      );
    default:
      return (
        <>
          {HELP.map((h) => (
            <p key={h} class="small">
              {h}
            </p>
          ))}
          <p class="small">
            <b>新手任務</b>
          </p>
          {tutorialOf(v).map((q, i) => (
            <p key={q.label} class="small">
              {q.done ? "✅" : "⬜"} {i + 1}. {q.label}
            </p>
          ))}
        </>
      );
  }
}

export function TalentPanel({ s, v, vkey, common, onBack }: DeepSceneProps) {
  return <TalentGame s={s} v={v} vkey={vkey} onBack={onBack} render={(sel, go) => <PanelBody key={sel.kind === "artist" ? sel.id : sel.kind === "room" ? sel.room : sel.tab} s={s} v={v} vkey={vkey} sel={sel} go={go} common={common} />} />;
}
