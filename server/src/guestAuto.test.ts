import { describe, expect, it } from "vitest";
import {
  SMALL_CLAIM_LIMIT,
  autoComplaintOption,
  autoLegalOption,
  autoReviewReply,
  defaultComplaintOption,
  defaultLegalOption,
  legalOptions,
  legalTierOf,
  planOption,
  type GuestPrefs,
} from "@coidle/shared";
import { applyCommand, createInitialState } from "./sim";

import { TICK_MINUTES } from "@coidle/shared";
const START = (Date.UTC(2027, 2, 2) - 9 * 3_600_000) / (TICK_MINUTES * 60_000);
const base = (p: Partial<GuestPrefs> = {}): GuestPrefs => ({ complaintStance: "balanced", autoReplyReviews: true, ...p });
const kase = (claim: number, stage: "demand" | "mediation" | "trial" = "demand") => ({ stage, claim, lawyer: false });

describe("離線處理：沒設細項＝沿用舊行為", () => {
  it("客訴、評價、糾紛都和舊偏好一致", () => {
    for (const stance of ["soft", "balanced", "firm"] as const) {
      for (const tone of ["sincere", "angry", "demanding"] as const) {
        expect(autoComplaintOption(tone, 1000, base({ complaintStance: stance }))).toBe(defaultComplaintOption(tone, stance));
      }
      for (const stage of ["demand", "mediation", "trial"] as const) {
        expect(autoLegalOption(kase(900_000, stage), base({ complaintStance: stance }))).toBe(defaultLegalOption(stage, stance));
      }
    }
    expect(autoReviewReply(2, base())).toBe("auto");
    expect(autoReviewReply(2, base({ autoReplyReviews: false }))).toBeNull();
  });
});

describe("離線處理：評價依星數", () => {
  it("有設的星數用設定、ignore＝不回、沒設的星數沿用開關", () => {
    const p = base({ reviewByStars: { "1": "sincere", "2": "sincere", "5": "ignore" } });
    expect(autoReviewReply(1, p)).toBe("sincere");
    expect(autoReviewReply(2, p)).toBe("sincere");
    expect(autoReviewReply(3, p)).toBe("auto");
    expect(autoReviewReply(5, p)).toBeNull();
    expect(autoReviewReply(5, { ...p, autoReplyReviews: false })).toBeNull();
    expect(autoReviewReply(3, { ...p, autoReplyReviews: false })).toBeNull();
  });
});

describe("離線處理：一般客訴", () => {
  it("正常語氣與強勢索討各自設定，超過單筆上限改道歉", () => {
    const p = base({ complaint: { normal: "comp", demanding: "decline", cap: 0 } });
    expect(autoComplaintOption("sincere", 1000, p)).toBe("comp");
    expect(autoComplaintOption("angry", 1000, p)).toBe("comp");
    expect(autoComplaintOption("demanding", 1000, p)).toBe("decline");
    // 招待約 2 倍售價：售價 1000 → 2000；上限 1500 擋下，婉拒免費不受限
    const capped = base({ complaint: { normal: "refund", demanding: "decline", cap: 1500 } });
    expect(autoComplaintOption("sincere", 1000, capped)).toBe("apologize");
    expect(autoComplaintOption("sincere", 100, capped)).toBe("refund");
    expect(autoComplaintOption("demanding", 100_000, capped)).toBe("decline");
  });
});

describe("離線處理：法律糾紛依金額分級", () => {
  it("金額分級邊界", () => {
    expect(legalTierOf(SMALL_CLAIM_LIMIT)).toBe("small");
    expect(legalTierOf(SMALL_CLAIM_LIMIT + 1)).toBe("mid");
    expect(legalTierOf(5_000_000)).toBe("mid");
    expect(legalTierOf(5_000_001)).toBe("large");
  });

  it("各級各自的方針、各階段對應到合法選項", () => {
    const p = base({ legal: { small: "self", mid: "lawyer", large: "settle" } });
    expect(autoLegalOption(kase(300_000), p)).toBe("negotiate");
    expect(autoLegalOption(kase(2_000_000), p)).toBe("lawyer");
    expect(autoLegalOption(kase(9_000_000), p)).toBe("settle");
    for (const plan of ["settle", "self", "lawyer", "hard"] as const) {
      for (const stage of ["demand", "mediation", "trial"] as const) {
        const c = kase(1_000_000, stage);
        expect(legalOptions(c).some((o) => o.id === planOption(stage, plan)), `${plan}/${stage}`).toBe(true);
      }
    }
    expect(autoLegalOption(kase(300_000), base({ legal: { small: "hard" } }))).toBe("refuse");
  });

  it("超過每階段自動花費上限就改自己處理（不花錢）；上限內照方針", () => {
    const c = kase(9_000_000);
    const settleCost = legalOptions(c).find((o) => o.id === "settle")!.cost;
    expect(autoLegalOption(c, base({ legal: { large: "settle", cap: settleCost } }))).toBe("settle");
    expect(autoLegalOption(c, base({ legal: { large: "settle", cap: settleCost - 1 } }))).toBe("negotiate");
    expect(autoLegalOption(c, base({ legal: { large: "lawyer", cap: 1 } }))).toBe("negotiate");
    expect(autoLegalOption(kase(9_000_000, "trial"), base({ legal: { large: "settle", cap: 1 } }))).toBe("contest");
    // 已委任律師就不再收費：律師方針不受上限影響
    expect(autoLegalOption({ ...c, lawyer: true }, base({ legal: { large: "lawyer", cap: 1 } }))).toBe("lawyer");
  });
});

describe("離線處理：指令檢查", () => {
  const s0 = () => createInitialState(7, START);
  it("合法設定會存下來、非法值被拒絕且不改狀態", () => {
    const ok = applyCommand(s0(), {
      type: "setGuestPrefs",
      reviewByStars: { "1": "sincere" },
      complaint: { normal: "comp", cap: 5000 },
      legal: { small: "self", large: "lawyer", cap: 1_000_000 },
    });
    expect(ok.ok).toBe(true);
    const g = ok.ok ? ok.state.guestPrefs : null;
    expect(g?.reviewByStars).toEqual({ "1": "sincere" });
    expect(g?.complaint).toMatchObject({ normal: "comp", cap: 5000 });
    expect(g?.legal).toMatchObject({ small: "self", large: "lawyer", cap: 1_000_000 });
    const bad = [
      { reviewByStars: { "9": "polite" } },
      { reviewByStars: { "1": "rude" } },
      { complaint: { normal: "bribe" } },
      { complaint: { cap: -1 } },
      { legal: { small: "pray" } },
      { legal: { cap: Number.NaN } },
    ];
    for (const b of bad) expect(applyCommand(s0(), { type: "setGuestPrefs", ...b } as never).ok, JSON.stringify(b)).toBe(false);
  });
});
