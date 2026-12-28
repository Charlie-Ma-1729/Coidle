// 更新紀錄：整頁顯示。
import { RELEASES, changelogOpen } from "../changelog";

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
        {RELEASES.map((r) => (
          <section key={r.id}>
            <small>v{r.version}・{r.id}</small>
            <h3>{r.title}</h3>
            <ul>
              {r.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
