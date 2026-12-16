/**
 * 真實品牌／企業詞表：事業自取的名稱（交通卡等）不能含這些字。
 * 專案規則：品牌全虛構，不用真實企業名（股市地名例外，但品牌仍不可用）。
 * 比對前會轉小寫、全形轉半形、去掉空白與常見符號；要擴充就在這裡加字。
 */
export const BRAND_WORDS: readonly string[] = [
  // 交通卡／鐵道
  "suica", "pasmo", "icoca", "toica", "manaca", "kitaca", "sugoca", "nimoca", "pitapa", "hayakaken",
  "西瓜卡", "スイカ", "パスモ", "イコカ", "ic卡", "jr", "ｊｒ", "新幹線", "のぞみ", "ひかり", "こだま",
  "東京メトロ", "东京地铁", "東京地下鉄", "都営", "小田急", "京王", "東急", "西武", "東武", "京急", "京成", "相鉄", "阪急", "阪神", "近鉄", "南海", "名鉄", "西鉄", "京阪",
  "odakyu", "keio", "tokyu", "seibu", "tobu", "keikyu", "keisei", "hankyu", "hanshin", "kintetsu", "nankai", "meitetsu", "nishitetsu", "keihan",
  // 支付／點數／電商／通信
  "paypay", "rakuten", "楽天", "乐天", "ポンタ", "ponta", "dポイント", "tポイント", "waon", "nanaco", "edy", "au pay", "メルカリ", "mercari", "amazon", "亞馬遜", "亚马逊",
  "visa", "mastercard", "jcb", "amex", "americanexpress", "applepay", "googlepay", "linepay", "line",
  "docomo", "ドコモ", "softbank", "ソフトバンク", "kddi",
  // 大型企業
  "toyota", "豐田", "丰田", "sony", "索尼", "panasonic", "nintendo", "任天堂", "honda", "本田", "mitsubishi", "三菱", "mitsui", "三井", "sumitomo", "住友", "aeon", "イオン", "永旺", "seven-eleven", "7-eleven", "セブン", "lawson", "ローソン", "familymart", "ファミリーマート", "uniqlo", "ユニクロ", "muji", "無印",
  "google", "apple", "microsoft", "meta", "facebook", "tesla", "disney", "迪士尼",
];

/** 轉成比對用字串：全形→半形、小寫、去空白與常見符號 */
export function brandKey(s: string): string {
  return s
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .toLowerCase()
    .replace(/[\s\-_.・·、，,]/g, "");
}

const KEYS = BRAND_WORDS.map(brandKey).filter((k) => k.length > 0);

/** 名稱含真實品牌詞就回傳該詞，否則 null（短英文詞如 jr／line 只在「獨立成詞」時算，避免誤殺） */
export function findBrandWord(name: string): string | null {
  const key = brandKey(name);
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i]!;
    if (!key.includes(k)) continue;
    if (/^[a-z]{1,4}$/.test(k)) {
      const re = new RegExp(`(^|[^a-z])${k}([^a-z]|$)`);
      if (!re.test(key)) continue;
    }
    return BRAND_WORDS[i]!;
  }
  return null;
}
