import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Db = DatabaseSync;

export const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    username_lc TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);
  CREATE TABLE malls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    invite_code TEXT NOT NULL UNIQUE,
    seed INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE memberships (
    mall_id INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    is_owner INTEGER NOT NULL DEFAULT 0,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (mall_id, user_id)
  );
  CREATE INDEX idx_memberships_user ON memberships(user_id);
  CREATE TABLE mall_state (
    mall_id INTEGER PRIMARY KEY REFERENCES malls(id) ON DELETE CASCADE,
    tick INTEGER NOT NULL,
    state_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    ts INTEGER NOT NULL,
    actor TEXT NOT NULL,
    text TEXT NOT NULL
  );
  CREATE INDEX idx_activity_mall ON activity(mall_id, id DESC);
  `,
  // v2：Web Push 訂閱（遇事暫停時跳通知用）
  `
  CREATE TABLE push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_push_user ON push_subscriptions(user_id);
  `,
  // v3：AI 內容池、LLM 用量帳本、雜項設定（預算視窗起點等）
  `
  CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE llm_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    purpose TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    ok INTEGER NOT NULL,
    note TEXT
  );
  CREATE INDEX idx_ledger_ts ON llm_ledger(ts);
  CREATE TABLE content_pool (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    hash TEXT NOT NULL UNIQUE,
    payload TEXT NOT NULL,
    model TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_pool_kind ON content_pool(kind, status);
  `,
  // v4：跨商場世界——公開名錄、賽季、商場之間的信箱
  `
  CREATE TABLE mall_directory (
    mall_id INTEGER PRIMARY KEY REFERENCES malls(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    level INTEGER NOT NULL,
    stars INTEGER NOT NULL,
    score REAL NOT NULL,
    local_rep REAL NOT NULL,
    tourist_heat REAL NOT NULL,
    revenue30 REAL NOT NULL,
    shops INTEGER NOT NULL,
    top_category TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE seasons (
    season INTEGER PRIMARY KEY,
    settled_at INTEGER NOT NULL,
    result_json TEXT NOT NULL
  );
  CREATE TABLE mall_mailbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    to_mall INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    deliver_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
  );
  CREATE INDEX idx_mailbox_to ON mall_mailbox(to_mall, status, deliver_at);
  `,
  // v5：聯名協議（跨商場合作）
  `
  CREATE TABLE alliances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    a_key TEXT NOT NULL,
    b_key TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    started_at INTEGER,
    ends_at INTEGER,
    last_joint_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_alliances_status ON alliances(status);
  `,
  // v6：貿易紀錄（稽核與上限用）、名錄的缺貨店數
  `
  CREATE TABLE trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    from_mall INTEGER NOT NULL,
    to_mall INTEGER NOT NULL,
    kind TEXT NOT NULL,
    amount REAL NOT NULL,
    detail TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_trades_pair ON trades(from_mall, to_mall, ts);
  ALTER TABLE mall_directory ADD COLUMN stockouts INTEGER NOT NULL DEFAULT 0;
  `,
  // v7：商戰搶客紀錄（冷卻、保護期與每日上限用）
  `
  CREATE TABLE attacks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    attacker INTEGER NOT NULL,
    target_key TEXT NOT NULL,
    persona TEXT NOT NULL
  );
  CREATE INDEX idx_attacks_target ON attacks(target_key, ts);
  CREATE INDEX idx_attacks_attacker ON attacks(attacker, ts);
  `,
  // v8：Overseer（世界管理者）、測試商場隔離、稽核紀錄、營運指標、NPC 覆寫與動態
  `
  ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'player';
  ALTER TABLE users ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE malls ADD COLUMN sandbox INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    actor_id INTEGER,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '{}',
    ip TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_audit_ts ON audit_log(ts DESC);
  CREATE INDEX idx_audit_action ON audit_log(action, ts DESC);
  CREATE TABLE metrics_samples (
    ts INTEGER PRIMARY KEY,
    online_users INTEGER NOT NULL,
    online_malls INTEGER NOT NULL,
    ws_conns INTEGER NOT NULL,
    active_24h INTEGER NOT NULL,
    active_7d INTEGER NOT NULL,
    users_total INTEGER NOT NULL,
    malls_total INTEGER NOT NULL,
    requests INTEGER NOT NULL,
    errors INTEGER NOT NULL,
    commands INTEGER NOT NULL,
    npc_actions INTEGER NOT NULL,
    tick_ms REAL NOT NULL,
    loop_lag_ms REAL NOT NULL,
    rss_mb REAL NOT NULL,
    heap_mb REAL NOT NULL,
    uptime_s INTEGER NOT NULL
  );
  CREATE TABLE daily_stats (
    day TEXT PRIMARY KEY,
    dau INTEGER NOT NULL DEFAULT 0,
    new_users INTEGER NOT NULL DEFAULT 0,
    peak_online INTEGER NOT NULL DEFAULT 0,
    peak_ws INTEGER NOT NULL DEFAULT 0,
    requests INTEGER NOT NULL DEFAULT 0,
    errors INTEGER NOT NULL DEFAULT 0,
    commands INTEGER NOT NULL DEFAULT 0,
    npc_actions INTEGER NOT NULL DEFAULT 0,
    max_tick_ms REAL NOT NULL DEFAULT 0,
    samples INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE npc_overrides (
    npc_id TEXT PRIMARY KEY,
    json TEXT NOT NULL,
    expires_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE npc_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    npc_id TEXT NOT NULL,
    action TEXT NOT NULL,
    target_key TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    manual INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_npc_actions ON npc_actions(npc_id, ts DESC);
  ALTER TABLE trades ADD COLUMN from_key TEXT;
  ALTER TABLE trades ADD COLUMN to_key TEXT;
  ALTER TABLE attacks ADD COLUMN attacker_key TEXT;
  `,
  // v9：伺服器基準時間（所有商場共用的時間軸），以及信件的生效 tick（落後的商場模擬到那個 tick 才收到）
  `
  CREATE TABLE server_clock (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    anchor_real_ms INTEGER NOT NULL,
    anchor_tick INTEGER NOT NULL
  );
  ALTER TABLE mall_mailbox ADD COLUMN at_tick INTEGER;
  `,
  // v10：離開商場的成員紀錄，用來判斷「關係企業」（同一位玩家經手的商場不能互相聯名、貿易、搶客）
  `
  CREATE TABLE membership_trail (
    mall_id INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    left_at INTEGER NOT NULL
  );
  CREATE INDEX idx_trail_user ON membership_trail(user_id, left_at);
  CREATE INDEX idx_trail_mall ON membership_trail(mall_id, left_at);
  `,
  // v11：股權（每座商場固定 10000 股）。舊商場回填：創辦人 100%（沒有創辦人就給最早加入、編號最小的成員）
  `
  CREATE TABLE holdings (
    mall_id INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shares INTEGER NOT NULL CHECK (shares > 0),
    PRIMARY KEY (mall_id, user_id)
  );
  CREATE INDEX idx_holdings_user ON holdings(user_id);
  INSERT INTO holdings (mall_id, user_id, shares)
    SELECT mall_id, MIN(user_id), 10000 FROM memberships WHERE is_owner = 1 GROUP BY mall_id;
  INSERT INTO holdings (mall_id, user_id, shares)
    SELECT m.mall_id, MIN(m.user_id), 10000 FROM memberships m
    WHERE NOT EXISTS (SELECT 1 FROM holdings h WHERE h.mall_id = m.mall_id)
      AND m.joined_at = (SELECT MIN(x.joined_at) FROM memberships x WHERE x.mall_id = m.mall_id)
    GROUP BY m.mall_id;
  `,
  // v12：個人錢包（賣股份、被商場回購的錢進這裡）、給其他股東的出價、商場庫藏股（被回購、還沒賣出的股份）
  `
  CREATE TABLE wallets (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    cash INTEGER NOT NULL DEFAULT 0 CHECK (cash >= 0)
  );
  CREATE TABLE share_offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shares INTEGER NOT NULL CHECK (shares > 0),
    price INTEGER NOT NULL CHECK (price >= 0),
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX idx_offers_mall ON share_offers(mall_id);
  ALTER TABLE malls ADD COLUMN treasury_shares INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE malls ADD COLUMN last_dividend_at INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE malls ADD COLUMN total_shares INTEGER NOT NULL DEFAULT 10000;
  CREATE TABLE capital_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK (amount > 0),
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX idx_capital_mall ON capital_requests(mall_id);
  ALTER TABLE users ADD COLUMN founded_count INTEGER NOT NULL DEFAULT 0;
  UPDATE users SET founded_count = (SELECT COUNT(*) FROM memberships m WHERE m.user_id = users.id AND m.is_owner = 1);
  `,
  // v13：股票市場（個人持倉與成交紀錄）與錢包流水（個人財務頁的「明細」）
  `
  CREATE TABLE stock_positions (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    company TEXT NOT NULL,
    shares INTEGER NOT NULL CHECK (shares > 0),
    cost_total INTEGER NOT NULL CHECK (cost_total >= 0),
    PRIMARY KEY (user_id, company)
  );
  CREATE TABLE stock_trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    company TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
    shares INTEGER NOT NULL,
    price INTEGER NOT NULL,
    fee INTEGER NOT NULL,
    tax INTEGER NOT NULL,
    day INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX idx_trades_user_day ON stock_trades(user_id, day);
  CREATE TABLE wallet_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    at INTEGER NOT NULL
  );
  CREATE INDEX idx_ledger_user ON wallet_ledger(user_id, id);
  `,
  // v14：平衡分析用的「每座商場每個遊戲日」快照（永久保存，不隨商場的 30 天日報滾掉；解散的商場資料也留著）
  `
  CREATE TABLE balance_daily (
    mall_id INTEGER NOT NULL,
    day INTEGER NOT NULL,
    recorded_at INTEGER NOT NULL,
    level INTEGER NOT NULL,
    shops INTEGER NOT NULL,
    members INTEGER NOT NULL DEFAULT 0,
    funds REAL,
    revenue REAL NOT NULL,
    profit REAL NOT NULL,
    purchases REAL NOT NULL,
    fixed REAL NOT NULL,
    groups INTEGER NOT NULL,
    units INTEGER NOT NULL,
    walkouts INTEGER NOT NULL,
    lost_capacity INTEGER NOT NULL,
    stockouts INTEGER NOT NULL,
    price_walks INTEGER NOT NULL DEFAULT 0,
    local_rep REAL NOT NULL,
    tourist_heat REAL NOT NULL,
    avg_sat REAL,
    price_ratio REAL,
    detail_json TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (mall_id, day)
  );
  CREATE INDEX idx_balance_day ON balance_daily(day);
  `,
  // v15：成員「最後一次在這座商場」的時間（連上這座商場的 WebSocket 才算；在玩別座商場不算）。0＝還沒有紀錄
  `
  ALTER TABLE memberships ADD COLUMN last_active_at INTEGER NOT NULL DEFAULT 0;
  `,
  // v16：股市 v2——預約單（休市時下的開盤單）、配息紀錄（冪等）、個人資產每日快照（資產走勢）
  `
  CREATE TABLE stock_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    company TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
    shares INTEGER NOT NULL CHECK (shares > 0),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'cancelled', 'rejected')),
    created_at INTEGER NOT NULL,
    settled_at INTEGER,
    price INTEGER,
    note TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_orders_user ON stock_orders(user_id, id);
  CREATE INDEX idx_orders_open ON stock_orders(status, id);
  CREATE TABLE stock_dividends (
    company TEXT NOT NULL,
    ex_day INTEGER NOT NULL,
    per_share INTEGER NOT NULL,
    holders INTEGER NOT NULL,
    gross INTEGER NOT NULL,
    tax INTEGER NOT NULL,
    paid_at INTEGER NOT NULL,
    PRIMARY KEY (company, ex_day)
  );
  ALTER TABLE stock_trades ADD COLUMN gain INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE mall_positions (
    mall_id INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    company TEXT NOT NULL,
    shares INTEGER NOT NULL CHECK (shares > 0),
    cost_total INTEGER NOT NULL CHECK (cost_total >= 0),
    PRIMARY KEY (mall_id, company)
  );
  CREATE TABLE stock_disclosures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company TEXT NOT NULL,
    holder TEXT NOT NULL,
    pct REAL NOT NULL,
    kind TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX idx_disclosures_at ON stock_disclosures(at);
  CREATE TABLE wealth_snapshots (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day INTEGER NOT NULL,
    cash INTEGER NOT NULL,
    stakes INTEGER NOT NULL,
    stocks INTEGER NOT NULL,
    corporate INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL,
    PRIMARY KEY (user_id, day)
  );
  `,
  // 名錄：缺貨中的店是哪些業態（逗號分隔的業態名）
  `ALTER TABLE mall_directory ADD COLUMN stockout_cats TEXT NOT NULL DEFAULT '';`,
  // 股權變現門檻（防免洗帳號）：活躍遊戲日數（每個遊戲日最多 +1）；升版當下已存在的成員一律視為達標（vouched）
  `
  ALTER TABLE memberships ADD COLUMN active_days INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE memberships ADD COLUMN last_active_day INTEGER NOT NULL DEFAULT -1;
  ALTER TABLE memberships ADD COLUMN vouched INTEGER NOT NULL DEFAULT 0;
  UPDATE memberships SET vouched = 1;
  `,
  // 集團內授權：成員在營運／財務兩個職能的權限與核決額度（沒有這一列＝維持現狀、不受限制）；超過額度的指令進待核准
  `
  CREATE TABLE member_perms (
    mall_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    ops TEXT NOT NULL DEFAULT 'decide',
    fin TEXT NOT NULL DEFAULT 'view',
    ops_limit INTEGER NOT NULL DEFAULT 1000000,
    fin_limit INTEGER NOT NULL DEFAULT 500000,
    spent_day INTEGER NOT NULL DEFAULT -1,
    ops_spent INTEGER NOT NULL DEFAULT 0,
    fin_spent INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (mall_id, user_id)
  );
  CREATE TABLE approvals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    domain TEXT NOT NULL,
    label TEXT NOT NULL,
    cmd_json TEXT NOT NULL,
    cost INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    decided_by INTEGER,
    decided_at INTEGER,
    note TEXT
  );
  CREATE INDEX idx_approvals_mall ON approvals (mall_id, status, created_at);
  `,
  // 名錄：所屬集團名稱（小字標註；空字串＝沒有集團）
  `ALTER TABLE mall_directory ADD COLUMN group_name TEXT NOT NULL DEFAULT '';`,
  // 合資事業（兩個玩家集團出資、一個集團經營）：邀請、生效、解散的紀錄；錢與持分在兩邊的商場狀態裡，這裡只管握手與時間
  `
  CREATE TABLE jv_deals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    op_mall INTEGER NOT NULL,
    partner_mall INTEGER NOT NULL,
    kind TEXT NOT NULL,
    share_pct INTEGER NOT NULL,
    capital INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    vkey TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    started_at INTEGER,
    ended_at INTEGER,
    end_by INTEGER,
    end_deadline INTEGER
  );
  CREATE INDEX idx_jv_op ON jv_deals (op_mall, status);
  CREATE INDEX idx_jv_partner ON jv_deals (partner_mall, status);
  `,
  // 事業出售（賣給別的玩家集團）：握手與時間；錢與事業狀態在兩邊商場的狀態裡
  `
  CREATE TABLE venture_sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seller_mall INTEGER NOT NULL,
    buyer_mall INTEGER NOT NULL,
    vkey TEXT NOT NULL,
    kind TEXT NOT NULL,
    price INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    done_at INTEGER
  );
  CREATE INDEX idx_vsale_seller ON venture_sales (seller_mall, status);
  CREATE INDEX idx_vsale_buyer ON venture_sales (buyer_mall, status);
  `,
  // 私鐵路線登記：每條路線全服只有一個經營的事業（主鍵＝路線代號）；事業被撤退／解散後登記變舊，下次有人申請時才清掉
  `
  CREATE TABLE rail_lines (
    line_id TEXT PRIMARY KEY,
    mall_id INTEGER NOT NULL,
    vkey TEXT NOT NULL,
    since INTEGER NOT NULL
  );
  `,
  // 通知設定：每位玩家自己決定哪些事要推播（沒有資料列＝全部關閉）
  `
  CREATE TABLE notify_prefs (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    prefs TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  // 通知設定改成「每位玩家 × 每座商場」各自一份；舊的帳號層級設定複製給他目前所在的每座商場
  `
  CREATE TABLE notify_prefs_mall (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mall_id INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    prefs TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, mall_id)
  );
  INSERT INTO notify_prefs_mall (user_id, mall_id, prefs, updated_at)
    SELECT n.user_id, m.mall_id, n.prefs, n.updated_at FROM notify_prefs n JOIN memberships m ON m.user_id = n.user_id;
  `,
  // 集團之間的往來（D3）：事業間委託、集團間聯合投標。握手與時間在這裡，錢與事業狀態在兩邊商場的狀態裡
  `
  CREATE TABLE group_deals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    from_mall INTEGER NOT NULL,
    to_mall INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    done_at INTEGER,
    data TEXT NOT NULL
  );
  CREATE INDEX idx_gdeal_from ON group_deals (from_mall, status);
  CREATE INDEX idx_gdeal_to ON group_deals (to_mall, status);
  `,
  // 玩家商場 IPO（一級市場）：認購期間的發行與認購單。錢包預扣在這裡的 reserved，結算時一次進商場／退回／手續費離開遊戲
  `
  CREATE TABLE ipo_offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL,
    price REAL NOT NULL,
    offered INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    opened_at INTEGER NOT NULL,
    closes_at INTEGER NOT NULL,
    settled_at INTEGER,
    sold INTEGER NOT NULL DEFAULT 0,
    raised INTEGER NOT NULL DEFAULT 0,
    fees INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER NOT NULL
  );
  CREATE INDEX idx_ipo_mall ON ipo_offers (mall_id, status);
  CREATE TABLE ipo_orders (
    offer_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    shares INTEGER NOT NULL,
    reserved INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (offer_id, user_id)
  );
  `,
  // 玩家商場二級市場：限價簿（買單預扣在 reserved，錢包已扣）與成交紀錄
  `
  CREATE TABLE book_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    side TEXT NOT NULL,
    price REAL NOT NULL,
    shares INTEGER NOT NULL,
    remaining INTEGER NOT NULL,
    reserved INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_book_mall ON book_orders (mall_id, status);
  CREATE INDEX idx_book_user ON book_orders (user_id, status);
  CREATE TABLE book_trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL,
    price REAL NOT NULL,
    shares INTEGER NOT NULL,
    buyer INTEGER NOT NULL,
    seller INTEGER NOT NULL,
    fees INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX idx_book_trades_mall ON book_trades (mall_id, id);
  `,
  // 公開收購（TOB）：收購方個人錢包 → 託管 → 應賣股東。狀態字串同 ma.ts 的 TenderState
  `
  CREATE TABLE tob_offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL,
    bidder INTEGER NOT NULL,
    kind TEXT NOT NULL,
    price REAL NOT NULL,
    ref_price REAL NOT NULL,
    max_shares INTEGER NOT NULL,
    min_shares INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'announced',
    accepted INTEGER NOT NULL DEFAULT 0,
    escrow INTEGER NOT NULL DEFAULT 0,
    fees INTEGER NOT NULL DEFAULT 0,
    paid INTEGER NOT NULL DEFAULT 0,
    bought INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    opens_at INTEGER NOT NULL,
    closes_at INTEGER NOT NULL,
    done_at INTEGER
  );
  CREATE INDEX idx_tob_mall ON tob_offers (mall_id, status);
  CREATE INDEX idx_tob_bidder ON tob_offers (bidder, status);
  CREATE TABLE tob_tenders (
    offer_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    shares INTEGER NOT NULL,
    PRIMARY KEY (offer_id, user_id)
  );
  `,
  // 商場 REIT（售後租回）：持有人的口數。商場端的口數／在途租金在 mall_state 的 reit 欄位
  `
  CREATE TABLE reit_units (
    mall_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    units INTEGER NOT NULL,
    PRIMARY KEY (mall_id, user_id)
  );
  CREATE TABLE reit_offers (
    mall_id INTEGER PRIMARY KEY
  );
  `,
  // REIT 二級市場：持有人掛賣（不鎖口數，成交時再驗）
  `
  CREATE TABLE reit_asks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL,
    seller INTEGER NOT NULL,
    units INTEGER NOT NULL,
    price INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_reit_asks_mall ON reit_asks (mall_id);
  `,
  // 刺探其他商場（搶客費用折扣用）
  `
  CREATE TABLE scouts (
    mall_id INTEGER NOT NULL,
    target_key TEXT NOT NULL,
    until_ms INTEGER NOT NULL,
    PRIMARY KEY (mall_id, target_key)
  );
  `,
  // 商場位置（階段 7.5c）：每座非沙盒商場最多一個 JR 站；容量在交易內檢查
  `
  CREATE TABLE mall_sites (
    mall_id INTEGER PRIMARY KEY,
    station TEXT NOT NULL,
    since INTEGER NOT NULL
  );
  CREATE INDEX idx_mall_sites_station ON mall_sites (station);
  `,
  // 公司資金買賣玩家集團股份（docs/group-ma.md §10）：限價簿的單與成交可以有「公司」這一方（owner_mall／buyer_mall／seller_mall，null＝個人）
  `
  ALTER TABLE book_orders ADD COLUMN owner_mall INTEGER;
  ALTER TABLE book_trades ADD COLUMN buyer_mall INTEGER;
  ALTER TABLE book_trades ADD COLUMN seller_mall INTEGER;
  CREATE INDEX idx_book_trades_buyer_mall ON book_trades (buyer_mall, at);
  `,
  // 階段 6.2／6.3：持股成本（證券所得稅、撤資鎖定）、撤資紀錄、股東會議案與投票、選任的管事者
  `
  CREATE TABLE holding_basis (
    mall_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    shares INTEGER NOT NULL,
    cost INTEGER NOT NULL,
    acquired_at INTEGER NOT NULL,
    last_withdraw_at INTEGER,
    PRIMARY KEY (mall_id, user_id)
  );
  ALTER TABLE book_trades ADD COLUMN tax INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE resolutions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    proposer INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    closes_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    closed_at INTEGER,
    note TEXT
  );
  CREATE INDEX idx_resolutions_mall ON resolutions (mall_id, status);
  CREATE TABLE resolution_votes (
    resolution_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    yes INTEGER NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (resolution_id, user_id)
  );
  CREATE TABLE mall_exec (
    mall_id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    since INTEGER NOT NULL
  );
  `,
  // 開辦費遞增：實際開過幾座商場（founded_count 連加入別人商場投入起始資金也 +1，不能拿來算）；初值＝目前自己創辦、非測試的商場數
  `
  ALTER TABLE users ADD COLUMN malls_founded INTEGER NOT NULL DEFAULT 0;
  UPDATE users SET malls_founded = (SELECT COUNT(*) FROM memberships m JOIN malls x ON x.id = m.mall_id WHERE m.user_id = users.id AND m.is_owner = 1 AND x.sandbox = 0);
  `,
  // 集團控股公司（docs/group-holding.md）：集團、股東、旗下商場持股、成立申請（預扣記在 data_json）、加入申請與出價、授權
  `
  CREATE TABLE hgroups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    founder_id INTEGER NOT NULL,
    total_shares INTEGER NOT NULL,
    cash INTEGER NOT NULL DEFAULT 0 CHECK (cash >= 0),
    founded_at INTEGER NOT NULL,
    last_dividend_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE hgroup_holdings (
    group_id INTEGER NOT NULL REFERENCES hgroups(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shares INTEGER NOT NULL CHECK (shares >= 0),
    acquired_at INTEGER,
    last_withdraw_at INTEGER,
    PRIMARY KEY (group_id, user_id)
  );
  CREATE TABLE hgroup_malls (
    group_id INTEGER NOT NULL REFERENCES hgroups(id) ON DELETE CASCADE,
    mall_id INTEGER NOT NULL REFERENCES malls(id) ON DELETE CASCADE,
    shares INTEGER NOT NULL CHECK (shares >= 0),
    PRIMARY KEY (group_id, mall_id)
  );
  CREATE TABLE hgroup_apps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    founder_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    data_json TEXT NOT NULL
  );
  CREATE TABLE hgroup_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES hgroups(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    data_json TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE hgroup_perms (
    group_id INTEGER NOT NULL REFERENCES hgroups(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ops TEXT NOT NULL,
    fin TEXT NOT NULL,
    ops_limit INTEGER NOT NULL,
    fin_limit INTEGER NOT NULL,
    spent_day INTEGER NOT NULL DEFAULT 0,
    ops_spent INTEGER NOT NULL DEFAULT 0,
    fin_spent INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (group_id, user_id)
  );
  `,
  // 集團本部：每個集團一份放事業與集團庫的資料（也標 sandbox，不進名錄與世界）
  `
  ALTER TABLE malls ADD COLUMN hq_group INTEGER;
  `,
  // 集團實際開過幾座商場（開辦費遞增用；併入的既有商場不算）
  `ALTER TABLE hgroups ADD COLUMN malls_founded INTEGER NOT NULL DEFAULT 0;`,
  // 個人投資損益通算（遊戲曆年）
  `
  CREATE TABLE inv_tax_years (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    net INTEGER NOT NULL,
    withheld INTEGER NOT NULL,
    PRIMARY KEY (user_id, year)
  );
  `,
  // 股市價格衝擊：每檔每個交易日的玩家淨買進金額（含公司資金）
  `
  CREATE TABLE market_flow (
    company TEXT NOT NULL,
    day INTEGER NOT NULL,
    net INTEGER NOT NULL,
    PRIMARY KEY (company, day)
  );
  `,
  // 公開收購的防衛與加碼：延長次數、毒藥丸發動時間（0＝沒有）
  `
  ALTER TABLE tob_offers ADD COLUMN extensions INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tob_offers ADD COLUMN pill_at INTEGER NOT NULL DEFAULT 0;
  `,
  // 外食自有品牌進駐商場：申請與雙方議價
  `
  CREATE TABLE brand_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_mall INTEGER NOT NULL,
    vkey TEXT NOT NULL,
    brand TEXT NOT NULL,
    mall_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    done_at INTEGER,
    data TEXT NOT NULL
  );
  CREATE INDEX idx_brand_entry_owner ON brand_entries (owner_mall, status);
  CREATE INDEX idx_brand_entry_mall ON brand_entries (mall_id, status);
  `,
  // 藝人作品首發：申請、首發、上架
  `
  CREATE TABLE media_deals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_mall INTEGER NOT NULL,
    vkey TEXT NOT NULL,
    work_id INTEGER NOT NULL,
    mall_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  CREATE INDEX idx_media_deal_owner ON media_deals (owner_mall, status);
  CREATE INDEX idx_media_deal_mall ON media_deals (mall_id, status);
  `,
  // 藝人作品上架：哪座商場上架了哪件作品（下架保留紀錄，同一件只能上架一次）
  `
  CREATE TABLE media_listings (
    deal_id INTEGER NOT NULL,
    mall_id INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (deal_id, mall_id)
  );
  CREATE INDEX idx_media_listing_mall ON media_listings (mall_id, active);
  `,
  // 追蹤器：玩家動作（原始 90 天、每日彙總永久）與商場／事業／全服經濟的每日快照（解散後資料也留著，不設外鍵）
  `
  CREATE TABLE track_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    user_id INTEGER,
    username TEXT NOT NULL,
    mall_id INTEGER,
    action TEXT NOT NULL,
    ok INTEGER NOT NULL,
    status INTEGER NOT NULL,
    error TEXT NOT NULL DEFAULT '',
    game_day INTEGER NOT NULL,
    sandbox INTEGER NOT NULL DEFAULT 0,
    detail TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX idx_track_actions_ts ON track_actions (ts);
  CREATE INDEX idx_track_actions_mall ON track_actions (mall_id, id);
  CREATE INDEX idx_track_actions_user ON track_actions (user_id, id);
  CREATE TABLE track_action_daily (
    day TEXT NOT NULL,
    action TEXT NOT NULL,
    count INTEGER NOT NULL,
    failed INTEGER NOT NULL,
    users INTEGER NOT NULL,
    PRIMARY KEY (day, action)
  );
  CREATE TABLE track_mall_daily (
    mall_id INTEGER NOT NULL,
    day INTEGER NOT NULL,
    recorded_at INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (mall_id, day)
  );
  CREATE TABLE track_venture_daily (
    mall_id INTEGER NOT NULL,
    vkey TEXT NOT NULL,
    day INTEGER NOT NULL,
    recorded_at INTEGER NOT NULL,
    group_id INTEGER,
    group_name TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    cash INTEGER NOT NULL,
    profit INTEGER NOT NULL,
    revenue INTEGER NOT NULL,
    cost INTEGER NOT NULL,
    assets INTEGER NOT NULL,
    PRIMARY KEY (mall_id, vkey, day)
  );
  CREATE TABLE track_economy_daily (
    day TEXT PRIMARY KEY,
    recorded_at INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  `,
  // 解散商場的名稱（管理室的歷史數據要認得出是哪一座）。舊的只能從稽核紀錄撈：管理操作的對象寫成「mall#編號(名稱)」
  `
  CREATE TABLE deleted_malls (
    mall_id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    sandbox INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO deleted_malls (mall_id, name, deleted_at)
    SELECT id, name, ts FROM (
      SELECT a.id AS row, CAST(substr(a.target, 6) AS INTEGER) AS id, a.ts,
        CASE WHEN instr(a.target, ') ') > 0
          THEN substr(a.target, instr(a.target, '(') + 1, instr(a.target, ') ') - instr(a.target, '(') - 1)
          ELSE substr(a.target, instr(a.target, '(') + 1, length(a.target) - instr(a.target, '(') - 1) END AS name
      FROM audit_log a WHERE a.target LIKE 'mall#%(%)%'
    )
    WHERE name NOT IN ('', '?') AND id NOT IN (SELECT id FROM malls)
    ORDER BY row DESC;
  `,
  // 破產（docs/bankruptcy.md）：股利與撤資的付款紀錄（否認權追回用）、重開出資（託管）、使用者層的破產紀錄、再起金是否用過
  `
  CREATE TABLE mall_payouts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    amount INTEGER NOT NULL,
    at INTEGER NOT NULL,
    clawed INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_payouts_mall ON mall_payouts(mall_id, at);
  CREATE TABLE reopen_pledges (
    mall_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    relief INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (mall_id, user_id)
  );
  CREATE TABLE user_bankruptcies (
    user_id INTEGER PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 0,
    until_ms INTEGER NOT NULL DEFAULT 0,
    last_ms INTEGER NOT NULL DEFAULT 0
  );
  ALTER TABLE users ADD COLUMN relief_used INTEGER NOT NULL DEFAULT 0;
  `,
  // 平衡數據：每日收支明細（租金收入、維修、設施成本、投資損益），給管理室畫商場財務用
  `ALTER TABLE balance_daily ADD COLUMN extra_json TEXT NOT NULL DEFAULT '{}';`,
  // 商場資金流水（逐筆收支）：模擬引擎記下每次資金進出的原因，存檔時搬進來；測試商場不記
  `
  CREATE TABLE mall_flows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL,
    tick INTEGER NOT NULL,
    label TEXT NOT NULL,
    amount REAL NOT NULL,
    n INTEGER NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '',
    by_name TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_mall_flows ON mall_flows(mall_id, id);
  `,
  `
  -- 長期未上線股東的股利託管（docs/group-inactive-holders.md）：領取時才扣稅；逾期整筆回原公司
  CREATE TABLE dividend_escrow (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    gross INTEGER NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'dividend',
    created_at INTEGER NOT NULL
  );
  -- 休眠股優先承接的成交紀錄（上限看「賣方最後一次上線之後」累計）
  CREATE TABLE dormant_takeovers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL,
    seller_id INTEGER NOT NULL,
    buyer_id INTEGER NOT NULL,
    shares INTEGER NOT NULL,
    price INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX idx_takeover_seller ON dormant_takeovers(scope, seller_id);
  CREATE INDEX idx_escrow_user ON dividend_escrow(user_id);
  CREATE INDEX idx_escrow_scope ON dividend_escrow(scope);
  `,
  `
  -- 虛擬玩家（docs/virtual-players.md）：帳號是 users（role='virtual'），這裡只存機器人要記的事；不被任何玩家 API 讀取
  CREATE TABLE virtual_players (
    user_id INTEGER PRIMARY KEY,
    persona_json TEXT NOT NULL,
    plan_json TEXT NOT NULL DEFAULT '{}',
    next_at INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'active',
    born_at INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'auto',
    legacy_npc TEXT
  );
  CREATE TABLE virtual_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    mall_id INTEGER NOT NULL DEFAULT 0,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_virtual_actions ON virtual_actions(user_id, ts DESC);
  `,
  `
  -- 掌權者離線時，現有股東免核准的直接注資紀錄（每人每日上限看這裡；docs/group-inactive-holders.md）
  CREATE TABLE direct_capital (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX idx_direct_capital ON direct_capital(scope, user_id, at);
  `,
  `
  -- 暗潮湧動的出手紀錄（前科；也用來排警方偵辦）。solve_at＝0 表示不會查到。
  CREATE TABLE incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    kind TEXT NOT NULL,
    attacker INTEGER NOT NULL,
    user_id INTEGER NOT NULL DEFAULT 0,
    target_key TEXT NOT NULL,
    cost INTEGER NOT NULL,
    caught INTEGER NOT NULL DEFAULT 0,
    solve_at INTEGER NOT NULL DEFAULT 0,
    done INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_incidents_due ON incidents(done, solve_at);
  CREATE INDEX idx_incidents_attacker ON incidents(attacker, ts);
  `,
  `
  -- 暗潮湧動：已經提出過發信者情報開示的紀錄
  ALTER TABLE incidents ADD COLUMN asked INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- 虛擬社群「町聲」（docs/frontend-community-plan.md）
  CREATE TABLE social_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    visible_at INTEGER NOT NULL,
    author_key TEXT NOT NULL,
    author_name TEXT NOT NULL,
    handle TEXT NOT NULL,
    author_kind TEXT NOT NULL,
    kind TEXT NOT NULL,
    about_key TEXT,
    topic TEXT,
    user_id INTEGER,
    text TEXT NOT NULL,
    reply_to INTEGER,
    quote_of INTEGER,
    status TEXT NOT NULL DEFAULT 'ok',
    reviewed INTEGER NOT NULL DEFAULT 0,
    new_account INTEGER NOT NULL DEFAULT 0,
    base_likes INTEGER NOT NULL DEFAULT 0,
    base_reposts INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_social_visible ON social_posts(visible_at);
  CREATE INDEX idx_social_about ON social_posts(about_key, visible_at);
  CREATE INDEX idx_social_author ON social_posts(author_key, ts);
  CREATE INDEX idx_social_reply ON social_posts(reply_to);
  CREATE INDEX idx_social_user ON social_posts(user_id, ts);
  CREATE TABLE social_reactions (post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (post_id, user_id, kind));
  CREATE TABLE social_follows (user_id INTEGER NOT NULL, author_key TEXT NOT NULL, PRIMARY KEY (user_id, author_key));
  CREATE TABLE social_bans (author_key TEXT PRIMARY KEY, ts INTEGER NOT NULL);
  -- 收買內線：潛伏中的名單
  CREATE TABLE infiltrations (attacker INTEGER NOT NULL, target_key TEXT NOT NULL, user_id INTEGER NOT NULL DEFAULT 0, since INTEGER NOT NULL, until_ts INTEGER NOT NULL, checked INTEGER NOT NULL, PRIMARY KEY (attacker, target_key));
  `,
  // 町聲舊貼文跳戲的句子（路人不會知道遊戲有「補貨」按鈕）
  `
  UPDATE social_posts SET text = REPLACE(text, '的補貨是不是忘了按？', '是不是忘了叫貨啊？') WHERE text LIKE '%忘了按%';
  `,
  // 舊版把抱怨預先排到幾小時後（補了貨、打烊了還在喊），整批清掉，之後改成當下屬實才發
  `
  DELETE FROM social_posts WHERE author_kind = 'resident' AND topic IN ('stockout', 'dirty', 'equipment', 'service');
  `,
  // 町聲頭像與橫幅
  `
  CREATE TABLE social_art (id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, ts INTEGER NOT NULL);
  CREATE TABLE social_faces (key TEXT NOT NULL, slot TEXT NOT NULL, art_id INTEGER NOT NULL, cell INTEGER NOT NULL, status TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (key, slot));
  `,
  `ALTER TABLE social_faces ADD COLUMN reason TEXT;`,
  // 町聲個人帳號
  `CREATE TABLE social_people (user_id INTEGER PRIMARY KEY, name TEXT NOT NULL, handle TEXT NOT NULL, renamed_at INTEGER NOT NULL);`,
  `
  -- 町聲公開自介（每個玩家控制的帳號一段），與 AI 對真人玩家的長期記憶（不公開）
  CREATE TABLE social_bios (key TEXT PRIMARY KEY, bio TEXT NOT NULL);
  CREATE TABLE social_memory (user_id INTEGER PRIMARY KEY, facts TEXT NOT NULL);
  `,
  `
  -- 鬧場：出手規模與最後怎麼收場（''＝還沒收場）
  ALTER TABLE incidents ADD COLUMN scale INTEGER NOT NULL DEFAULT 2;
  ALTER TABLE incidents ADD COLUMN result TEXT NOT NULL DEFAULT '';
  -- 改版前的鬧場是一次性的，早就結束了
  UPDATE incidents SET result = 'old' WHERE kind = 'rowdy';
  `,
  // 國家更新：納稅紀錄與特許商品競拍
  `
  CREATE TABLE gov_tax (mall_id INTEGER NOT NULL, quarter INTEGER NOT NULL, amount INTEGER NOT NULL, PRIMARY KEY (mall_id, quarter));
  CREATE TABLE gov_quarters (quarter INTEGER PRIMARY KEY, data TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE gov_bids (
    quarter INTEGER NOT NULL,
    good TEXT NOT NULL,
    bidder TEXT NOT NULL,
    mall_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    tier TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    paid INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (quarter, good, bidder)
  );
  `,
  // 國家更新：季政策與公債
  `
  CREATE TABLE gov_policies (quarter INTEGER PRIMARY KEY, band TEXT NOT NULL, ids TEXT NOT NULL);
  CREATE TABLE gov_bonds (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, quarter INTEGER NOT NULL, amount INTEGER NOT NULL, due_day INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0);
  `,
  // 競馬：馬券
  `
  CREATE TABLE keiba_bets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    race_id TEXT NOT NULL,
    type TEXT NOT NULL,
    combo TEXT NOT NULL,
    stake INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    payout INTEGER NOT NULL DEFAULT 0,
    placed_at INTEGER NOT NULL
  );
  CREATE INDEX keiba_bets_race ON keiba_bets(race_id);
  CREATE INDEX keiba_bets_user ON keiba_bets(user_id);
  `,
  // 競馬的馬匹名冊與出走紀錄
  `
  CREATE TABLE keiba_horses (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    born INTEGER NOT NULL,
    sex TEXT NOT NULL,
    coat INTEGER NOT NULL,
    base TEXT NOT NULL,
    sire TEXT NOT NULL,
    dam TEXT NOT NULL,
    damsire TEXT NOT NULL,
    trainer TEXT NOT NULL,
    style TEXT NOT NULL,
    ability REAL NOT NULL,
    weight INTEGER NOT NULL,
    runs INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    seconds INTEGER NOT NULL DEFAULT 0,
    thirds INTEGER NOT NULL DEFAULT 0,
    last_day INTEGER NOT NULL DEFAULT 0,
    last_weight INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX keiba_horses_pool ON keiba_horses(base, last_day);
  CREATE TABLE keiba_runs (
    race_id TEXT NOT NULL,
    no INTEGER NOT NULL,
    horse_id INTEGER NOT NULL,
    day INTEGER NOT NULL,
    minute INTEGER NOT NULL,
    venue TEXT NOT NULL,
    race_no INTEGER NOT NULL,
    name TEXT NOT NULL,
    grade TEXT NOT NULL,
    distance INTEGER NOT NULL,
    surface TEXT NOT NULL,
    going INTEGER NOT NULL,
    runners INTEGER NOT NULL,
    entry TEXT NOT NULL,
    finish INTEGER,
    time REAL,
    PRIMARY KEY (race_id, no)
  );
  CREATE INDEX keiba_runs_horse ON keiba_runs(horse_id, day);
  CREATE INDEX keiba_runs_pending ON keiba_runs(day) WHERE finish IS NULL;
  `,
  // 地圖擴張：自建軌道與使用費
  `
  CREATE TABLE built_stations (station TEXT PRIMARY KEY, mode TEXT NOT NULL, hq_mall_id INTEGER NOT NULL, ready_tick INTEGER NOT NULL, developed INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE station_fees (mall_id INTEGER PRIMARY KEY, month INTEGER NOT NULL);
  `,
  // 商場出場：掛牌讓渡與出價（NPC 出價在掛牌時決定，到那個 tick 才看得到）
  `
  CREATE TABLE mall_listings (
    mall_id INTEGER PRIMARY KEY REFERENCES malls(id) ON DELETE CASCADE,
    price INTEGER NOT NULL,
    keep_land INTEGER NOT NULL DEFAULT 0,
    created_tick INTEGER NOT NULL,
    expires_tick INTEGER NOT NULL
  );
  CREATE TABLE mall_offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mall_id INTEGER NOT NULL REFERENCES mall_listings(mall_id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    group_id INTEGER,
    price INTEGER NOT NULL,
    visible_tick INTEGER NOT NULL
  );
  `,
  // 藝人跳槽：離開事務所、還沒決定下一家的藝人（open／done）
  `
  CREATE TABLE talent_market (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_mall INTEGER NOT NULL,
    vkey TEXT NOT NULL,
    from_name TEXT NOT NULL,
    why TEXT NOT NULL,
    data TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_talent_market_status ON talent_market (status);
  `,
  // 名冊之外、之後生成的新人藝人
  `
  CREATE TABLE talent_newcomers (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  `,
  // 職業運動聯賽世界（整包 JSON，只有一列）
  `
  CREATE TABLE sports_world (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE sports_newcomers (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  `,
  // 創辦人是事實：記在商場上、不會轉移（memberships.is_owner 只是「代表」：沒有實際控制人與股東會選任者時代管的人）。
  // 回填＝最早加入的成員；舊的「轉讓創辦人」把代表移走、而創辦人從沒離開過的商場，代表還給他。
  `
  ALTER TABLE malls ADD COLUMN founder_id INTEGER;
  UPDATE malls SET founder_id = (SELECT m.user_id FROM memberships m WHERE m.mall_id = malls.id ORDER BY m.joined_at, m.user_id LIMIT 1);
  UPDATE memberships SET is_owner = (user_id = (SELECT founder_id FROM malls WHERE malls.id = memberships.mall_id))
    WHERE mall_id IN (SELECT ma.id FROM malls ma JOIN memberships f ON f.mall_id = ma.id AND f.user_id = ma.founder_id
      WHERE f.is_owner = 0 AND NOT EXISTS (SELECT 1 FROM membership_trail t WHERE t.mall_id = ma.id AND t.user_id = ma.founder_id));
  `,
  // 町聲話題對股價的影響：某個交易日的某一步跳動多少 %
  `
  CREATE TABLE market_buzz (id INTEGER PRIMARY KEY, company TEXT NOT NULL, day INTEGER NOT NULL, step INTEGER NOT NULL, pct REAL NOT NULL, source TEXT NOT NULL);
  CREATE INDEX market_buzz_day ON market_buzz (company, day);
  `,
];

/** 同一句 SQL 只編譯一次（排程每輪會重複跑同樣的查詢）。超過上限就丟最舊的，避免動態組出來的 SQL 一直累積 */
function cacheStatements(db: Db): void {
  const compile = db.prepare.bind(db);
  const cache = new Map<string, ReturnType<typeof compile>>();
  db.prepare = ((sql: string) => {
    let statement = cache.get(sql);
    if (!statement) {
      if (cache.size >= 600) cache.delete(cache.keys().next().value!);
      cache.set(sql, (statement = compile(sql)));
    }
    return statement;
  }) as Db["prepare"];
}

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA journal_mode = WAL");
  } catch {
    // 某些檔案系統（例如網路磁碟）不支援 WAL，退回預設模式
  }
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  cacheStatements(db);
  return db;
}

function migrate(db: Db): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  let v = row.user_version;
  while (v < MIGRATIONS.length) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]!);
      v++;
      db.exec(`PRAGMA user_version = ${v}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
}
