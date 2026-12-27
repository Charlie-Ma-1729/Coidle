// 名冊外的新人：開藝人畫面時向伺服器抓一次，登記進名冊查詢（之後名字、資料才查得到）。
import { signal } from "@preact/signals";
import { registerNewcomers, type Newcomer } from "../../../../../shared/src/game/talent/pool";
import { request } from "../../../api";

/** 登記了幾位（畫面讀它才會在抓到之後重畫） */
export const newcomersSeen = signal(0);

export async function loadNewcomers(): Promise<void> {
  try {
    const { talents } = await request<{ talents: Newcomer[] }>("GET", "/api/talent/newcomers");
    registerNewcomers(talents);
    newcomersSeen.value = talents.length;
  } catch {
    // 抓不到就只顯示名冊裡的人
  }
}
