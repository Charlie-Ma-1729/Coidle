// 更新紀錄：整頁顯示。
import { RELEASES, changelogOpen } from "../changelog";

function Part({ name, items }: { name: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <>
      <h4>{name}</h4>
      <ul>
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </>
  );
}

export function ChangelogHost() {
  if (!changelogOpen.value) return null;
  return (
    <div class="changelog" role="dialog" aria-label="更新紀錄">
      <div class="changelog-head">
        <h2>📜 更新紀錄</h2>
        <button type="button" onClick={() => (changelogOpen.value = false)} aria-label="關閉">
          ✕
        </button>
      </div>
      <div class="changelog-body">
        {RELEASES.map((r, i) => (
          // 只有最新一版預設展開，其他只露標題
          <details key={r.id} open={i === 0}>
            <summary>
              <small>
                v{r.version}・{r.id}
              </small>
              <b>{r.title}</b>
            </summary>
            <Part name="主要內容" items={r.main} />
            <Part name="小修改" items={r.minor} />
          </details>
        ))}
      </div>
    </div>
  );
}
