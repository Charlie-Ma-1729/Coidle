import { describe, expect, it } from "vitest";
import { GIFT, RESOLUTION, WITHDRAW, basisFor, bookSaleTax, canPropose, giftTax, liquidate, resolutionPayloadError, tally, withdrawBlocker, withdrawDiscount } from "./shareholder";
import { MARKET_TAX_RATE } from "./market";

describe("證券所得稅（二級市場）", () => {
  it("有紀錄的成本用平均成本，沒紀錄的部分用發行價", () => {
    expect(basisFor({ shares: 100, cost: 20_000 }, 100, 50, 150)).toBe(10_000);
    expect(basisFor({ shares: 100, cost: 20_000 }, 100, 150, 150)).toBe(20_000 + 50 * 150);
    expect(basisFor(null, 80, 80, 120)).toBe(9_600);
    // 持股比紀錄少（被轉走）時只認持有的部分
    expect(basisFor({ shares: 100, cost: 20_000 }, 40, 50, 150)).toBe(40 * 200 + 10 * 150);
  });
  it("獲利課 20.315%、虧損不退稅", () => {
    const g = bookSaleTax(1_000_000, 5_000, 600_000);
    expect(g.gain).toBe(395_000);
    expect(g.tax).toBe(Math.floor(395_000 * MARKET_TAX_RATE));
    const l = bookSaleTax(500_000, 2_500, 600_000);
    expect(l.gain).toBeLessThan(0);
    expect(l.tax).toBe(0);
  });
});

describe("撤資鎖定與折數", () => {
  const now = 1_000_000_000;
  it("沒有取得紀錄＝9 折、不鎖定；剛取得＝鎖定；未滿 28 遊戲日＝8.5 折", () => {
    expect(withdrawDiscount(null, now)).toBe(0.9);
    expect(withdrawBlocker(null, null, now)).toBeNull();
    expect(withdrawBlocker(now - 1000, null, now)).toMatch(/鎖定/);
    expect(withdrawDiscount(now - WITHDRAW.lockMs - 1, now)).toBe(0.85);
    expect(withdrawBlocker(now - WITHDRAW.lockMs - 1, null, now)).toBeNull();
    expect(withdrawDiscount(now - WITHDRAW.shortMs - 1, now)).toBe(0.9);
  });
  it("撤資冷卻", () => {
    expect(withdrawBlocker(null, now - 1000, now)).toMatch(/隔/);
    expect(withdrawBlocker(null, now - WITHDRAW.cooldownMs - 1, now)).toBeNull();
  });
});

describe("贈與稅", () => {
  it("免稅額以下不課、超過的部分 10%", () => {
    expect(giftTax(GIFT.exempt)).toBe(0);
    expect(giftTax(GIFT.exempt + 1_000_000)).toBe(100_000);
  });
});

describe("股東會表決", () => {
  const base = { eligible: 10_000 };
  it("提案權：持股 ≥ 5%（整數）", () => {
    expect(canPropose(500, 10_000)).toBe(true);
    expect(canPropose(499, 10_000)).toBe(false);
  });
  it("普通決議：贊成過半立刻通過；反對讓贊成不可能過半立刻否決", () => {
    expect(tally({ kind: "rename", yes: 5001, no: 0, ended: false, ...base }).status).toBe("passed");
    expect(tally({ kind: "rename", yes: 3000, no: 5000, ended: false, ...base }).status).toBe("rejected");
    expect(tally({ kind: "rename", yes: 3000, no: 1000, ended: false, ...base }).status).toBe("open");
  });
  it("投票期結束：普通要 1/3 出席且贊成 > 反對", () => {
    expect(tally({ kind: "dividend", yes: 2500, no: 1000, ended: true, ...base }).status).toBe("passed");
    expect(tally({ kind: "dividend", yes: 1000, no: 2500, ended: true, ...base }).status).toBe("rejected");
    const noQuorum = tally({ kind: "dividend", yes: 1000, no: 0, ended: true, ...base });
    expect(noQuorum.status).toBe("rejected");
    expect(noQuorum.quorum).toBe(false);
  });
  it("特別決議（解散）：贊成 ≥ 2/3 才過，過半不夠", () => {
    expect(tally({ kind: "dissolve", yes: 6000, no: 0, ended: false, ...base }).status).toBe("open"); // 還沒到全體 2/3，投票期內不定局
    expect(tally({ kind: "dissolve", yes: 6000, no: 0, ended: true, ...base }).status).toBe("passed"); // 出席 60% ≥ 1/2，贊成佔出席 100%
    expect(tally({ kind: "dissolve", yes: 6667, no: 0, ended: false, ...base }).status).toBe("passed");
    expect(tally({ kind: "dissolve", yes: 5000, no: 2600, ended: true, ...base }).status).toBe("rejected"); // 5000/7600 < 2/3
    expect(tally({ kind: "dissolve", yes: 5000, no: 2000, ended: true, ...base }).status).toBe("passed"); // 出席 70%、贊成 5/7 ≥ 2/3
    expect(tally({ kind: "dissolve", yes: 4000, no: 0, ended: true, ...base }).status).toBe("rejected"); // 出席不到 1/2
  });
  it("掌權者（持股過半）單獨就能通過普通決議，但解散要 2/3", () => {
    expect(tally({ kind: "appoint", yes: 5500, no: 4500, ended: false, ...base }).status).toBe("passed");
    expect(tally({ kind: "dissolve", yes: 5500, no: 4500, ended: false, ...base }).status).toBe("rejected");
  });
  it("議案內容驗證", () => {
    expect(resolutionPayloadError("rename", { name: "" })).toBeTruthy();
    expect(resolutionPayloadError("rename", { name: "北斗集團" })).toBeNull();
    expect(resolutionPayloadError("dividend", { amount: 0.5 })).toBeTruthy();
    expect(resolutionPayloadError("appoint", { userId: 3 })).toBeNull();
    expect(resolutionPayloadError("dissolve", {})).toBeNull();
    expect(RESOLUTION.maxOpen).toBe(1);
  });
});

describe("解散清算", () => {
  it("分配＋零頭＝清算池；個人扣 20% 稅、公司全額", () => {
    const p = liquidate({
      pool: 1_000_003,
      outstanding: 10_000,
      holders: [
        { userId: 1, shares: 6_000 },
        { userId: 2, shares: 3_000 },
      ],
      corps: [{ mallId: 9, shares: 1_000 }],
    });
    expect(p.paid + p.remainder).toBe(1_000_003);
    expect(p.persons[0]!.gross).toBe(600_001);
    expect(p.persons.reduce((a, l) => a + l.net, 0) + p.tax).toBe(p.persons.reduce((a, l) => a + l.gross, 0));
    expect(p.corps[0]!.gross).toBe(100_000);
    expect(p.tax).toBe(Math.floor(600_001 * 0.2) + Math.floor(300_000 * 0.2));
  });
});
