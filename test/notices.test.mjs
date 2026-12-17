import assert from "node:assert/strict";
import { test } from "node:test";
import { notices, settles } from "../mod/core/notices.js";
import { card } from "./fakes.mjs";

/** @import { CardView, Column, Flag } from "../mod/core/types.js" */

/** @param {string} id @param {Column} column @param {Flag | null} flag @param {string[]} [tabs] @returns {CardView} */
const view = (id, column, flag, tabs = []) => ({
  ...card({ id }),
  column,
  flag,
  pr: null,
  terminals: tabs.map((tab) => ({ terminal: `t-${tab}`, tab, status: null, since: null, alive: true, finished_at: null, last_line: null })),
});

test("notices：進 Needs human 或 CI 失敗通知一次，還在那狀態不再通知", () => {
  const first = notices([view("aaa", "needs_human", "blocked"), view("bbb", "running", "ci_failed"), view("ccc", "running", null)], []);
  assert.deepEqual(first.due.map((n) => n.key), ["aaa:blocked", "bbb:ci_failed"]);
  const again = notices([view("aaa", "needs_human", "blocked"), view("bbb", "running", "ci_failed")], first.sent);
  assert.deepEqual(again.due, []);
});

test("notices：離開那個狀態後再進來，會再通知；換成別的旗標也通知", () => {
  const left = notices([view("aaa", "running", null)], ["aaa:blocked"]);
  assert.deepEqual(left.sent, []);
  assert.deepEqual(notices([view("aaa", "needs_human", "blocked")], left.sent).due.map((n) => n.key), ["aaa:blocked"]);
  assert.deepEqual(notices([view("aaa", "needs_human", "done")], ["aaa:blocked"]).due.map((n) => n.key), ["aaa:done"]);
});

test("settles：合併的卡把它的 tab 收起來一次；user 叫回來不會再收", () => {
  const first = settles([view("aaa", "done", null, ["tb1", "tb2"]), view("bbb", "review", null, ["tb3"])], []);
  assert.deepEqual(first.due, ["tb1", "tb2"]);
  assert.deepEqual(settles([view("aaa", "done", null, ["tb1", "tb2"])], first.sent).due, []);
});

test("settles：卡片不在 Done 了就忘掉，清單不會一直長", () => {
  assert.deepEqual(settles([view("aaa", "review", null, ["tb1"])], ["aaa:tb1"]).sent, []);
  assert.deepEqual(settles([view("aaa", "done", null)], []).due, []);
});
