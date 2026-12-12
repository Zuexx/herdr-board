import assert from "node:assert/strict";
import { test } from "node:test";
import { claim, mutate } from "../mod/commands.mjs";
import { BoardError } from "../mod/core/errors.js";
import { leaseMs } from "../mod/core/lease.js";
import { CoreError } from "../mod/node/core-client.mjs";
import { board, card, fakeApp, fakeDeps, fakeDoc, fakeGit, now } from "./fakes.mjs";

/** @import { Board } from "../mod/core/types.js" */

/** @param {import("../mod/core/types.js").Card[]} cards */
const setup = (cards, overrides = {}) => {
  const doc = fakeDoc();
  doc.put("herdr-board", board(cards));
  const fake = fakeDeps({ doc: doc.api, ...overrides });
  return { doc, ...fake };
};

/** @param {string} code */
const isCode = (code) => (/** @type {unknown} */ error) => error instanceof BoardError && error.code === code;

test("認領：寫入 claim 和 branch、記事件、存備份", async () => {
  const { doc, deps, events, backups } = setup([card({})]);
  const { card: claimed } = await claim(deps, "c7f");
  assert.deepEqual(claimed.claim, { by: "user", at: now, terminal: null });
  assert.equal(claimed.branch, "feat/lint");
  const stored = /** @type {Board} */ (doc.value("herdr-board"));
  assert.deepEqual(stored.cards[0]?.claim, claimed.claim);
  assert.deepEqual(events, [{ kind: "claim", card: "c7f", by: "user", at: now }]);
  assert.equal(backups.length, 1);
});

test("版本衝突一次後重讀重試成功", async () => {
  const { doc, deps, events } = setup([card({})]);
  doc.conflictTimes(1);
  await claim(deps, "c7f");
  assert.equal(doc.sets(), 2);
  assert.deepEqual(
    events.map((event) => event.kind),
    ["conflict", "claim"],
  );
});

test("重試時看到別人已經領走就失敗", async () => {
  const { doc, deps, events } = setup([card({})]);
  doc.afterFirstGet(() => {
    doc.put("herdr-board", board([{ ...card({}), branch: "feat/lint", claim: { by: "t9", at: now, terminal: null } }]));
  });
  await assert.rejects(claim(deps, "c7f"), (error) => isCode("already_claimed")(error) && /** @type {BoardError} */ (error).details.by === "t9");
  assert.deepEqual(
    events.map((event) => event.kind),
    ["conflict", "claim_rejected"],
  );
});

test("重試上限 5 次", async () => {
  const { doc, deps } = setup([card({})]);
  doc.conflictTimes(5);
  await assert.rejects(claim(deps, "c7f"), isCode("conflict_retries"));
  assert.equal(doc.sets(), 5);
});

test("非 conflict 錯誤不重試", async () => {
  const { doc, deps } = setup([card({})]);
  doc.beforeSet(() => {
    throw new CoreError("too_large", "nope");
  });
  await assert.rejects(claim(deps, "c7f"), (error) => error instanceof CoreError && error.kind === "too_large");
  assert.equal(doc.sets(), 1);
});

test("別人有活著的 terminal 時失敗", async () => {
  const held = card({ branch: "feat/lint", claim: { by: "t9", at: now - 2 * leaseMs, terminal: "t1" } });
  const app = fakeApp({ terminals: [{ address: "t1", state: "live", labels: { card: "c7f" }, status: { state: "working" } }] });
  const { deps } = setup([held], { app: app.api });
  await assert.rejects(claim(deps, "c7f"), isCode("already_claimed"));
});

test("寬限期內別人的 claim 也算有效", async () => {
  const held = card({ branch: "feat/lint", claim: { by: "t9", at: now - 1000, terminal: null } });
  const { deps } = setup([held]);
  await assert.rejects(claim(deps, "c7f"), isCode("already_claimed"));
});

test("claim 過期可以覆蓋，沿用原本的 branch", async () => {
  const stale = card({ branch: "feat/old-name", claim: { by: "t9", at: now - leaseMs, terminal: null } });
  const { deps } = setup([stale]);
  const { card: claimed } = await claim(deps, "c7f");
  assert.equal(claimed.claim?.by, "user");
  assert.equal(claimed.branch, "feat/old-name");
});

test("claim 過期但 PR 還開著或已合併：不能覆蓋", async () => {
  for (const state of /** @type {const} */ (["open", "merged"])) {
    const stale = card({ branch: "feat/lint", claim: { by: "t9", at: now - leaseMs, terminal: null } });
    const { deps } = setup([stale], {
      prs: { "feat/lint": { state, checks: "pass", review: "none", url: "u", merged_at: null } },
    });
    await assert.rejects(claim(deps, "c7f"), isCode("has_pr"), state);
  }
});

test("自己的有效 claim 沿用，不寫入", async () => {
  const mine = card({ branch: "feat/lint", claim: { by: "user", at: now - 1000, terminal: null } });
  const { doc, deps, events } = setup([mine]);
  const result = await claim(deps, "c7f");
  assert.equal(result.reused, true);
  assert.equal(doc.sets(), 0);
  assert.deepEqual(events, []);
});

test("inbox 的卡不能直接認領", async () => {
  const { deps } = setup([card({ state: "inbox" })]);
  await assert.rejects(claim(deps, "c7f"), isCode("not_ready"));
});

test("同名卡片的 branch 不重複", async () => {
  const { deps } = setup([card({ id: "aaa", branch: "feat/lint" }), card({ id: "bbb" })]);
  const { card: claimed } = await claim(deps, "bbb");
  assert.equal(claimed.branch, "feat/lint-bbb");
});

test("mutate：沒改東西就不寫", async () => {
  const { doc, deps, backups } = setup([card({})]);
  const result = await mutate(deps, (current) => ({ board: current, result: 1 }));
  assert.equal(result, 1);
  assert.equal(doc.sets(), 0);
  assert.equal(backups.length, 0);
});

test("新分支名在 git 已經有同名分支：加上卡片 id", async () => {
  const { deps } = setup([card({})], { git: fakeGit({ branches: ["feat/lint"] }).api });
  const { card: claimed } = await claim(deps, "c7f");
  assert.equal(claimed.branch, "feat/lint-c7f");
});

test("新分支名有舊 PR（分支已刪、PR 已合併）：加上卡片 id", async () => {
  const { deps } = setup([card({})], { prs: { "feat/lint": { state: "merged", checks: "pass", review: "approved", url: "u", merged_at: 1 } } });
  const { card: claimed } = await claim(deps, "c7f");
  assert.equal(claimed.branch, "feat/lint-c7f");
});

test("新分支名查不到 PR（gh 不能用）：保守加上卡片 id", async () => {
  const { deps } = setup([card({})], {
    platform: {
      findPullRequest: async () => {
        throw new BoardError("gh_unavailable", "no gh");
      },
    },
  });
  const { card: claimed } = await claim(deps, "c7f");
  assert.equal(claimed.branch, "feat/lint-c7f");
});

test("mutate：doc 已寫入、備份失敗時照樣回成功，記一筆 backup_failed", async () => {
  const doc = fakeDoc();
  const events = /** @type {Record<string, unknown>[]} */ ([]);
  const { deps } = fakeDeps({
    doc: doc.api,
    store: {
      backupDir: "D:\\data\\backup",
      event: async (record) => {
        events.push(record);
      },
      backup: async () => {
        throw new Error("EPERM: rename");
      },
    },
  });
  const result = await mutate(deps, (current) => ({ board: { ...current, cards: [card({})] }, result: "ok" }));
  assert.equal(result, "ok");
  assert.equal(/** @type {Board} */ (doc.value("herdr-board")).cards.length, 1);
  assert.deepEqual(
    events.map((event) => [event.kind, event.message]),
    [["backup_failed", "EPERM: rename"]],
  );
});
