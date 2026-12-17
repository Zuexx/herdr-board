# herdr-board 交接

## 下一個 session（2026-12-17，模型：opus）
- 目標：herdr-board 加 Mac 支援（Mac 上的 herdr-app ＋ GitHub）。user 2026-12-17 決定，規格「不做（v1）」的「Mac」要拿掉。
- 現況：
  - PR #1（規格）、#2（第 2–10 單位）、#3（第 11 單位畫面）2026-12-17 都已合進 main（`cd2a974`）。只剩第 12 單位（Home 的 lint 接上 herdr-board，Home 的 PR）。
  - 這台 Mac（Intel）已 clone 到 `/Users/zuexx/Documents/labs/ai-projects/herdr-board`、`npm ci` 過。herdr-app 0.1.21 是從原始碼自己編的（`~/Applications/Herdr.app`，更新跑 `~/.local/bin/herdr-app-update`），`hc` 0.1.23 在 `~/.local/bin/hc`。這個 session 本身就跑在 herdr-app 裡（有 `HC_TERMINAL_ID`、`HC_TERMINAL_SOCKET`）。
  - Mac 上 `npm run check`：typecheck 過，187 個測試 178 過、9 個失敗，全是測試寫死 Windows 路徑（例如期待 `D:\repo\.claude\worktrees\feat-lint`，實際 `D:\repo/.claude/worktrees/feat-lint`）：`add/edit --repo` 轉 toplevel 三個、start／next 五個、prunable worktree 一個。
- 下一步（開 worktree `herdr-board/.claude/worktrees/mac`、分支 `feat/mac`；每條先寫會失敗的測試）：
  1. 改規格 `docs/specs/2026-12-12-board-design.md`（「不做（v1）」拿掉 Mac；平台寫 Windows＋Mac 的 herdr-app，herdr CLI／TUI 仍不做）、`PLAN.md`「平台與指令」。
  2. 測試不寫死路徑分隔符：用 `path.join` 產生期待值，讓 9 個測試兩個平台都過。
  3. 資料夾：`mod/board.mjs:210` 的 `LOCALAPPDATA ?? ~/AppData/Local` 在 Mac 要換成 Mac 的位置（建議 `~/Library/Application Support/herdr-board`，有 `XDG_STATE_HOME` 就用它；先決定一個、寫進規格）。同一套位置也用在 `tools/metrics.mjs:244`、`tools/record-events.mjs:6`，錯誤訊息 `mod/core/validate.js:39` 寫死 `%LOCALAPPDATA%`。抽成一個函式，以 `platform` 為參數，兩個平台都測。
  4. `hc` 路徑：`tools/record-events.mjs:5` 寫死 `hc.exe`；Mac 用 PATH 上的 `hc`。CLI 的 `hc connect` 怎麼找 `hc` 也要查。
  5. 開工的 argv：`mod/node/programs.mjs` 讀 `~/.config/herdr-app/programs.json`，確認 Mac 上的內容和 Windows 一樣能直接用（Home 的 next-session 在 Mac 用 `["sh","-c",…]`，Windows 用 pwsh）。
  6. CI：`.github/workflows/ci.yml` 改成 matrix `windows-latest`＋`macos-latest`（repo 是 public，macOS runner 不花錢；常排不到 runner 就 `gh run rerun <id> --failed`）。
  7. 在這台 Mac 實機驗：`node tools/install.mjs` → `herdr-app check ~/.config/herdr-app/mods/herdr-board` → `node tools/layout.mjs` 換版面 → 用測試 doc（`HERDR_BOARD_DOC=herdr-board-test-<短碼>`）建卡、按「開工」真的開一個 claude 分頁、`herdr-app shot` 截圖 B 側欄和 A 整頁。測完 doc 寫 `null`、版面切回 `main`。
  8. `npm run check` 兩個平台綠、CI 綠就合（`gh pr merge <n> --merge --repo Zuexx/herdr-board` 單獨一條指令）。PLAN.md 記一行，`/next-session`。
- 已定案（user 2026-12-17，不要再問）：加 Mac 支援；三個 PR 已照順序合併。
- 注意：
  - 合併疊在一起的 PR 時，**不要對 base 分支用 `--delete-branch`**：GitHub 會把以它為 base 的下一個 PR 直接關掉（#2 就被關過，恢復分支、reopen、改 base 才救回來）。先改下一個 PR 的 base 到 main，再刪分支。
  - zsh 裡 `$var:r` 會被當成修飾字（`$sha:refs/...` 變成截掉副檔名），git refspec 要寫 `"${sha}:refs/heads/..."`。
  - 前一個 session 的實機測試用的是 Windows；Needs human、Review、Done 三欄的實機畫面和「開工」按鈕都還沒驗過（#3 說明的「沒驗到」）。Mac 實測正好可以補。
  - 量測基準的 `board-events` 記錄程式是在 Windows 上跑的，資料在那台的 `%LOCALAPPDATA%\herdr-board\events\`，這台 Mac 沒有。
- 等 user：公司 Windows 小測試（下面 2026-12-12 段落的六項）還沒做。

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
