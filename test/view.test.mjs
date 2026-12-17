import assert from "node:assert/strict";
import { test } from "node:test";
import { cardTerminals } from "../mod/core/terminals.js";
import { age, liveCards, pageColumns, parseShown, prNumber, sideGroups, statusLine } from "../mod/core/view.js";
import { card, now } from "./fakes.mjs";

/** @import { CardView, PullRequest } from "../mod/core/types.js" */

/** @param {Partial<CardView>} fields @returns {CardView} */
const view = (fields) => ({ ...card({}), column: "ready", flag: null, terminals: [], pr: null, ...fields });

/** @param {Partial<PullRequest>} fields @returns {PullRequest} */
const pr = (fields) => ({ state: "open", checks: "pass", review: "none", url: "https://github.com/o/r/pull/31", merged_at: null, ...fields });

/** @param {string} address @param {string} cardId @param {string} status */
const raw = (address, cardId, status) => ({ address, labels: { card: cardId, "herdr.tab": `tb-${address}` }, state: "live", status, status_ms: now - 120_000 });

test("cardTerminals：mod 的 terminals() 把 status 給成一個字，也認得", () => {
  assert.equal(cardTerminals("aaa", [raw("t1", "aaa", "blocked")])[0]?.status, "blocked");
});

test("parseShown：show --json 的輸出變成 BoardView；格式不對說清楚", () => {
  const shown = { cards: [view({ id: "aaa" })], warnings: ["w"], backup_dir: "D:\\b" };
  assert.deepEqual(parseShown(JSON.stringify(shown)), shown);
  assert.throws(() => parseShown("{}"), /show --json/);
  assert.throws(() => parseShown("not json"), /show --json/);
});

test("liveCards：照即時的 terminals 重算欄位，PR 沿用 show 的", () => {
  const shown = [
    view({ id: "aaa", column: "running", claim: { by: "user", at: now - 60_000, terminal: "t1" } }),
    view({ id: "bbb", column: "review", pr: pr({}) }),
    view({ id: "ccc", column: "running", pr: "unknown", claim: { by: "user", at: now - 60_000, terminal: "t3" } }),
  ];
  const cards = liveCards(shown, [raw("t1", "aaa", "blocked"), raw("t3", "ccc", "working")], now);
  assert.deepEqual(cards.map((c) => [c.id, c.column, c.flag]), [
    ["aaa", "needs_human", "blocked"],
    ["bbb", "review", null],
    ["ccc", "running", null],
  ]);
  assert.equal(cards[0]?.terminals[0]?.tab, "tb-t1");
  assert.equal(cards[2]?.pr, "unknown");
});

test("sideGroups：Needs human 永遠最上面，只放四欄，空的不放；Inbox、Done 只給數字", () => {
  const cards = [
    view({ id: "rdy", column: "ready", order: 2 }),
    view({ id: "rd1", column: "ready", order: 1 }),
    view({ id: "run", column: "running" }),
    view({ id: "nh1", column: "needs_human", flag: "done" }),
    view({ id: "nh2", column: "needs_human", flag: "blocked" }),
    view({ id: "inb", column: "inbox" }),
    view({ id: "dn1", column: "done" }),
    view({ id: "dn2", column: "done" }),
  ];
  const { groups, counts } = sideGroups(cards);
  assert.deepEqual(groups.map((g) => [g.column, g.cards.map((c) => c.id)]), [
    ["needs_human", ["nh2", "nh1"]],
    ["running", ["run"]],
    ["ready", ["rd1", "rdy"]],
  ]);
  assert.deepEqual(counts, { inbox: 1, done: 2 });
});

test("pageColumns：六欄照固定順序，空欄也在", () => {
  const columns = pageColumns([view({ id: "aaa", column: "review" })]);
  assert.deepEqual(columns.map((c) => c.column), ["inbox", "ready", "running", "needs_human", "review", "done"]);
  assert.deepEqual(columns[4]?.cards.map((c) => c.id), ["aaa"]);
});

test("age：<1m、分、時、天", () => {
  assert.deepEqual([age(59_999), age(60_000), age(3_600_000 * 2), age(86_400_000 * 3)], ["<1m", "1m", "2h", "3d"]);
});

test("prNumber：從網址拿 PR 號碼", () => {
  assert.equal(prNumber("https://github.com/o/r/pull/31"), "31");
  assert.equal(prNumber("https://example.com/x"), null);
});

test("statusLine：卡片底下那行小字", () => {
  const blockedTerminal = { terminal: "t1", tab: null, status: /** @type {const} */ ("blocked"), since: now - 180_000, alive: true, finished_at: null, last_line: null };
  assert.equal(statusLine(view({ column: "needs_human", flag: "blocked", terminals: [blockedTerminal] }), now), "等你 3m");
  assert.equal(statusLine(view({ column: "needs_human", flag: "done", terminals: [{ ...blockedTerminal, status: "done" }] }), now), "做完了 3m");
  assert.equal(statusLine(view({ column: "running", flag: null, claim: { by: "user", at: now - 38 * 60_000, terminal: "t1" } }), now), "領了 38m");
  assert.equal(statusLine(view({ column: "running", flag: "ci_failed", pr: pr({ checks: "fail" }) }), now), "#31 CI 失敗");
  assert.equal(statusLine(view({ column: "running", flag: "idle", claim: { by: "user", at: now - 60_000, terminal: "t1" } }), now), "閒著 1m");
  assert.equal(statusLine(view({ column: "running", flag: "terminal_missing" }), now), "terminal 不見了");
  assert.equal(statusLine(view({ column: "ready", flag: "lease_expired" }), now), "租約過期");
  assert.equal(statusLine(view({ column: "review", pr: pr({ checks: "pending" }) }), now), "#31 CI 跑中");
  assert.equal(statusLine(view({ column: "review", pr: pr({ review: "approved" }) }), now), "#31 已核准");
  assert.equal(statusLine(view({ column: "done", pr: pr({ state: "merged" }) }), now), "#31 已合併");
  assert.equal(statusLine(view({ column: "ready" }), now), "");
});
