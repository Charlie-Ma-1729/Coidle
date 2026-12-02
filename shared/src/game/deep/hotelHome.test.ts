import { describe, expect, it } from "vitest";
import { HOME_SITES, SITES, SITE_IDS, homeSiteList, siteDist, siteIsHome } from "./hotelData";

describe("旅館起步區跟著商場位置", () => {
  it("沒有位置或近畿起步＝舊表（與 SITES 內的 dist／home 相同）", () => {
    for (const id of SITE_IDS) {
      expect(siteDist(id, undefined)).toBe(SITES[id].dist);
      expect(siteDist(id, "osaka")).toBe(SITES[id].dist);
      expect(siteIsHome(id, "hyogo")).toBe(SITES[id].home);
    }
    expect(homeSiteList(undefined)).toEqual(HOME_SITES);
  });
  it("關東起步：箱根、鬼怒川、草津在附近，有馬變遠", () => {
    expect(siteIsHome("hakone", "tokyo")).toBe(true);
    expect(siteIsHome("kinugawa", "saitama")).toBe(true);
    expect(siteIsHome("arima", "tokyo")).toBe(false);
    expect(siteDist("arima", "tokyo")).toBeGreaterThan(siteDist("hakone", "tokyo"));
    expect(homeSiteList("tokyo")[0]).toBe("hakone");
  });
  it("北海道起步：登別是起步區；九州起步：別府與由布院在附近", () => {
    expect(siteIsHome("noboribetsu", "hokkaido")).toBe(true);
    expect(siteIsHome("beppu", "fukuoka")).toBe(true);
    expect(siteIsHome("yufuin", "oita")).toBe(true);
    expect(siteDist("noboribetsu", "fukuoka")).toBe(3);
  });
});
