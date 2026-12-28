import { describe, expect, it } from "vitest";
import { TICKS_PER_DAY, type PublicMallState } from "@coidle/shared";
import { orderNotice } from "./orderNotice";

const st = (orders: unknown[]): PublicMallState => ({ tick: 10 * TICKS_PER_DAY, ventures: { talent: { orders } } }) as unknown as PublicMallState;
const order = { slot: "a:studio", n: 1, due: 70, label: "錄音室", paid: 0 };

describe("下單提示", () => {
  it("多了訂單就說下單與天數；沒多（立即完工）就不改原文字", () => {
    expect(orderNotice(st([]), st([order]))).toBe("已下單：錄音室 60 天後到貨");
    expect(orderNotice(st([order]), st([order]))).toBeNull();
    expect(orderNotice(st([]), st([]))).toBeNull();
  });
});
