// 通知設定（推播）：每位玩家自己決定哪些事要通知，預設全部關閉。
// 偵測邏輯在 server/src/sim/alerts.ts（比對模擬前後的狀態，純函式）；這裡只放分類與設定的格式。

export type NotifyCat = "hold" | "event" | "inspection" | "complaint" | "stockout" | "cash" | "research" | "rndevent" | "build" | "levelup" | "voice" | "report" | "approval" | "dormancy" | "gov";

export type NotifyGroup = "urgent" | "ops" | "progress";

export interface NotifyCatDef {
  id: NotifyCat;
  icon: string;
  label: string;
  hint: string;
  group: NotifyGroup;
  /** 緊急：不受「同一座商場 N 分鐘內合併」限制，馬上送 */
  urgent?: boolean;
}

export const NOTIFY_GROUPS: Record<NotifyGroup, { label: string; hint: string }> = {
  urgent: { label: "需要你決定的事", hint: "放著可能吃虧，或商場會停下來等你" },
  ops: { label: "營運狀況", hint: "店裡出了狀況" },
  progress: { label: "進度與回報", hint: "做完了、升級了、日報出來了" },
};

export const NOTIFY_CATS: NotifyCatDef[] = [
  { id: "dormancy", icon: "💤", label: "你有一陣子沒上線了", hint: "你持有股份的商場，股東已經 7 天沒看到你；滿 10 天股利會先替你保管、股份可能被活躍股東承接", group: "urgent", urgent: true },
  { id: "hold", icon: "⏸", label: "商場暫停等你", hint: "重要事件讓時鐘停下來（沒人在線時才會停）", group: "urgent", urgent: true },
  { id: "event", icon: "⚡", label: "新的待決事件", hint: "有事件需要你選處理方式（不一定會暫停時間）", group: "urgent", urgent: true },
  { id: "rndevent", icon: "🧪", label: "研發出狀況", hint: "研發做到一半出事，要你選處理方式（沒處理就照預設）", group: "urgent", urgent: true },
  { id: "inspection", icon: "🧾", label: "稽查預告", hint: "衛生、消防、稅務等稽查要來了，可以先準備", group: "urgent", urgent: true },
  { id: "approval", icon: "🖋️", label: "核決申請", hint: "掌權者：有人超過額度等你核准；申請人：核准或駁回的結果", group: "urgent", urgent: true },
  { id: "complaint", icon: "📬", label: "新客訴", hint: "有客人投訴，逾期會自動處理", group: "ops" },
  { id: "stockout", icon: "📦", label: "店裡缺貨", hint: "直營店庫存歸零，客人買不到", group: "ops" },
  { id: "cash", icon: "💴", label: "資金見底", hint: "帳上資金變成負的", group: "ops", urgent: true },
  { id: "voice", icon: "🗣️", label: "熟客有話想說", hint: "熟客直接開口，需要你回應", group: "ops" },
  { id: "research", icon: "🧪", label: "研發完成", hint: "有新的研發成品（試吃／試用／試演／體驗）等你處理", group: "progress" },
  { id: "build", icon: "🏗️", label: "施工完成", hint: "新店、擴建或搬遷完工", group: "progress" },
  { id: "levelup", icon: "⭐", label: "商場升級", hint: "商場升到新等級", group: "progress" },
  { id: "gov", icon: "🏛️", label: "政府相關", hint: "得標、特許與案件快到期或被收回", group: "ops" },
  { id: "report", icon: "📰", label: "每日日報", hint: "每個遊戲日結算後送一則營收摘要（最吵，建議最後再開）", group: "progress" },
];

export const NOTIFY_CAT_BY_ID: Record<NotifyCat, NotifyCatDef> = Object.fromEntries(NOTIFY_CATS.map((c) => [c.id, c])) as Record<NotifyCat, NotifyCatDef>;

export interface NotifyPrefs {
  /** 開啟的分類；沒列＝關閉（預設全關） */
  cats: Partial<Record<NotifyCat, boolean>>;
}

export const DEFAULT_NOTIFY_PREFS: NotifyPrefs = { cats: {} };

/** 把不可信的輸入整理成合法設定：只認得已知的分類、值必須是布林 */
export function normalizeNotifyPrefs(x: unknown): NotifyPrefs {
  const cats: Partial<Record<NotifyCat, boolean>> = {};
  const raw = x && typeof x === "object" ? (x as { cats?: unknown }).cats : undefined;
  if (raw && typeof raw === "object") {
    for (const c of NOTIFY_CATS) {
      const v = (raw as Record<string, unknown>)[c.id];
      if (v === true) cats[c.id] = true;
    }
  }
  return { cats };
}

/** 一則偵測到的通知（還沒決定要送給誰） */
export interface NotifyAlert {
  cat: NotifyCat;
  title: string;
  body: string;
  /** 只送給這位玩家（沒有＝這座商場開了這個分類的每個人） */
  userId?: number;
}
