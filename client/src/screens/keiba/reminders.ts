// 賽事提醒（存在這台裝置）：パドック開始前提醒一次。
export interface Reminder {
  id: string;
  label: string;
  postMs: number;
}
const KEY = "keiba-reminders";
/** 発走前幾秒提醒（剛好是パドック開始） */
export const REMIND_SECONDS = 660;

export function reminders(): Reminder[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Reminder[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
const save = (list: Reminder[]): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* 無痕模式等：不記就算了 */
  }
};
export function toggleReminder(r: Reminder): Reminder[] {
  const list = reminders();
  const next = list.some((x) => x.id === r.id) ? list.filter((x) => x.id !== r.id) : [...list, r];
  save(next);
  return next;
}
/** 到時間的提醒（回傳並移除；已經發走的直接丟掉） */
export function takeDue(now: number): Reminder[] {
  const list = reminders();
  const due = list.filter((r) => r.postMs - now <= REMIND_SECONDS * 1000);
  if (due.length) save(list.filter((r) => !due.includes(r)));
  return due.filter((r) => r.postMs > now);
}
