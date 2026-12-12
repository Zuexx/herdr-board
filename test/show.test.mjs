import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBoard } from "../mod/board.mjs";
import { show } from "../mod/commands.mjs";
import { BoardError } from "../mod/core/errors.js";
import { board, card, fakeApp, fakeDeps, fakeDoc, now } from "./fakes.mjs";

/** @import { PullRequest } from "../mod/core/types.js" */

/** @type {PullRequest} */
const openPr = { state: "open", checks: "pass", review: "none", url: "https://example.invalid/pr/1", merged_at: null };

test("show：每張卡帶現算的欄、terminal、PR；沒 branch 的不查 PR", async () => {
  const doc = fakeDoc();
  doc.put(
    "herdr-board",
    board([
      card({ id: "aaa", state: "inbox", task: "" }),
      card({ id: "bbb", branch: "feat/b", claim: { by: "user", at: now - 1000, terminal: "t1" } }),
      card({ id: "ccc", branch: "feat/c", claim: { by: "user", at: now - 1000, terminal: null } }),
    ]),
  );
  const app = fakeApp({ terminals: [{ address: "t1", state: "live", status: { state: "blocked" }, status_ms: now - 5, labels: { card: "bbb", "herdr.tab": "tb1" } }] });
  /** @type {string[]} */
  const asked = [];
  const { deps } = fakeDeps({
    doc: doc.api,
    app: app.api,
    platform: {
      findPullRequest: async ({ branch }) => {
        asked.push(branch);
        return branch === "feat/c" ? openPr : null;
      },
    },
  });
  const view = await show(deps);
  assert.deepEqual(asked.sort(), ["feat/b", "feat/c"]);
  assert.deepEqual(
    view.cards.map((each) => [each.id, each.column, each.flag]),
    [
      ["aaa", "inbox", null],
      ["bbb", "needs_human", "blocked"],
      ["ccc", "review", null],
    ],
  );
  assert.equal(view.cards[1]?.terminals[0]?.tab, "tb1");
  assert.deepEqual(view.cards[2]?.pr, openPr);
  assert.deepEqual(view.warnings, []);
});

test("show：gh 不能用時照常顯示，PR 標 unknown，附一次警告", async () => {
  const doc = fakeDoc();
  doc.put("herdr-board", board([card({ id: "bbb", branch: "feat/b" }), card({ id: "ccc", branch: "feat/c" })]));
  const { deps } = fakeDeps({
    doc: doc.api,
    platform: {
      findPullRequest: async () => {
        throw new BoardError("gh_unavailable", "gh 沒登入。跑 gh auth login。");
      },
    },
  });
  const view = await show(deps);
  assert.deepEqual(
    view.cards.map((each) => [each.pr, each.column]),
    [
      ["unknown", "ready"],
      ["unknown", "ready"],
    ],
  );
  assert.deepEqual(view.warnings, ["gh_unavailable: gh 沒登入。跑 gh auth login。"]);
});

test("show：PR 查詢的非預期錯誤照樣丟出", async () => {
  const doc = fakeDoc();
  doc.put("herdr-board", board([card({ branch: "feat/b" })]));
  const { deps } = fakeDeps({
    doc: doc.api,
    platform: {
      findPullRequest: async () => {
        throw new TypeError("bug");
      },
    },
  });
  await assert.rejects(show(deps), TypeError);
});

test("formatBoard：依欄分組，旗標和 PR 一行看得到", () => {
  const text = formatBoard({
    cards: [
      { ...card({ id: "aaa", title: "甲" }), column: "ready", flag: null, terminals: [], pr: null },
      { ...card({ id: "bbb", title: "乙", branch: "feat/b" }), column: "running", flag: "ci_failed", terminals: [], pr: openPr },
    ],
    backup_dir: "D:\\data\\backup",
    warnings: ["gh_unavailable: x"],
  });
  assert.match(text, /^Ready\n {2}aaa {2}甲/m);
  assert.match(text, /^Running\n {2}bbb {2}乙 {2}\[ci_failed\] {2}feat\/b {2}https:\/\/example\.invalid\/pr\/1$/m);
  assert.match(text, /^! gh_unavailable: x$/m);
  assert.doesNotMatch(text, /Inbox/);
});
