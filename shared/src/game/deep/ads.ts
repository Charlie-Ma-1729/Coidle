// ads 的深度模組（共用資料層）。設計見 docs/venture-ads.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「ads」那個子對話所有：動作清單與對商場的影響。內容池與公式在 adsData.ts，狀態型別也在那裡。
import type { DeepModule } from "./index";
import { noiseTraffic, totalNoise, type AdsDeep } from "./adsData";

export * from "./adsData";
export * from "./adsExtra";
export * from "./adsGrowth";

export const ADS_DEEP: DeepModule = {
  kind: "ads",
  actions: {
    upgrade: { label: "升級為媒體網（舊事業套用深度玩法）" },
    setBoard: { label: "買賣版位（電扶梯、入口牆…）" },
    sign: { label: "簽約" },
    counter: { label: "還價" },
    decline: { label: "婉拒" },
    rate: { label: "版位刊例倍率" },
    renew: { label: "續約" },
    terminate: { label: "撤檔" },
    resolveEvent: { label: "處理廣告事件" },
    policy: { label: "營運政策（安靜時段、剩餘聯播）" },
    auction: { label: "上架黃金檔競標" },
    cancelAuction: { label: "撤下競標" },
    refresh: { label: "換版素材" },
    advance: { label: "升級媒體網階段（付升階費）" },
    research: { label: "研發媒體技術" },
    hire: { label: "僱用／解僱人員" },
    psa: { label: "公益檔面數" },
    market: { label: "地區市場" },
  },
  /**
   * 嫌吵 → 在地客流：和規格本身的 fx（只算天吊屏超過 6 面）疊在一起會算兩次，
   * 所以這裡回傳「深度算法 ÷ 規格算法」的比值，兩者相乘剛好是深度算法（仍受 mergeFx 的 0.96 夾限）。
   * 深度狀態不存在（舊事業）就不動。
   */
  fx: (v, level) => {
    const a = v.deep?.ads as AdsDeep | undefined;
    if (!a) return {};
    const shops = 4 + 3 * level; // fx 拿不到店數，用等級估
    const deepMult = noiseTraffic(totalNoise(a, v.assets), shops);
    const specMult = 1 - Math.min(0.04, 0.004 * Math.max(0, (v.assets.screens ?? 0) - 6));
    return { localTraffic: deepMult / specMult };
  },
};
