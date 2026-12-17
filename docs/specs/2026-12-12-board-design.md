# herdr-board 規格

2026-12-12，grill-me 產出。範圍和三層架構見 `PLAN.md`。

## 為什麼做
同時跑好幾個 agent 時，卡住的是人：agent 停在 `blocked` 等回覆，user 不知道；做完的東西沒人看；還沒開工的工作散在腦袋、HANDOFF.md 和 issue 裡。herdr 已經知道每個 agent 的狀態，缺的是「哪些工作還沒開工、哪些在等我、哪些已經到 PR」這一層。

## 目標
1. 一眼看出誰在等 user（Needs human），不用切 tab 找。
2. 從一張卡一鍵開工：開 worktree、開 tab、跑 agent、送第一則訊息。
3. agent 自己能建卡、領卡（agent first），不用 user 轉述。
4. 卡片跟 PR 自動對上，合併就進 Done、CI 失敗就退回並通知。

## 預設
| 項目 | 預設 |
|---|---|
| 平台 | Windows 和 Mac 的 herdr-app 0.1.21 以上、hc 0.1.23 以上、GitHub（`gh` 已登入）。Mac 支援 2026-12-17 加入 |
| 資料 | 每台電腦一份 herdr-core doc：`herdr-board`（進行中與待辦）、`herdr-board-archive`（Done 超過 7 天） |
| 資料夾 | Windows：`%LOCALAPPDATA%\herdr-board`；Mac：`~/Library/Application Support/herdr-board`，有 `XDG_STATE_HOME` 就用 `$XDG_STATE_HOME/herdr-board`（`mod/node/data-dir.mjs`） |
| 備份 | 每次寫入後存 `<資料夾>/backup/YYYY-MM-DD.json`，留 30 天 |
| agent | `claude`（卡片可改成 `knownAgents()` 裡的其他 agent） |
| 分支 | `feat/<slug>`，卡片可改成 `fix/<slug>` |
| worktree | `<repo>/.claude/worktrees/<slug>`（Home 慣例，不用 herdr worktree mod 的位置） |
| PR 輪詢 | 每 60 秒，只在 `window()?.visible` 時 |
| 租約逾時 | 卡片的 terminal 消失、又沒有 PR，10 分鐘後退回 Ready |
| 安裝 | 複製到 `~/.config/herdr-app/mods/herdr-board/`；開發時 `tools/dev-sync.mjs` 監看並複製 |

## 不做（v1）
- herdr CLI（TUI）：沒有 mod。
- GitLab、Azure DevOps：平台介面留位置（見「行為／平台」），不實作。
- 從 GitHub issue 匯入、自動把 PLAN.md／HANDOFF.md 轉成卡。
- 建 PR、改 PR、合併：交給 agent 和 `/ship`。
- 刪 worktree 或分支：交給 `/ship` 收尾。
- 標籤、優先度、期限、指派人。
- 跨電腦同步卡片（公司和個人資料刻意分開）。
- 改 `/next-session`（Home 的工作，見「跟其他流程的關係」）。

## 反目標
- 不另存 herdr 已有的資料：進行中卡片的狀態一律從 `agents()`、`spaces()` 算，不寫進 doc。
- 不存 token：認證交給已登入的 `gh`，備用 `git credential fill`。
- 不靠計時器重畫：動畫用原生 `.frames`、`.spin`、`.loop`；計時器只拿來抓資料。
- 不取代 HANDOFF.md：HANDOFF 是 repo 的記憶，跟著 git 跨電腦；卡片只是這台電腦的排程。

## 行為

### 卡片
欄位：`id`（短 id，例如 `c7f`）、`title`、`repo`（本機 repo 路徑）、`task`（第一則訊息，markdown）、`agent`、`branch`（開工時填）、`order`、`created_at`、`created_by`（`user` 或建卡 agent 的 address）、`state`（`inbox` | `ready`）、`claim`（`{by, at}`，開工後才有）。

### 欄
只有 Inbox、Ready 是存下來的狀態，其他每次算，優先順序：
1. PR 已合併 → **Done**
2. 卡片的 tab 裡有 agent `blocked`（等回覆）或 `done`（做完沒人看）→ **Needs human**，兩種標記不同
3. PR 開著 → **Review**；CI 失敗 → 退回 **Running** 並通知
4. 有 tab（`working`、`idle`）→ **Running**，`idle` 顯示「閒置 Xm」
5. 沒有 tab → 存下來的 Inbox／Ready

Inbox = 記下來還沒整理。Ready = title、repo、task 都填好，隨時能開工。

卡片和 terminal 用 label `card=<id>` 連起來；卡片和 PR 用卡片上存的分支名稱連起來。

### 開工
user 在 Ready 卡按「開工」，或 agent 跑 `node board.mjs next --repo <repo>`（領最上面的 Ready 卡）：
1. 認領：`doc.get` 拿版本 → 寫入 `claim` → `doc.set` 帶版本；版本不對就重讀重試，卡片已被領就失敗。
2. `git worktree add <repo>/.claude/worktrees/<slug> -b <branch>`。
3. 找那個 repo 的 space（沒有就 `space.new`），`tab.new {name: 卡片標題, space, folder: worktree, argv: agent, task}`。
4. 新 terminal 加 label `card=<id>`。
5. 第一則訊息 = 卡片 task + 一行「卡片 <id>，分支 <branch>；做完用 /ship 開 PR。」

mod 的 `exec` 不能送 stdin，所以寫 doc 一律走 node CLI（`board.mjs`，內部用 `hc connect` 呼叫 `doc.get`／`doc.set`）。mod 和 agent 用同一支 CLI。

### 租約
不用時間租約，用「有沒有活著、帶 `card=<id>` 的 terminal」判斷。terminal 消失又沒有 PR，10 分鐘後退回 Ready，保留 branch 和 worktree。

### 建卡
- mod：快速新增（title + repo，進 Inbox），編輯後移到 Ready。
- agent：`node board.mjs add --repo <repo> --title ... --task ...`，`created_by` 填自己的 address（`HC_TERMINAL_ID`）。

### PR 與通知
平台介面只有一個函式：`findPullRequest({repo, branch}) → {state, checks, review, url} | null`。GitHub 實作用 `gh pr list --head <branch> --state all --json ...`。之後 GitLab、Azure DevOps 各寫一個實作，不動看板邏輯。

卡片進 Needs human、或 CI 失敗時 `notify`，點了切到那個 tab。

### Done 之後
PR 合併 → Done，那個 tab 自動 `tab.settle`（收起來，不關）。Done 超過 7 天移到 archive doc。

### 畫面（暫定，要再出一輪小樣）
目前選 `design/board.html` 的 B＋A：
- **B 側欄**：自己的 layout（`layout.clone main`），把內建 `agents` 區塊換成看板。只放 Needs human、Running、Review、Ready；Needs human 永遠在最上面，blocked 的卡顯示 agent 最後一句問題。
- **A 整頁**：同一個 mod 換 props，從命令面板開成一個 tab，六欄，整理 Inbox 用。

user 對這輪小樣不滿意（2026-12-12），實作畫面前要再出一輪方向差更多的小樣讓 user 選。資料層、CLI、平台整合不受影響，可以先做。

### 跟其他流程的關係
- `/ship` 不變，看板只讀 PR。
- `/next-session` v1 不動。之後的方向（Home 的工作）：在 herdr-app 裡，next-session 改成「建一張 Ready 卡，task 是『讀 HANDOFF 下一個 session』，立刻開工」，順便解決 next-session 認不出 herdr-app。

## 怎麼驗

### 自動
- `node:test`：欄的計算（每條優先順序和邊界）、認領（版本衝突重試、重複認領失敗）、租約逾時、卡片 ↔ terminal ↔ PR 對應、`gh` 輸出轉統一格式。測試要做改壞檢查。
- `tsc --checkJs` 對照 `~/.config/herdr-app/herdr.d.ts`、`gpui-kit.d.ts`（herdr 更新就重跑）。
- 每次改 mod 跑 `herdr-app check`，畫面改動用 `herdr-app shot` 截圖。
- 認領的整合測試：對真的 `hc connect` 用測試用 doc 名稱，兩個行程同時認領同一張卡，只有一個成功。

### 有沒有用（門檻做之前定好）
基準：2026-12-12～12-19，沒有看板，`tools/record-events.mjs` 記錄。試用：看板上線後兩週。`tools/metrics.mjs` 計算：
| 指標 | 定義 | 門檻 |
|---|---|---|
| blocked 等待時間 | agent 進 `blocked` 到下次離開 `blocked`，每天中位數 | 比基準少一半 |
| 同時顧的 agent 數 | 同一時間 `working` 或 `blocked` 的 agent 數，每小時平均，取每天最高 | 比基準多 |
| 開工到合併 | 認領時間 → PR `mergedAt` | 不比基準長 |
| 重複認領、狀態不一致 | CLI 把每次認領和版本衝突寫進 events | 0 次 |
| 兩台都能用 | 個人和公司電腦各跑一週（Windows 或 Mac） | 都能用 |
| 持續用 | 連續兩週每天用 | 做不到就停 |

### 還沒驗證、等 user
- 公司 Windows 的小測試（HANDOFF「等 user」那六項）。
- junction 安裝已實測：會載入，但改檔不會 hot reload（一般資料夾會），所以改用複製＋`dev-sync`（2026-12-12）。
