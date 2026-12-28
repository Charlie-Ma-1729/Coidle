import { useEffect, useState } from "preact/hooks";
import type { ComponentType, FunctionComponent } from "preact";

/** 用到才下載的畫面：`load` 要是模組層級的固定函式；載過一次就直接畫，不再閃「載入中」 */
export function lazyView<P extends object>(load: () => Promise<FunctionComponent<P>>) {
  let loaded: ComponentType<P> | null = null;
  return function LazyView(props: P) {
    const [C, setC] = useState<ComponentType<P> | null>(() => loaded);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (C) return;
      let dead = false;
      load().then(
        (c) => {
          loaded = c as ComponentType<P>;
          if (!dead) setC(() => loaded);
        },
        () => !dead && setFailed(true),
      );
      return () => void (dead = true);
    }, [C]);
    if (C) return <C {...(props as any)} />;
    return <p class="empty" style={{ paddingTop: "40vh" }}>{failed ? "載入失敗，請重新整理頁面" : "載入中…"}</p>;
  };
}
