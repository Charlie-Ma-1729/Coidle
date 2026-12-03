// 旅館的評價回覆、OTA 應收款與跨事業連動（venture-hotel.md H 節的簡化版：只有夾限的效果，沒有事業之間的金流）。
import { vScale } from "../economy";

export const HOTEL_REVIEW = {
  /** 每天免費回覆次數；超過要營業職員 */
  freePerDay: 3,
  apology: 0.012,
  coupon: 0.035,
  couponCost: vScale(20_000),
  /** 買好評（ステマ規制）：立刻加分，之後 60 天每天有機率被查到 */
  fake: 0.15,
  fakeCost: vScale(150_000),
  fakeDays: 60,
  fakeCatchPerDay: 0.006,
  fakePenalty: 0.6,
} as const;
/** OTA 房費幾天後入帳 */
export const OTA_AR_DAYS = 7;

export interface HotelSyn {
  travel?: boolean;
  cold?: boolean;
  power?: boolean;
  ads?: boolean;
  staffing?: boolean;
}
export const HOTEL_LINK = { travelGroup: 1.1, coldFood: 0.94, powerUtil: 0.95, adsDemand: 1.03, staffingDays: 0.7 } as const;
export const HOTEL_LINK_LABEL: { id: keyof HotelSyn; icon: string; on: string; off: string }[] = [
  { id: "travel", icon: "🧳", on: "商場旅行社套票：團體客需求 +10%", off: "商場開旅行社店，團體客會變多" },
  { id: "cold", icon: "🧊", on: "物流冷鏈：食材成本 −6%", off: "物流有冷藏倉庫時食材較省" },
  { id: "power", icon: "⚡", on: "集團電力：水電燃料 −5%", off: "有電力事業時水電燃料較省" },
  { id: "ads", icon: "📺", on: "集團廣告：休閒客需求 +3%", off: "廣告事業有看板時休閒客變多" },
  { id: "staffing", icon: "🎓", on: "人力派遣・教育：研修天數 −30%", off: "有人力事業時研修較快" },
];
