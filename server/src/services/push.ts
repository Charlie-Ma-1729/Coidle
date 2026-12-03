import * as webpush from "web-push";
import type { Config } from "../config";
import type { Repo } from "../db/repo";
import { NOTIFY_CAT_BY_ID, type NotifyAlert } from "@coidle/shared";
import type { Notifier } from "./mallService";

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** 實際送出一則推播。失敗時丟出帶 statusCode 的錯誤（404/410 代表訂閱已失效）。 */
export type PushSender = (target: PushTarget, payload: string) => Promise<void>;

/** 非緊急的通知：同一位玩家在同一座商場 N 分鐘內最多收一次（把那段時間的事合併成一則），避免洗版 */
const THROTTLE_MS = 10 * 60_000;

/**
 * 推播通道（伺服器端）。每位玩家自己決定要收哪些分類（notify_prefs），預設全關；
 * 緊急類（需要你決定的事、資金見底）不受合併限制，其餘類別 10 分鐘內合併成一則。
 */
export class PushService implements Notifier {
  /** key: `${userId}:${mallId}` → 上次送出的時間（只算非緊急） */
  private lastSent = new Map<string, number>();

  constructor(
    private readonly repo: Repo,
    private readonly config: Pick<Config, "vapidPublicKey" | "vapidPrivateKey" | "vapidSubject">,
    private readonly now: () => number = Date.now,
    private sender: PushSender | null = null,
  ) {
    if (!this.sender && config.vapidPublicKey && config.vapidPrivateKey) {
      webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
      this.sender = (t, payload) => webpush.sendNotification(t, payload, { TTL: 3600 }).then(() => undefined);
    }
  }

  get enabled(): boolean {
    return this.sender !== null;
  }

  get publicKey(): string | null {
    return this.config.vapidPublicKey;
  }

  private send(sub: { endpoint: string; p256dh: string; auth: string }, body: string): void {
    this.sender?.({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, body).catch((e: { statusCode?: number }) => {
      if (e.statusCode === 404 || e.statusCode === 410) this.repo.removePushSub(sub.endpoint);
    });
  }

  /** 把偵測到的事依每位玩家的設定分送；沒開的分類一律不送 */
  notifyAlerts(mallId: number, alerts: NotifyAlert[]): void {
    if (!this.sender || alerts.length === 0) return;
    const subs = this.repo.pushSubsForMall(mallId);
    const byUser = new Map<number, typeof subs>();
    for (const s of subs) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);
    for (const [userId, list] of byUser) {
      const prefs = this.repo.notifyPrefs(userId, mallId);
      const mine = alerts.filter((a) => prefs.cats[a.cat] === true && (a.userId === undefined || a.userId === userId));
      if (mine.length === 0) continue;
      const urgent = mine.filter((a) => NOTIFY_CAT_BY_ID[a.cat].urgent);
      const calm = mine.filter((a) => !NOTIFY_CAT_BY_ID[a.cat].urgent);
      const key = `${userId}:${mallId}`;
      const throttled = this.now() - (this.lastSent.get(key) ?? 0) < THROTTLE_MS;
      const send = [...urgent, ...(throttled ? [] : calm)];
      if (send.length === 0) continue;
      if (calm.length > 0 && !throttled) this.lastSent.set(key, this.now());
      const first = send[0]!;
      const title = send.length === 1 ? first.title : `${first.title}（還有 ${send.length - 1} 件）`;
      const body = send.length === 1 ? first.body : send.map((a) => a.title).join("\n").slice(0, 180);
      const payload = JSON.stringify({ title, body, mallId, tag: urgent.length > 0 ? "urgent" : "calm" });
      for (const sub of list) this.send(sub, payload);
    }
  }

  /** 測試通知：送給這位玩家自己所有的裝置（不看分類設定），讓人確認收得到。回傳送出的裝置數 */
  sendTest(userId: number): number {
    if (!this.sender) return 0;
    const subs = this.repo.pushSubsForUser(userId);
    const payload = JSON.stringify({ title: "🔔 Coidle 測試通知", body: "收到這則就代表通知可以正常運作。", tag: "test" });
    for (const sub of subs) this.send(sub, payload);
    return subs.length;
  }
}
