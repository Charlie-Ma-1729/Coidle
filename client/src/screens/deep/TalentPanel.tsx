// 藝人經紀事務所的面板：事務所實景（Pixi）＋專攻、藝人名單（排案、課程、休養、續約）、徵選、設施與自動排檔、案子目錄。
import { JOBS, LESSONS, NPC_AGENCIES, alumniOf, areasOf, auditionDiscount, ROOM_SLOTS, SPECIALTIES, SPECIALTY_NAME, STUDIO_SLOTS, TALENT, artistsOf, dayOfTick, fansOf, jobBlocker, jobsOf, canLesson, rosterMax, roomsOf, studiosOf, talentOf, timeInfo, SPECS, type LessonKind, type Specialty, type TalentArtist, type TalentPlan } from "@coidle/shared";
import { useState } from "preact/hooks";
import { Btn, Card, Chip, Meter } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import { askOf, talentById, traitLabels } from "../../../../shared/src/game/talent/pool";
import type { DeepSceneProps } from "./index";
import { TalentStageView } from "./TalentStageView";
import { snapshotOf } from "./TalentStage.sim";

const OFFERS = [0.9, 1, 1.2] as const;
const PLAN_NAME: Record<TalentPlan, string> = { rest: "休養", normal: "一般", push: "衝刺" };
const AREA_NOTE: Record<Specialty, string> = {
  singer: "現場、專輯與音樂祭：案子短、報酬高、體力消耗大；夏祭與年末最忙。",
  voice: "廣播劇、遊戲、外語配音與新番動畫：案子偏長、要錄音室，穩定但起步慢。",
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

export function TalentPanel({ s, v, vkey }: DeepSceneProps) {
  const day = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const t = talentOf(v);
  const artists = artistsOf(v);
  const input = snapshotOf(v, { day, minute: clock.hour * 60 + clock.minute }, !!v.event);
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  const spec = SPECS.talent!;
  const max = rosterMax(v);
  const m = v.last?.m ?? {};
  const area = t.area;
  const rooms = roomsOf(v);
  const studios = studiosOf(v);
  const roomAsset = spec.assets.find((a) => a.id === "rehearsal")!;
  const studioAsset = spec.assets.find((a) => a.id === "studio")!;
  const [pickArea, setPickArea] = useState<Specialty>(area ?? "singer");
  const fans = artists.reduce((n, a) => n + fansOf(a), 0);

  return (
    <>
      <Card title="🎤 事務所實景" right={<Chip tone={area ? "pink" : "dim"}>{area ? `專攻：${SPECIALTY_NAME[area]}` : "尚未選專攻"}</Chip>}>
        <div class="stack">
          <TalentStageView input={input} />
          <p class="small dim">
            左邊練習室（鏡牆前上課）、中間舞台（聚光燈、LED 牆、粉絲揮螢光棒）、右邊錄音室（ON AIR 紅燈亮＝有人在錄）、左下休息室（休養的人冒 z、倒下的有紅十字）。
            每位藝人頭上是體力條與士氣圖示（愛心＝開心、烏雲＝低落）；粉絲 {fans.toLocaleString("en-US")} 人，人潮大小隨粉絲數長大。
          </p>
        </div>
      </Card>

      {!area && (
        <Card title="🎯 選定專攻領域">
          <div class="stack">
            <p class="small dim">先選一個專攻領域（專攻槽 1）。專攻的領域拿專精度加成；之後可以開第二專攻，但多角化要付管理費、專精也會分散。已有藝人時不能改。</p>
            <div class="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {SPECIALTIES.map((a) => (
                <Btn key={a} kind="primary" onClick={() => act("setSpecialty", { area: a }, `專攻領域：${SPECIALTY_NAME[a]}`)}>
                  {SPECIALTY_NAME[a]}
                </Btn>
              ))}
            </div>
            <p class="small dim">{SPECIALTIES.map((a) => `${SPECIALTY_NAME[a]}：${AREA_NOTE[a]}`).join("　")}</p>
          </div>
        </Card>
      )}

      {area && (
        <Card title="🌟 所屬藝人" right={<Chip tone="dim">{`${artists.length}／${max} 位`}</Chip>}>
          <div class="stack">
            <div class="kv-grid">
              <div>
                <small class="dim">平均人氣</small>
                <b>{(m.pop ?? 0).toFixed(1)}</b>
              </div>
              <div>
                <small class="dim">接案率</small>
                <b>{Math.round((m.busy ?? 0) * 100)}%</b>
              </div>
              <div>
                <small class="dim">昨日藝人底薪</small>
                <b>{money(m.payroll ?? 0)}</b>
              </div>
              <div>
                <small class="dim">累計完成案件</small>
                <b>{m.gigs ?? 0}</b>
              </div>
            </div>
            {artists.length === 0 && <p class="small dim">還沒有藝人。到下面「徵選」找人，簽約後才有收入；閒置的藝人只接得到小通告，案子要自己排檔（或開自動排檔）。</p>}
            {artists.map((a) => {
              const tl = talentById(a.id);
              const left = a.end - day;
              const busy = !!(a.job || a.lesson);
              return (
                <div key={a.id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span>
                      <b>{tl?.name ?? a.id}</b> <span class="small dim">{tl ? `${traitLabels(tl).join("・")}　${tl.birthplace}` : ""}</span>
                    </span>
                    <Chip tone={left <= 60 ? "amber" : "dim"}>{`合約剩 ${Math.max(0, left)} 天`}</Chip>
                  </div>
                  {tl && <p class="small dim">{tl.persona}</p>}
                  <div class="kv-grid">
                    <Meter label="人氣" value={a.pop} hint={a.pop.toFixed(0)} tone="pink" />
                    <Meter label={`實力（上限 ${a.pot}）`} value={a.skill} hint={a.skill.toFixed(0)} tone="cyan" />
                    <Meter label="體力" value={a.stamina} hint={a.stamina.toFixed(0)} />
                    <Meter label="士氣" value={a.morale} hint={a.morale.toFixed(0)} />
                    <Meter label="忠誠" value={a.loyalty} hint={a.loyalty.toFixed(0)} tone="amber" />
                  </div>
                  <p class="small">{stateText(a, day)}</p>
                  {a.poach && (
                    <div class="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <Chip tone="red">{`📨 ${NPC_AGENCIES[a.poach.by]} 挖角，剩 ${Math.max(0, a.poach.until - day)} 天`}</Chip>
                      <Btn small kind="primary" title={a.loyalty >= TALENT.poachStay ? "忠誠夠高，不處理他也會婉拒" : "不處理＝跳槽"} onClick={() => act("counter", { id: a.id }, "已慰留")}>
                        慰留 {money(Math.round(askOf(a.pop, a.pot) * TALENT.counterFee * a.poach.raise))}
                      </Btn>
                    </div>
                  )}
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {!busy &&
                      jobsOf(a.area).map((j) => {
                        const why = jobBlocker(v, a, j, day);
                        return (
                          <Btn key={j.id} small kind="primary" disabled={!!why} title={why ?? `${j.hint}（${j.days} 天）`} onClick={() => act("book", { id: a.id, job: j.id }, `已排「${j.name}」`)}>
                            {j.icon} {j.name}
                          </Btn>
                        );
                      })}
                    {a.job && (
                      <Btn small kind="ghost" onClick={() => act("cancelJob", { id: a.id }, "已取消案子（士氣 −3）")}>
                        取消案子
                      </Btn>
                    )}
                  </div>
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {!busy &&
                      (Object.keys(LESSONS) as LessonKind[]).map((k) => {
                        const why = canLesson(v, a, day);
                        const fee = TALENT.lessonFee[k];
                        return (
                          <Btn key={k} small kind="ghost" disabled={!!why} title={why ?? `${LESSONS[k].hint}（${TALENT.lessonDays} 天）`} onClick={() => act("lesson", { id: a.id, kind: k }, `已報名${LESSONS[k].name}`)}>
                            {LESSONS[k].icon} {LESSONS[k].name} {money(fee)}
                          </Btn>
                        );
                      })}
                    {!busy &&
                      (["rest", "normal", "push"] as TalentPlan[]).map((p) => (
                        <Btn key={p} small kind={(a.plan ?? "normal") === p ? "primary" : "ghost"} title={p === "rest" ? "體力快速回復，沒有收入" : p === "push" ? "小通告收入 ×1.5，體力與士氣慢慢掉" : "體力慢慢回復，接小通告"} onClick={() => act("setPlan", { id: a.id, plan: p }, `${PLAN_NAME[p]}`)}>
                          {PLAN_NAME[p]}
                        </Btn>
                      ))}
                    {left <= 60 &&
                      OFFERS.map((o) => (
                        <Btn key={o} small kind={o === 1 ? "primary" : "ghost"} disabled={(a.renewLock ?? 0) > day} title="續約談判：忠誠與士氣高比較容易；失敗忠誠 −6" onClick={() => act("renew", { id: a.id, offer: o }, "已送出續約條件（結果看日誌）")}>
                          續約 ×{o} {money(Math.round(askOf(a.pop, a.pot) * TALENT.renewMult * o))}
                        </Btn>
                      ))}
                    {a.pop >= TALENT.gradPop && (a.done ?? 0) >= TALENT.gradDone && (
                      <Btn small kind="ghost" title="風光畢業：畢業生讓徵選更便宜、候選人更好" onClick={() => act("graduate", { id: a.id }, "畢業了！")}>
                        🎓 畢業
                      </Btn>
                    )}
                    <Btn small kind="danger" onClick={() => act("release", { id: a.id }, "已解約")}>
                      解約 {money(Math.round(askOf(a.pop, a.pot) * TALENT.releaseFee))}
                    </Btn>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {area && (
        <Card title="🔍 徵選" right={<Chip tone="dim">{t.cands?.length ? `候選 ${t.cands.length} 位` : "尚無候選"}</Chip>}>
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
                <Btn key={n} small kind={n === 2 ? "primary" : "ghost"} onClick={() => act("audition", { tier: n, area: pickArea }, "徵選完成")}>
                  {n === 1 ? "公開徵選" : n === 2 ? "星探推薦" : "挖角名單"} {money(Math.round(TALENT.audition[n] * (1 - auditionDiscount(t))))}
                </Btn>
              ))}
            </div>
            {alumniOf(t) > 0 && <p class="small dim">畢業生 {alumniOf(t)} 位：徵選費 −{Math.round(auditionDiscount(t) * 100)}%、候選人人氣 +{Math.min(10, alumniOf(t) * 2)}。</p>}
            <p class="small dim">每次抽 {TALENT.candCount} 位候選（取代上一批）。公開徵選多是新人、素質普通；星探推薦已有些人氣；挖角名單人氣與素質都高，簽約金也貴。</p>
            {(t.cands ?? []).map((c) => {
              const tl = talentById(c.id);
              const why = artists.length >= max ? `最多 ${max} 位` : null;
              return (
                <div key={c.id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
                  <span class="small">
                    <b>{tl?.name ?? c.id}</b>　{tl ? traitLabels(tl).join("・") : ""}　人氣 {c.pop}・實力 {c.skill}・素質 {c.pot}
                    {tl && <span class="dim">　{tl.persona}</span>}
                  </span>
                  <div class="row" style={{ gap: 4, flexWrap: "wrap" }}>
                    {OFFERS.map((o) => (
                      <Btn key={o} small kind={o === 1 ? "primary" : "ghost"} disabled={!!why || (t.locks?.[c.id] ?? 0) > day} title="出價倍率越高越容易談成，起始忠誠也越高；談不成不扣錢、3 天內不再談" onClick={() => act("sign", { id: c.id, offer: o }, "已送出簽約條件（結果看日誌）")}>
                        {why ?? ((t.locks?.[c.id] ?? 0) > day ? "冷卻中" : `×${o} ${money(Math.round(c.ask * o))}`)}
                      </Btn>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {area && (
        <Card title="🎯 專攻槽" right={<Chip tone="dim">{t.area2 ? "2／2" : "1／2"}</Chip>}>
          <div class="stack">
            <p class="small">
              專攻 1：<b>{SPECIALTY_NAME[area]}</b>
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
      )}

      {area && (
        <Card title="🏢 設施與排檔">
          <div class="stack">
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <Btn small kind="ghost" onClick={() => act("buildFacility", { id: "rehearsal" }, "已增設練習室")}>
                {roomAsset.icon} 練習室（{rooms}／{roomAsset.max(s.level)}）＋1 {money(roomAsset.cost)}
              </Btn>
              <Btn small kind="ghost" onClick={() => act("buildFacility", { id: "studio" }, "已增設錄音室")}>
                {studioAsset.icon} 錄音室（{studios}／{studioAsset.max(s.level)}）＋1 {money(studioAsset.cost)}
              </Btn>
              <Btn small kind={t.auto ? "primary" : "ghost"} onClick={() => act("setAuto", { on: !t.auto }, t.auto ? "已關閉自動排檔" : "已開啟自動排檔")}>
                自動排檔：{t.auto ? "開" : "關"}
              </Btn>
            </div>
            <p class="small dim">
              練習室每間同時 {ROOM_SLOTS} 位上課、事務所多收 2 位藝人（基本 3 位，上限 {TALENT.rosterMaxHard}）；錄音室每間同時 {STUDIO_SLOTS} 個錄音案。自動排檔：閒置的藝人自動接最划算的案子、體力低於 40 自動休養到 85；課程與徵選要自己安排。
              通告報酬倍率在下方「定價」調，略高於 1 持平，過 1 客戶開始砍案子。
            </p>
          </div>
        </Card>
      )}

      {area && (
        <Card title="📋 案子目錄">
          <div class="stack">
            {areasOf(t).flatMap((x) => jobsOf(x)).map((j) => (
              <p key={j.id} class="small">
                <b>
                  {j.icon} {j.name}
                </b>
                　{j.days} 天・每日 {money(j.perDay)}（再乘人氣與品質）・人氣 ≥ {j.minPop}・實力 ≥ {j.minSkill}・體力 −{j.drain}／天{j.studio ? "・要錄音室" : ""}
                {j.months ? `・${j.months.join("／")} 月開案` : ""}
                <span class="dim">　{j.hint}</span>
              </p>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}
