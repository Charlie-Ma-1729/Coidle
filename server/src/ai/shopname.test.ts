import { describe, expect, it } from "vitest";
import { checkShopName } from "./validate";

describe("checkShopName", () => {
  it("正常店名不會被子字串誤判成 0 分", () => {
    for (const n of ["全家福食堂", "大丸子屋", "Pineapple", "Airline咖啡", "樂天派雜貨", "たこやきのおみせ", "ほんきどーて", "30嵐", "Channel"]) expect(checkShopName(n)).toBeNull();
  });
  it("不當字眼、敏感地名、整個就是真實品牌仍擋", () => {
    for (const n of ["智障拉麵", "西成食堂", "星巴克", "uniqlo", "www.abc.com"]) expect(checkShopName(n)).not.toBeNull();
  });
});
