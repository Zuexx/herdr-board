# herdr-board 計畫

agent first 的看板，做成 herdr-app 的 mod。支援 Windows 和 Mac 的 herdr-app ＋ GitHub，拿 ai-projects（Home 和底下的 repo）自己的工作試用。

## 平台與指令
- Windows 和 Mac 的 herdr-app（2026-12-17 加 Mac；Intel Mac 沒有官方版，user 從原始碼自己編）。herdr CLI（TUI）不做：沒有 mod。
- 路徑照形狀處理，不看執行的平台：有磁碟代號或 `\\` 開頭的是 Windows 路徑，其他是 posix（`normalizeRepo`、`mod/node/paths.mjs`）。測試的 Windows 路徑在 Mac 上也算得對。
- 資料夾：`mod/node/data-dir.mjs` 的 `dataDir`。Windows `%LOCALAPPDATA%\herdr-board`；Mac `~/Library/Application Support/herdr-board`（有 `XDG_STATE_HOME` 就用它）。
- 開發時用的版本：herdr-app 0.1.21、hc 0.1.23（2026-12-12）。API 會變，以本機 `~/.config/herdr-app/` 的 `AGENTS.md`、`herdr.d.ts`、`gpui-kit.d.ts` 為準（app 每次啟動會重寫，跟安裝的版本一致）。
- 指令清單：`herdr-app commands`、`hc schema`（OpenRPC）、`herdr-app --skill`、`hc --skill`。驗 mod：`herdr-app check <mod 資料夾>`；截圖：`herdr-app shot <檔案>`。
- node 已安裝（v25）。
- 檢查：`npm run check`（typecheck 兩份 tsconfig、`npm run lint`、`node:test`、型別快照比對）。lint 是 Home 同步過來的 scripts 那套（`lint/niwa/`、`eslint.config.ts`，在 Home 改再 `node lint/sync.ts`）：`.js`／`.mjs` 不准註解和 `any`，只有型別標籤的 JSDoc 可以；`.d.ts` 不查（typescript-eslint 不支援 TypeScript 7）。`test/doc.integration.test.mjs` 用真的 `hc`，沒有就 skip（CI 會 skip）。
- 規格：`docs/specs/2026-12-12-board-design.md`；計畫：`docs/plans/2026-12-12-board.md`（含「實作時改的事」）。

## CLI 與工具
- `node mod/board.mjs show [--json] | add | edit | move | rm | start | next | archive`：用法見計畫「CLI 的對外介面」。實測時設 `HERDR_BOARD_DOC=herdr-board-test-<短碼>`，不要碰真的 `herdr-board` doc。
- `node tools/install.mjs`：把 `mod/` 裝到 `~/.config/herdr-app/mods/herdr-board/`。`node tools/dev-sync.mjs`：先裝一次再監看 `mod/`。
- `node tools/metrics.mjs [--from YYYY-MM-DD] [--to ...] [--tz Asia/Taipei] [--json]`：從 `<資料夾>/events/` 算規格的四個數字。
- 看板事件（`board-YYYY-MM-DD.jsonl`）每行一定有 `kind` 字串和 `at` 數字：`store.event` 的參數型別是 `StoreEvent`（`mod/node/deps.d.ts`），少了 `at` 時 `tsc` 會擋；`metrics.mjs` 讀到缺欄位的行會整份停掉。

## 三層
| 層 | 內容 | 綁在哪裡 |
|---|---|---|
| 畫面 | 看板面板、開工（`tab.new` 帶 argv 和 task）、顯示 agent 狀態（`agents()`） | herdr-app mod |
| 資料與派工 | 卡片（herdr-core doc）、原子認領（`doc.set` 版本號）、事件記錄 | herdr-core（`hc`） |
| 邏輯與平台 | 卡片狀態規則（純 JS，node 可測）；用分支查 PR（`gh`） | 不綁 herdr |

## 工具
- `tools/record-events.mjs`：把 `hc events --json` 逐行加上收到時間，寫到 `<資料夾>/events/YYYY-MM-DD.jsonl`（資料不進 repo）。用來量「用看板之前」的基準。沒有測試：它是暫時的量測工具，規格定了之後若要留著，再補測試。
  - 啟動：`hc run --bg --no-parent --no-notify --outlive-parent --name board-events --label herdr-board=recorder --cwd <本 repo> -- node tools/record-events.mjs`
  - 檢查：`hc get board-events`；停止：`hc kill board-events`。

## grill-me 額外分支
grill-me 時這些都要問到：
- 卡片的欄位和欄（Inbox、Ready、Running、Needs human、Review、Done）怎麼對應到 herdr 的 tab 和 agent 狀態（`working`、`blocked`、`done`、`idle`）。
- 待辦卡存在哪裡：herdr-core doc（每台電腦各自一份，公司和個人資料自然分開）還是 repo 裡的檔案。
- 卡片怎麼來：手動、從 GitHub issue、從各 repo 的 PLAN.md／HANDOFF.md。
- 開工時做什麼：開 worktree、分支名稱規則（`card/<id>-<slug>`？要不要沿用 `feat/<名稱>`）、跑哪個 agent、第一則訊息。
- 跟 `/next-session`、`/ship` 的關係：卡片要不要取代 HANDOFF.md「下一個 session」。
- mod 程式碼怎麼裝到 `~/.config/herdr-app/mods/`：已實測（2026-12-12），junction 會載入但改檔不會 hot reload，改用複製＋`tools/dev-sync.mjs`。
- 怎麼證明有用：以 events 基準比較的指標和門檻（見 HANDOFF 已定案）。
- 畫面：照 Home 的最高原則，先出 `design/<名稱>.html` 小樣 A／B／C 讓 user 選。
