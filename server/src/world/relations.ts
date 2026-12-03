// 集團關係值的伺服器端：由既有的聯名／貿易／搶客紀錄現算（不存新狀態、不給錢）。規則在 shared/src/game/relation.ts。
import { RELATION_JV_MIN, relationLabel, relationValue, type RelationLabel } from "@coidle/shared";
import type { Repo } from "../db/repo";

export interface RelationRow {
  /** 對方的內部 key（m:<id> 或 n:<key>） */
  key: string;
  value: number;
  label: RelationLabel;
}

export class RelationService {
  constructor(
    private readonly repo: Repo,
    private readonly now: () => number,
  ) {}

  /** 一個對象在關係上代表哪些 key（集團本部＝它自己和旗下過半商場） */
  expand: (key: string) => string[] = (k) => [k];

  /** 兩個對象（內部 key）之間的關係值 */
  value(a: string, b: string): number {
    return Math.max(...this.expand(a).flatMap((x) => this.expand(b).map((y) => relationValue(this.repo.relationEvents(x, y), this.now()))));
  }

  /** 合資等資格：關係值是否夠高 */
  meetsJointVenture(a: string, b: string): boolean {
    return this.value(a, b) >= RELATION_JV_MIN;
  }

  /** 和某個對象有過往來的所有對象與關係值，由高到低 */
  partners(key: string): RelationRow[] {
    return [...new Set(this.expand(key).flatMap((k) => this.repo.relationPartners(k)))]
      .filter((k) => !this.expand(key).includes(k))
      .map((k) => {
        const value = this.value(key, k);
        return { key: k, value, label: relationLabel(value) };
      })
      .sort((x, y) => y.value - x.value);
  }
}
