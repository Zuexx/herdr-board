# herdr-board 交接

## 下一個 session（2026-12-12，模型：opus）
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
