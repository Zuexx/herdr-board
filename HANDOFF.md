# herdr-board 交接

## 下一個 session（2026-12-17，模型：opus）
- 目標：讓 `claim` 事件一定寫入 `at`，避免 `tools/metrics.mjs` 讀到缺 `at` 的行就整份報告停掉。小修，herdr-board 開 `fix/claim-event-at`。
- 現況：
  - herdr-board main `31fd7a2`：#5（接上 Home 的 niwa lint）已合併，CI windows／macos 都綠。`npm run typecheck`、`npm run lint`、`npm test`（196）本機過；`npm run types:check` 在這台 Mac 失敗，是本機 herdr-app 的 `herdr.d.ts` 比 `types/` 新（main 也一樣，CI 沒 herdr-app 會 skip），要不要更新快照見「注意」。
  - Home main `76b3d08`：niwa#34 合併，`lint/sync.ts` 分 tauri／scripts 兩套（`REPO_KITS`、`KITS`），herdr-board 用 scripts。kumiko#55、tauri-template#31、contact-sheet#64 同步 PR 已合。Home `pnpm check` 過（node:test 410、vitest 41、`--check` 四個 repo 都一致）。
  - 計畫 `docs/plans/2026-12-12-board.md` 的 12 個單位全部做完。
  - 沒提交的改動：只有這份 HANDOFF.md，開分支時一起提交。
- 下一步：
  1. 問題：#5 讓 `parseLines` 每行驗必要欄位（`isBoardEvent` 要 `kind` 字串、`at` 數字），缺了就丟「檔名:行號 少了必要欄位」。`mod/commands.mjs:107` 記 `claim` 事件用 `at: outcome.card.claim?.at`，型別上可能是 undefined，`JSON.stringify` 會丟掉這個欄位。
  2. 修法（先寫會失敗的測試）：從結構讓 `at` 一定有，例如 `deps.store.event` 的參數型別要求 `at: number`（`mod/node/deps.d.ts`），`claim` 那行改用認領時的 `now`。`tsc` 應該要擋得住 `claim?.at`。
  3. `npm run check`、CI 綠就合（`gh pr merge <n> --merge --delete-branch --repo Zuexx/herdr-board` 單獨一條），PLAN.md 記一行。
  4. 之後沒有計畫中的單位了：等 user 的公司 Windows 測試結果，或 user 給新方向。
- 已定案（user 2026-12-17，不要再問）：Mac 支援（已合）；Mac 資料夾 `~/Library/Application Support/herdr-board`（有 `XDG_STATE_HOME` 就用它）；`programs.json` 沒有檔案或項目沒有 `run` 時用內建 `claude`，不認識的 agent key 仍然失敗。
- 已定案（這次，技術決定）：herdr-board 用 TypeScript 7，typescript-eslint 裝不起來，所以 lint 只用 ESLint 內建 parser 查 `.js`／`.mjs`，`.d.ts` 不查。只有型別標籤的 JSDoc 允許（Home `lint/niwa/rules/jsdoc-types.ts`），JSDoc 的 `{any}`、`{*}` 算 any。lint 規則要改就在 Home 改，再 `node lint/sync.ts herdr-board`。
- 注意：
  - 驗證 metrics 時，在 Windows 那台對一週的真資料跑 `node tools/metrics.mjs`，確認讀得過（hc 的行由 `tools/record-events.mjs` 寫，一定有 `received_at`、`kind`）。
  - `types:check` 失敗：跑 `node tools/sync-types.mjs` 會更新 `types/`，可能要跟著改型別錯誤；這是另一件事，要做就另開分支。
  - 合併疊在一起的 PR 時，不要對 base 分支用 `--delete-branch`。
  - 還沒實機驗：Review、Done 兩欄；「開工」按鈕本身。
- 等 user：
  - 公司 Windows 小測試（下面 2026-12-12 段落的六項）。
  - 要不要在 Mac 寫 `~/.config/herdr-app/programs.json`（`{"programs":{"claude":{"run":["cswitch","run","--"]}}}`）。

## 2026-12-17 Mac 支援合併後的狀態（保留背景）
- Mac 支援做了什麼，見 `docs/plans/2026-12-12-board.md` 的「Mac 支援改的事」。
- Mac 實機驗過：install、`herdr-app check`、B 側欄、用 CLI 開工、Needs human 欄、A 整頁。herdr-app 在 Mac 把 argv 包成 `zsh -lic`，`claude` shell 函式實際跑成 `/Users/zuexx/go/bin/cswitch run --`。
- mod 裝在這台 Mac 的 `~/.config/herdr-app/mods/herdr-board/`；`~/.config/herdr-app/layouts/herdr-board.json` 留著（指向測試 doc）。
- 量測基準的 events 在 Windows 那台的 `%LOCALAPPDATA%\herdr-board\events\`，這台 Mac 沒有。

## 2026-12-12 開工時的交接（規格前，已過時）
- 目標：做一個 agent first 的看板，形式是 herdr-app 的 mod。先支援 Windows 的 herdr-app ＋ GitHub，拿 ai-projects（Home 和底下的 repo）自己的工作來試。這個 session 要跑 `/grill-me`，產出規格 `herdr-board/docs/specs/2026-12-12-board-design.md`，user 確認後才往下。
- 現況：
  - repo 剛建立（`D:\Labs\ai-projects\herdr-board`，分支 `main`，遠端 `Zuexx/herdr-board` 私有）。只有 `PLAN.md`、`HANDOFF.md`、`tools/record-events.mjs`、`.gitignore`。沒有測試。
  - 事件記錄程式已在跑：herdr terminal `board-events`，寫到 `%LOCALAPPDATA%\herdr-board\events\2026-12-12.jsonl`，2026-12-12 實測有寫入。要累積約一週，當作「用看板之前」的基準。
- 下一步：
  1. 先讀 `herdr-board/PLAN.md`（三層、grill-me 額外分支）、本機 `~/.config/herdr-app/AGENTS.md` 的 Mods 段落（約第 1118 行起）、`~/.config/herdr-app/herdr.d.ts`（`AgentInfo`、`TabInfo`、`Status`）、官方 mod `~/.config/herdr-app/mods/agents/main.js`。
  2. 跑 `/grill-me`，PLAN.md「grill-me 額外分支」每一條都要問到；畫面的決定做 `design/<名稱>.html` 小樣讓 user 選。
  3. 寫規格（為什麼做、目標、預設、不做、反目標、行為、怎麼驗），user 確認後用 `/next-session --repo herdr-board --task plan` 交接。
- 已定案（不要再問）：
  - 範圍：Windows 的 herdr-app ＋ GitHub。Mac 不做（Mac 只能跑 herdr CLI）。GitLab、Azure DevOps 之後再做，但介面要留位置：user 個人用 GitHub，公司有 GitHub、GitLab、Azure DevOps。
  - 三層架構（見 PLAN.md）：畫面是 herdr-app mod；資料和派工靠 herdr-core；看板邏輯和平台整合不綁 herdr，寫成 node 能測的純 JS。
  - 不另外存 herdr 已經有的資料：進行中的卡片就是 herdr 的 tab（`herdr.d.ts` 把 tab 定義成「A named piece of work」，有 `status`、`working_since`、`changed_at`）。看板只多存還沒開工的待辦卡。卡片和 terminal 用 label `card=<id>` 連起來，狀態一律讀 `agents()`。
  - 開工用 app 指令 `tab.new`（帶 agent argv 和第一則訊息），新分頁會出現在 app 裡。不用 `hc run`，它開的 terminal 在 app 裡看不到（Home HANDOFF 記過）。
  - 認領用 herdr-core `doc.set` 的版本號（版本不對就寫不進去），做成原子認領，加租約。
  - Needs human 欄對應 agent 的 `blocked` 狀態。
  - 卡片和 PR 用分支名稱對起來，平台只做一件事：用來源分支查 PR，回傳統一格式 `{state, checks, review, url}`。只讀不寫，建 PR 交給 agent 和 `/ship`。PR 合併 → Done；CI 失敗 → 退回 Running 並通知。
  - 平台認證交給已登入的 CLI（GitHub 用 `gh`），mod 不存 token；備用是 `git credential fill` 拿 token 打 REST API。
  - 公司和個人資料分開：卡片存在各台電腦自己的 herdr-core doc；mod 程式碼放在這個 repo，用 junction 裝到 `~/.config/herdr-app/mods/`。
  - 怎麼證明有用（門檻寫進規格，做之前定好）：agent 卡在 blocked 到 user 回應的中位數時間比基準少一半；user 能穩定同時顧的 agent 數變多；卡片從開工到合併的時間不變長；重複認領和狀態不一致次數為 0；個人和公司兩台 Windows 各跑一週都能用；連續兩週每天用，做不到就停。
  - 驗證工具：`tsc --checkJs` 對照官方 `.d.ts`（herdr 更新就重跑）、`node:test` 測純邏輯、每次改完跑 `herdr-app check`、用 `herdr-app shot` 截圖。
- 注意：
  - herdr-app 沒有 `HERDR_ENV`，靠 `HC_TERMINAL_ID`、`HC_TERMINAL_SOCKET` 認出來。Home 的 `/next-session` 目前認不出 herdr-app（Home `HANDOFF.md` 的待辦）。看板的開工流程跟這件事解法相同（`tab.new`），規格可以一併考慮，但修 next-session 是 Home 的工作。
  - mod 不能用 HTML、CSS、DOM、`setTimeout`，要用 gpui-kit 和 `cx.timer`；動畫要用原生的 `.frames`、`.loop`，不能靠計時器重畫。
  - 還沒驗證：junction 會不會觸發 hot reload；公司電腦的 IT 政策。
  - 等 user：在公司 Windows 上做一次小測試（約 1 小時）：
    1. 裝 herdr-app，防毒或 AppLocker 會不會擋 `%LOCALAPPDATA%` 底下的 `hc.exe` 和 named pipe。
    2. 寫一個只顯示文字的 mod，`herdr-app check` 會不會過。
    3. 從 mod 用 `tab.new` 開 claude 分頁。
    4. junction 裝 mod 會不會 hot reload。
    5. 公司 proxy 下 mod 的 `fetch` 能不能連出去。
    6. `gh`、`glab`、`az` 能不能不用管理員權限安裝並登入；`git credential fill` 對三個主機拿不拿得到 token，拿到的能不能讀 PR/MR API。
