import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { columnOf } from "../mod/core/columns.js";
import { claimStatus, leaseMs } from "../mod/core/lease.js";
import { cardTerminals } from "../mod/core/terminals.js";

/** @import { Card, CardTerminal, PullRequest } from "../mod/core/types.js" */

const fixture = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "terminal-list.json"), "utf8")).terminals;
const now = 10_000_000;

/** @param {Partial<Card>} fields @returns {Card} */
const card = (fields) => ({
  id: "c7f",
  title: "t",
  repo: "D:\\r",
  task: "x",
  agent: "claude",
  branch: "feat/t",
  kind: "feat",
  order: 0,
  created_at: 0,
  created_by: "user",
  state: "ready",
  claim: { by: "user", at: now - 60_000, terminal: "t1" },
  done_at: null,
  ...fields,
});

/** @param {Partial<CardTerminal>} fields @returns {CardTerminal} */
const terminal = (fields) => ({
  terminal: "t1",
  tab: "tb1",
  status: "working",
  since: now - 1000,
  alive: true,
  finished_at: null,
  last_line: null,
  ...fields,
});

/** @param {Partial<PullRequest>} fields @returns {PullRequest} */
const pr = (fields) => ({ state: "open", checks: "pass", review: "none", url: "https://x/pr/1", merged_at: null, ...fields });

test("1. PR merged → done（即使 terminal 還 blocked）", () => {
  assert.deepEqual(columnOf(card({}), { terminals: [terminal({ status: "blocked" })], pr: pr({ state: "merged", merged_at: 1 }), now }), {
    column: "done",
    flag: null,
  });
});

test("2. 活著的 terminal blocked／done → needs_human，blocked 優先", () => {
  assert.deepEqual(columnOf(card({}), { terminals: [terminal({ status: "done" })], pr: null, now }), { column: "needs_human", flag: "done" });
  assert.deepEqual(columnOf(card({}), { terminals: [terminal({ status: "blocked" })], pr: pr({}), now }), { column: "needs_human", flag: "blocked" });
  const both = [terminal({ terminal: "t1", status: "done" }), terminal({ terminal: "t2", status: "blocked" })];
  assert.deepEqual(columnOf(card({}), { terminals: both, pr: null, now }), { column: "needs_human", flag: "blocked" });
});

test("2. 死掉的 terminal 不算 needs_human", () => {
  const dead = terminal({ status: "blocked", alive: false, finished_at: now - 1000 });
  assert.deepEqual(columnOf(card({}), { terminals: [dead], pr: null, now }), { column: "running", flag: "terminal_missing" });
});

test("3. PR open → review；CI 失敗 → running ci_failed", () => {
  assert.deepEqual(columnOf(card({}), { terminals: [terminal({})], pr: pr({}), now }), { column: "review", flag: null });
  assert.deepEqual(columnOf(card({}), { terminals: [], pr: pr({ checks: "fail" }), now }), { column: "running", flag: "ci_failed" });
  assert.deepEqual(columnOf(card({ claim: null }), { terminals: [], pr: pr({}), now }), { column: "review", flag: null });
});

test("4. 活著的 terminal working／idle／null → running", () => {
  assert.deepEqual(columnOf(card({}), { terminals: [terminal({})], pr: null, now }), { column: "running", flag: null });
  assert.deepEqual(columnOf(card({}), { terminals: [terminal({ status: "idle" })], pr: null, now }), { column: "running", flag: "idle" });
  assert.deepEqual(columnOf(card({}), { terminals: [terminal({ status: null })], pr: null, now }), { column: "running", flag: null });
});

test("5. terminal 消失：寬限期內 running，剛好 10 分鐘退回 ready", () => {
  const gone = (/** @type {number} */ ago) => [terminal({ alive: false, finished_at: now - ago })];
  const claimed = card({ claim: { by: "u", at: now - 2 * leaseMs, terminal: "t1" } });
  assert.deepEqual(columnOf(claimed, { terminals: gone(leaseMs - 1), pr: null, now }), { column: "running", flag: "terminal_missing" });
  assert.deepEqual(columnOf(claimed, { terminals: gone(leaseMs), pr: null, now }), { column: "ready", flag: "lease_expired" });
});

test("5. 退回時不管存下來的 state 是什麼都是 ready", () => {
  const stale = card({ state: "inbox", claim: { by: "u", at: now - leaseMs, terminal: null } });
  assert.deepEqual(columnOf(stale, { terminals: [], pr: null, now }), { column: "ready", flag: "lease_expired" });
});

test("5. 查不到 terminal（被 hc rm）時從 claim.at 起算", () => {
  const recent = card({ claim: { by: "u", at: now - 1000, terminal: "t9" } });
  assert.deepEqual(columnOf(recent, { terminals: [], pr: null, now }), { column: "running", flag: "terminal_missing" });
  const old = card({ claim: { by: "u", at: now - leaseMs - 1, terminal: "t9" } });
  assert.deepEqual(columnOf(old, { terminals: [], pr: null, now }), { column: "ready", flag: "lease_expired" });
});

test("5. 多個死掉的 terminal 用最晚的 finished_at", () => {
  const terminals = [
    terminal({ terminal: "t1", alive: false, finished_at: now - leaseMs - 5 }),
    terminal({ terminal: "t2", alive: false, finished_at: now - 5 }),
  ];
  const claimed = card({ claim: { by: "u", at: now - 2 * leaseMs, terminal: "t1" } });
  assert.deepEqual(columnOf(claimed, { terminals, pr: null, now }), { column: "running", flag: "terminal_missing" });
});

test("closed 沒合併的 PR 當成沒有 PR", () => {
  assert.deepEqual(columnOf(card({}), { terminals: [terminal({})], pr: pr({ state: "closed" }), now }), { column: "running", flag: null });
  assert.deepEqual(columnOf(card({ claim: null }), { terminals: [], pr: pr({ state: "closed" }), now }), { column: "ready", flag: null });
});

test("6. 沒 claim → 存下來的 state", () => {
  assert.deepEqual(columnOf(card({ claim: null, state: "inbox" }), { terminals: [], pr: null, now }), { column: "inbox", flag: null });
  assert.deepEqual(columnOf(card({ claim: null }), { terminals: [], pr: null, now }), { column: "ready", flag: null });
});

test("claimStatus", () => {
  assert.equal(claimStatus(card({ claim: null }), [], now), "free");
  assert.equal(claimStatus(card({}), [terminal({})], now), "held");
  assert.equal(claimStatus(card({}), [], now), "grace");
  assert.equal(claimStatus(card({ claim: { by: "u", at: now - leaseMs, terminal: null } }), [], now), "expired");
});

test("cardTerminals 從 terminal.list 的實際輸出用 label card 對", () => {
  const found = cardTerminals("probe", fixture);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0], {
    terminal: "t2t",
    tab: "tb72a111063deab57c469eb1b405d587c8",
    status: null,
    since: null,
    alive: false,
    finished_at: 1797051526568,
    last_line: null,
  });
  assert.deepEqual(cardTerminals("nope", fixture), []);
});

test("cardTerminals 讀 live terminal 的 status", () => {
  const live = fixture.map((/** @type {Record<string, unknown>} */ raw) => ({ ...raw, labels: { ...(/** @type {object} */ (raw.labels)), card: "c7f" } }));
  const statuses = cardTerminals("c7f", live).map((t) => [t.alive, t.status]);
  assert.deepEqual(statuses, [
    [true, "done"],
    [false, null],
    [true, "working"],
  ]);
});

test("cardTerminals 不認得的 status 當成 null，不合法的紀錄報錯", () => {
  const raw = { address: "t5", state: "live", labels: { card: "c7f" }, status: { app: "x", state: "thinking" } };
  assert.equal(cardTerminals("c7f", [raw])[0]?.status, null);
  assert.throws(() => cardTerminals("c7f", [{ labels: { card: "c7f" } }]), /address/);
});
