import {
  COMPLAINT_CAUSES,
  COMPLAINT_OPTIONS,
  COMPLAINT_TONES,
  EVENT_BY_ID,
  REVIEW_REPLIES,
  STANCES,
  WALK_SITUATIONS,
  complaintCost,
  COMPLAINT_CHOICES,
  LEGAL_PLANS,
  LEGAL_TIERS,
  autoComplaintOption,
  guestTodoCount,
  isHourOpen,
  isPaused,
  periodOf,
  timeInfo,
  type InboxItem,
  type PublicMallState,
  type ReviewReplyId,
  type WalkVoice, hoursOn, siteOf } from "@coidle/shared";
import { EventChoiceCard } from "../components/EventCards";
import { Btn, Card, Chip, Empty } from "../components/ui";
import { gameDeadline, gameDuration, money } from "../format";
import { PERSONA_ICONS } from "../icons";
import { run, state } from "../store";
import { Legal } from "./Legal";
import { Regulars, VoiceCard } from "./Regulars";

const MOOD: Record<WalkVoice["mood"], { icon: string; label: string; tone: "green" | "amber" | "red" | "cyan" }> = {
  happy: { icon: "😄", label: "開心", tone: "green" },
  annoyed: { icon: "😒", label: "不耐煩", tone: "amber" },
  angry: { icon: "😡", label: "生氣", tone: "red" },
  curious: { icon: "🤔", label: "需要幫忙", tone: "cyan" },
};

const PERSONA_NAME: Record<string, string> = {
  tourist: "觀光客",
  local: "在地客",
  commuter: "上班族",
  family: "家庭",
  student: "學生",
  couple: "情侶",
};

function Stars({ n }: { n: number }) {
  return (
    <span class="stars" aria-label={`${n} 顆星`}>
      {"★".repeat(n)}
      <span class="dim">{"★".repeat(5 - n)}</span>
    </span>
  );
}

export function WalkCard({ s, bare }: { s: PublicMallState; bare?: boolean }) {
  const t = timeInfo(s.tick);
  const open = isHourOpen(hoursOn(s, timeInfo(s.tick).offDay).open, hoursOn(s, timeInfo(s.tick).offDay).close, t.hour);
  const cooldown = s.walk.nextTick - s.tick;
  const voices = s.walk.voices.filter((v) => v.expireTick >= s.tick);
  const period = periodOf(t.hour, t.offDay, siteOf(s.site));
  const hint = !open
    ? "商場打烊中，店裡沒有客人可以聊。"
    : isPaused(s.clock)
      ? "時間暫停中。"
      : cooldown > 0
        ? `剛巡過場，約 ${gameDuration(cooldown).replace("約 ", "")}後客人換一批再來。`
        : period === "peak"
          ? "現在是尖峰時段，客人最多、狀況也最多。"
          : "聽聽此刻店裡客人在說什麼。";
  return (
    <Card
      title={bare ? "🗣️ 客人的心聲" : "🚶 巡場"}
      right={
        bare ? undefined : (
          <Btn kind="primary" small disabled={!open || cooldown > 0} onClick={() => run({ type: "walkFloor" })}>
            巡一圈
          </Btn>
        )
      }
    >
      <p class="small dim">{bare ? "巡店時用各店的「聊聊」聽客人說話，聽到的心聲會出現在這裡，可以當場回應。" : hint}</p>
      {voices.length === 0 ? (
        <Empty>{open ? "還沒巡場，或客人都已離開。" : "打烊了。"}</Empty>
      ) : (
        <div class="stack">
          {voices.map((v) => {
            const sit = WALK_SITUATIONS[v.situation];
            const shop = s.shops.find((x) => x.id === v.shopId);
            const mood = MOOD[v.mood];
            if (!sit) return null;
            return (
              <div class="voice" key={v.id}>
                <div class="row">
                  <span class="big-emoji">{PERSONA_ICONS[v.persona]}</span>
                  <Chip tone={mood.tone}>
                    {mood.icon} {mood.label}
                  </Chip>
                  <span class="small dim">
                    {PERSONA_NAME[v.persona]}・{shop?.name}
                  </span>
                </div>
                <p class="quote">「{v.text}」</p>
                <div class="row">
                  {sit.options.map((o) => (
                    <Btn key={o.id} small disabled={o.cost > s.funds} onClick={() => run({ type: "walkAct", voiceId: v.id, optionId: o.id })}>
                      {o.label}
                      {o.cost > 0 ? `（${money(o.cost)}）` : ""}
                    </Btn>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function ComplaintCard({ s, item }: { s: PublicMallState; item: InboxItem }) {
  const shop = s.shops.find((x) => x.id === item.shopId);
  const cause = item.cause ? COMPLAINT_CAUSES[item.cause] : undefined;
  const tone = item.tone ? COMPLAINT_TONES[item.tone] : undefined;
  const price = shop?.price ?? 1000;
  const fallback = COMPLAINT_OPTIONS.find((o) => o.id === autoComplaintOption(item.tone ?? "sincere", price, s.guestPrefs));
  return (
    <div class="alert red">
      <div class="row between">
        <h4>
          {cause?.icon} 客訴・{cause?.label}
        </h4>
        <span class="small dim">{gameDeadline(item.deadlineTick, s.tick)} 前處理</span>
      </div>
      <div class="row">
        <span>{PERSONA_ICONS[item.persona]}</span>
        <span class="small dim">
          {PERSONA_NAME[item.persona]}・{shop?.name}
        </span>
        {tone && (
          <Chip tone={item.tone === "demanding" ? "red" : item.tone === "angry" ? "amber" : "green"}>
            語氣：{tone.label}
          </Chip>
        )}
      </div>
      <p class="quote">「{item.text}」</p>
      {tone && <p class="small dim">{tone.hint}</p>}
      {item.cause && ["dirty", "facility", "quality", "price"].includes(item.cause) && item.tone !== "sincere" && (
        <p class="small" style={{ color: "var(--amber, #d89b00)" }}>
          ⚖️ 嚴重客訴處理不當（尤其是拒絕、逾時沒回），有機會升級成法律糾紛。
        </p>
      )}
      <div class="row">
        {COMPLAINT_OPTIONS.map((o) => {
          const cost = complaintCost(o.id, price);
          return (
            <Btn key={o.id} small title={o.hint} disabled={cost > s.funds} onClick={() => run({ type: "resolveInbox", uid: item.uid, optionId: o.id }, `已處理：${o.label}`)}>
              {o.label}
              {cost > 0 ? `（${money(cost)}）` : ""}
            </Btn>
          );
        })}
      </div>
      <p class="small dim">逾時將依偏好自動：{fallback?.label}（人氣會再扣一點點）</p>
    </div>
  );
}

function ReviewCard({ s, item }: { s: PublicMallState; item: InboxItem }) {
  const shop = s.shops.find((x) => x.id === item.shopId);
  return (
    <div class="alert cyan">
      <div class="row between">
        <h4>
          <Stars n={item.stars ?? 3} /> 網路評價
        </h4>
        <span class="small dim">{gameDeadline(item.deadlineTick, s.tick)} 前可回覆</span>
      </div>
      <p class="small dim">
        {PERSONA_ICONS[item.persona]} {PERSONA_NAME[item.persona]}
        {shop ? `・${shop.name}` : ""}
      </p>
      <p class="quote">「{item.text}」</p>
      <div class="row">
        {REVIEW_REPLIES.map((r) => (
          <Btn key={r.id} small title={r.hint} onClick={() => run({ type: "resolveInbox", uid: item.uid, optionId: r.id }, r.id === "ignore" ? "已略過" : "已回覆")}>
            {r.label}
          </Btn>
        ))}
      </div>
    </div>
  );
}

export function TodoCard({ s }: { s: PublicMallState }) {
  const guestEvents = s.pending.filter((p) => EVENT_BY_ID[p.defId]?.category === "guest");
  const complaints = s.inbox.filter((i) => i.kind === "complaint");
  const reviews = s.inbox.filter((i) => i.kind === "review");
  const total = guestTodoCount(s);
  return (
    <Card title={`📬 待處理（${total}）`}>
      {total === 0 ? (
        <Empty>目前沒有客人在等你。巡一圈場，說不定有驚喜。</Empty>
      ) : (
        <div class="stack">
          {guestEvents.map((p) => (
            <EventChoiceCard key={p.uid} s={s} p={p} />
          ))}
          {complaints.map((c) => (
            <ComplaintCard key={c.uid} s={s} item={c} />
          ))}
          {reviews.map((r) => (
            <ReviewCard key={r.uid} s={s} item={r} />
          ))}
          {/* 常客心聲也算在待處理的數字裡，就直接在這裡回應，不用再跑去熟客頁找 */}
          {(s.voices ?? []).map((v) => (
            <VoiceCard key={v.uid} s={s} v={v} />
          ))}
        </div>
      )}
    </Card>
  );
}

export function ReviewLog({ s }: { s: PublicMallState }) {
  return (
    <Card title="⭐ 近期評價">
      {s.reviewLog.length === 0 ? (
        <Empty>還沒有處理過的評價。</Empty>
      ) : (
        <div class="stack">
          {s.reviewLog.slice(0, 8).map((r, i) => (
            <div class="report-row" key={i}>
              <div class="row between">
                <Stars n={r.stars} />
                <span class="small dim">
                  {r.reply === null || r.reply === "ignore" ? "未回覆" : r.reply === "auto" ? "自動回覆" : `已回覆：${REVIEW_REPLIES.find((x) => x.id === r.reply)?.label}`}
                </span>
              </div>
              <p class="small">{r.text}</p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function GuestPrefs({ s }: { s: PublicMallState }) {
  const p = s.guestPrefs;
  const optLabel = (id: string) => COMPLAINT_OPTIONS.find((o) => o.id === id)?.label ?? id;
  const sel = (value: string, opts: { v: string; l: string }[], onChange: (v: string) => void) => (
    <select value={value} onChange={(e) => onChange((e.target as HTMLSelectElement).value)}>
      {opts.map((o) => (
        <option key={o.v} value={o.v}>
          {o.l}
        </option>
      ))}
    </select>
  );
  const complaintOpts = [{ v: "", l: "依上面的偏好" }, ...COMPLAINT_CHOICES.map((id) => ({ v: id, l: optLabel(id) }))];
  const legalOpts = [{ v: "", l: "依上面的偏好" }, ...LEGAL_PLANS.map((o) => ({ v: o.id, l: `${o.label}：${o.hint}` }))];
  const replyOpts = [{ v: "", l: "依「自動禮貌回覆」開關" }, ...REVIEW_REPLIES.map((r) => ({ v: r.id, l: r.id === "ignore" ? "不回覆" : r.label }))];
  const setReview = (star: string, v: string) => {
    const next = { ...(p.reviewByStars ?? {}) };
    if (v) next[star] = v as ReviewReplyId;
    else delete next[star];
    run({ type: "setGuestPrefs", reviewByStars: next });
  };
  const setComplaint = (patch: Partial<NonNullable<typeof p.complaint>>) => run({ type: "setGuestPrefs", complaint: { ...(p.complaint ?? {}), ...patch } });
  const setLegal = (patch: Partial<NonNullable<typeof p.legal>>) => run({ type: "setGuestPrefs", legal: { ...(p.legal ?? {}), ...patch } });
  const capInput = (value: number | undefined, onSet: (n: number) => void) => (
    <input
      type="number"
      min={0}
      step={1000}
      value={value ?? 0}
      style={{ width: 120 }}
      onChange={(e) => {
        const n = Number((e.target as HTMLInputElement).value);
        if (Number.isFinite(n) && n >= 0) onSet(Math.round(n));
      }}
    />
  );
  return (
    <Card title="⚙️ 離線時的處理偏好">
      <div class="stack">
        <p class="small dim">你不在的時候，客訴、評價與法律糾紛會依這些偏好自動處理。細項沒設就照下面的整體偏好。</p>
        <div class="seg">
          {STANCES.map((st) => (
            <button key={st.id} class={p.complaintStance === st.id ? "active" : ""} onClick={() => run({ type: "setGuestPrefs", complaintStance: st.id })}>
              <b>{st.label}</b>
              <small>{st.hint}</small>
            </button>
          ))}
        </div>
        <label class="row">
          <input type="checkbox" checked={p.autoReplyReviews} onChange={(e) => run({ type: "setGuestPrefs", autoReplyReviews: (e.target as HTMLInputElement).checked })} />
          <span>評價沒人回時，自動送出禮貌的感謝回覆</span>
        </label>

        <h4>一般客訴</h4>
        <label class="row between">
          <span>客人語氣正常</span>
          {sel(p.complaint?.normal ?? "", complaintOpts, (v) => setComplaint({ normal: (v || undefined) as never }))}
        </label>
        <label class="row between">
          <span>強勢索討的客人</span>
          {sel(p.complaint?.demanding ?? "", complaintOpts, (v) => setComplaint({ demanding: (v || undefined) as never }))}
        </label>
        <label class="row between">
          <span>單筆自動花費上限（0＝不限，超過改道歉）</span>
          {capInput(p.complaint?.cap, (n) => setComplaint({ cap: n }))}
        </label>
        <p class="small dim">婉拒會讓一般客人不滿（人氣 −0.9），也更容易被升級成法律糾紛；只建議對強勢索討者使用。</p>

        <h4>評價（依星數）</h4>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} class="row between">
            <span>{"★".repeat(n)}</span>
            {sel(p.reviewByStars?.[String(n)] ?? "", replyOpts, (v) => setReview(String(n), v))}
          </label>
        ))}

        <h4>法律糾紛（依請求金額）</h4>
        {LEGAL_TIERS.map((t) => (
          <label key={t.id} class="row between">
            <span>{t.label}</span>
            {sel(p.legal?.[t.id] ?? "", legalOpts, (v) => setLegal({ [t.id]: v || undefined }))}
          </label>
        ))}
        <label class="row between">
          <span>每階段自動花費上限（0＝不限，超過改自己處理）</span>
          {capInput(p.legal?.cap, (n) => setLegal({ cap: n }))}
        </label>
        <p class="small dim">自動花費包含示談金、和解金與律師費。資金不足時一律退回不花錢的選項。敗訴的賠償由判決決定，不受上限約束。</p>
      </div>
    </Card>
  );
}

export function Guests() {
  const s = state.value;
  if (!s) return null;
  return (
    <>
      <WalkCard s={s} />
      <TodoCard s={s} />
      <Legal />
      <Regulars />
      <div class="grid two">
        <ReviewLog s={s} />
        <GuestPrefs s={s} />
      </div>
    </>
  );
}
