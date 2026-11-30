// 飯店第三期的事件（天氣、季節、旅行團、名人、同業反應…）。只 import 型別，避免和 hotelSpa 循環。
import type { HotelEventDef } from "./hotelSpa";

export const EVENTS_P3: HotelEventDef[] = [
  {
    id: "typhoon", icon: "🌀", title: "颱風接近", text: "預報說暴風圈明天會掃過來，已經有住客打電話問能不能改期。", defaultOption: "b",
    options: [
      { id: "a", label: "避難延住免費", hint: "0.5 天成本，口碑 +、避難所成就計數", costDays: 0.5, rep: 2, count: "shelter" },
      { id: "b", label: "照常營業", hint: "不花錢，兩天需求 −40%、取消增加", costDays: 0, dem: { pct: -0.4, days: 2 }, cancel: { add: 0.3, days: 2 } },
      { id: "c", label: "預防性全額退款並協助轉館", hint: "0.3 天成本，口碑 +、三天取消增加", costDays: 0.3, rep: 3, cancel: { add: 0.5, days: 3 } },
    ],
  },
  {
    id: "epidemic", icon: "🤧", title: "傳染病流行", text: "附近流感蔓延，住客開始取消。", defaultOption: "b",
    options: [
      { id: "a", label: "全額退款並公告消毒", hint: "0.6 天成本，口碑 +、取消暫增", costDays: 0.6, rep: 2, cancel: { add: 0.2, days: 5 } },
      { id: "b", label: "依取消政策處理", hint: "0.2 天成本，一週取消偏多", costDays: 0.2, cancel: { add: 0.3, days: 7 } },
      { id: "c", label: "轉推「ワーケーション長期住宿」", hint: "0.3 天成本，十天需求 +5%", costDays: 0.3, dem: { pct: 0.05, days: 10 } },
    ],
  },
  {
    id: "group_tour", icon: "🚌", title: "旅行團詢問", text: "旅行社問能不能接一整團，要求團體價。", defaultOption: "c",
    options: [
      { id: "a", label: "接下全團", hint: "0.2 天成本，四天需求 +25%；10% 服務翻車、口碑 −", costDays: 0.2, dem: { pct: 0.25, days: 4 }, risk: { p: 0.1, rep: -5 } },
      { id: "b", label: "只接一半客房", hint: "0.1 天成本，四天需求 +12%", costDays: 0.1, dem: { pct: 0.12, days: 4 } },
      { id: "c", label: "婉拒", hint: "不花錢", costDays: 0 },
    ],
  },
  {
    id: "celeb", icon: "🕶️", title: "名人忍び旅", text: "有位名人想悄悄來住一晚，希望不要被發現。", defaultOption: "c",
    options: [
      { id: "a", label: "保密包場一天", hint: "不花錢，口碑 +（名士の宿計數）", costDays: 0, rep: 3, count: "celeb" },
      { id: "b", label: "公開宣傳", hint: "不花錢，一週需求 +10%；40% 名人不悅、口碑 −", costDays: 0, dem: { pct: 0.1, days: 7 }, risk: { p: 0.4, rep: -8 } },
      { id: "c", label: "婉拒", hint: "不花錢", costDays: 0 },
    ],
  },
  {
    id: "volcano", icon: "🌋", title: "火山活動警戒", text: "氣象廳把這一帶的火山警戒升級了。", defaultOption: "b",
    options: [
      { id: "a", label: "租接駁巴士、發免費延期券", hint: "0.5 天成本，口碑 +", costDays: 0.5, rep: 1, dem: { pct: -0.1, days: 7 } },
      { id: "b", label: "公告照常營業", hint: "不花錢，十天需求 −30%", costDays: 0, dem: { pct: -0.3, days: 10 } },
      { id: "c", label: "暫時休館三天", hint: "不花錢，停業 3 天，口碑 +（安全至上）", costDays: 0, shut: 3, rep: 2 },
    ],
  },
  {
    id: "snow_stranded", icon: "❄️", title: "大雪交通中斷", text: "大雪讓電車停駛，住客被困在這裡。", defaultOption: "b",
    options: [
      { id: "a", label: "免費延泊、辦雪見企劃", hint: "0.4 天成本，口碑 +、三天需求 +10%", costDays: 0.4, rep: 3, dem: { pct: 0.1, days: 3 } },
      { id: "b", label: "提供轉乘協助", hint: "0.2 天成本", costDays: 0.2 },
      { id: "c", label: "不處理", hint: "不花錢，兩天需求 −25%、口碑小跌", costDays: 0, rep: -1, dem: { pct: -0.25, days: 2 } },
    ],
  },
  {
    id: "review_storm", icon: "⭐", title: "評價風波", text: "評論網站上出現一串負評，有幾則看起來是競爭對手灌的。", defaultOption: "a",
    options: [
      { id: "a", label: "公開回應並改善", hint: "0.2 天成本，口碑 +", costDays: 0.2, rep: 2 },
      { id: "b", label: "向平台申訴", hint: "不花錢，40% 申訴失敗、口碑 −", costDays: 0, risk: { p: 0.4, rep: -3 } },
      { id: "c", label: "買好評對沖", hint: "0.1 天成本，口碑 +；30% 被查到（景品表示法罰款、口碑大跌）", costDays: 0.1, rep: 4, risk: { p: 0.3, fine: 4, rep: -20 } },
    ],
  },
  {
    id: "inbound_tour", icon: "🌏", title: "訪日團客", text: "海外旅行社想包下週末的客房。", defaultOption: "b",
    options: [
      { id: "a", label: "多言語接待", hint: "0.3 天成本，五天需求 +20%、口碑 +", costDays: 0.3, rep: 2, dem: { pct: 0.2, days: 5 } },
      { id: "b", label: "照一般接待", hint: "不花錢，五天需求 +10%，語言不通口碑 −", costDays: 0, rep: -2, dem: { pct: 0.1, days: 5 } },
      { id: "c", label: "婉拒", hint: "不花錢", costDays: 0 },
    ],
  },
  {
    id: "fireworks", icon: "🎆", title: "花火大會", text: "附近這幾天辦花火大會，想看煙火的客人很多。", defaultOption: "b",
    options: [
      { id: "a", label: "開夜間觀賞プラン", hint: "0.3 天成本，兩天需求 +20%", costDays: 0.3, dem: { pct: 0.2, days: 2 } },
      { id: "b", label: "照常營業", hint: "不花錢，兩天需求 +5%", costDays: 0, dem: { pct: 0.05, days: 2 } },
      { id: "c", label: "和周邊店家聯名優惠", hint: "0.2 天成本，兩天需求 +10%、口碑 +", costDays: 0.2, rep: 1, dem: { pct: 0.1, days: 2 } },
    ],
  },
  {
    id: "rival_cut", icon: "🏷️", title: "同地區旅館降價搶客", text: "同一個溫泉地的競爭旅館推出大幅折扣，客人被分走了。", defaultOption: "c",
    options: [
      { id: "a", label: "跟進促銷", hint: "0.3 天成本，兩週需求 −3%", costDays: 0.3, dem: { pct: -0.03, days: 14 } },
      { id: "b", label: "強調服務與溫泉品質", hint: "0.5 天成本，口碑 +，兩週需求 −5%", costDays: 0.5, rep: 1, dem: { pct: -0.05, days: 14 } },
      { id: "c", label: "不理會", hint: "不花錢，兩週需求 −8%", costDays: 0, dem: { pct: -0.08, days: 14 } },
    ],
  },
];
