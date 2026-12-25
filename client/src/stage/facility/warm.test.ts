import { describe, expect, it } from "vitest";
import { makeRng } from "../crowd";
import { parkingView } from "./parking";
import { warmFacility, type FacilityClock } from "./types";

const clock: FacilityClock = { minute: 14 * 60, open: 10, close: 21, weekend: false, flow: 1 };

/** 記下每次畫了哪些方塊，用來看畫面上有沒有東西在動 */
const rects = (draw: (g: never) => void): string => {
  const out: number[][] = [];
  const g = { rect: (...a: number[]) => (out.push(a), g), roundRect: (...a: number[]) => (out.push(a), g), circle: (...a: number[]) => (out.push(a), g), fill: () => g };
  draw(g as never);
  return JSON.stringify(out);
};

describe("切到停車場時", () => {
  it("快轉過後車和人已經在動", () => {
    const view = parkingView({ kind: "parking", spaces: 40, built: true }, makeRng(7), clock);
    const shot = () => rects((g) => view.drawDynamic(g, clock));
    warmFacility(view, clock);
    const before = shot();
    view.update(0.5, clock);
    expect(shot()).not.toBe(before);
  });
});
