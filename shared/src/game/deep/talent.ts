// talent（藝人經紀事務所）的深度模組：動作清單。規則在 deep/talentRules.ts；徵選、簽約與動作處理在 server/src/sim/deep/talent.ts。
import type { DeepModule } from "./index";

export const TALENT_DEEP: DeepModule = {
  kind: "talent",
  actions: {
    setSpecialty: { label: "選定專攻領域", scope: "authority" },
    audition: { label: "舉辦徵選", scope: "fin" },
    sign: { label: "簽約洽談", scope: "fin" },
    counter: { label: "慰留（回應挖角）", scope: "fin" },
    graduate: { label: "畢業（風光送別）" },
    openSecond: { label: "開第二專攻槽", scope: "authority" },
    formGroup: { label: "成立團體（偶像團體／樂團）", scope: "fin" },
    disbandGroup: { label: "解散團體" },
    bookGroup: { label: "排團體案子" },
    acceptOffer: { label: "接下外部邀約" },
    declineOffer: { label: "婉拒外部邀約" },
    bookVenue: { label: "安排商場場地演出" },
    makeFilm: { label: "拍自製電影（上映在自家影城）", scope: "fin" },
    licenseMerch: { label: "周邊授權（IP 聯名）", scope: "fin" },
    release: { label: "解約（付違約金）", scope: "fin" },
    renew: { label: "續約", scope: "fin" },
    book: { label: "排案子（檔期）" },
    cancelJob: { label: "取消案子" },
    lesson: { label: "安排課程" },
    setPlan: { label: "藝人的休養／一般／衝刺" },
    setAuto: { label: "自動排檔開關" },
    buildFacility: { label: "增設練習室／錄音室", scope: "fin" },
    sellFacility: { label: "賣掉練習室／錄音室", scope: "fin" },
  },
  lockLegacyAssets: true,
};
