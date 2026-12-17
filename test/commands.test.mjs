import assert from "node:assert/strict";
import { test } from "node:test";
import { add, edit, move, rm } from "../mod/commands.mjs";
import { BoardError } from "../mod/core/errors.js";
import { board, card, fakeApp, fakeDeps, fakeDoc, fakeGit, now } from "./fakes.mjs";

/** @import { Board, Card } from "../mod/core/types.js" */

/** @param {Card[]} cards @param {Partial<import("../mod/node/deps.js").Deps>} [overrides] */
const setup = (cards, overrides = {}) => {
  const doc = fakeDoc();
  doc.put("herdr-board", board(cards));
  const fake = fakeDeps({ doc: doc.api, ...overrides });
  const stored = () => /** @type {Board} */ (doc.value("herdr-board"));
  return { doc, stored, ...fake };
};

/** @param {string} code */
const isCode = (code) => (/** @type {unknown} */ error) => error instanceof BoardError && error.code === code;

test("add：沒 --ready 進 inbox，created_by 是 actor，存備份", async () => {
  const { deps, stored, backups } = setup([], { actor: "t42" });
  const { card: added } = await add(deps, { title: "修 lint", repo: "D:\\repo" });
  assert.equal(added.state, "inbox");
  assert.equal(added.created_by, "t42");
  assert.equal(added.created_at, now);
  assert.deepEqual(stored().cards, [added]);
  assert.equal(backups.length, 1);
});

test("add --ready 但沒有 task：回錯、不寫", async () => {
  const { deps, doc } = setup([]);
  await assert.rejects(add(deps, { title: "修 lint", repo: "D:\\repo", ready: true }), isCode("not_ready"));
  assert.equal(doc.sets(), 0);
});

test("add --repo . 轉成 git toplevel", async () => {
  const { deps } = setup([], { cwd: "D:\\repo\\sub" });
  const { card: added } = await add(deps, { title: "x", repo: "." });
  assert.equal(added.repo, "D:\\repo");
});

test("add --repo 相對路徑從 cwd 算，也轉成 toplevel", async () => {
  const git = fakeGit();
  const { deps } = setup([], { cwd: "D:\\work", git: { ...git.api, toplevel: async (path) => `${path}!top` } });
  const { card: added } = await add(deps, { title: "x", repo: "other" });
  assert.equal(added.repo, "D:\\work\\other!top");
});

test("add --repo：Mac 的 posix 路徑也從 cwd 算、轉成 toplevel，不換成反斜線", async () => {
  const { deps } = setup([], { cwd: "/Users/z/repo/sub" });
  assert.equal((await add(deps, { title: "x", repo: "." })).card.repo, "/Users/z/repo");
  const git = fakeGit();
  const other = setup([], { cwd: "/Users/z/work", git: { ...git.api, toplevel: async (path) => `${path}!top` } });
  assert.equal((await add(other.deps, { title: "x", repo: "other" })).card.repo, "/Users/z/work/other!top");
});

test("add --agent 不在 programs.json：回錯並列出可用的 key", async () => {
  const { deps } = setup([]);
  await assert.rejects(
    add(deps, { title: "x", repo: "D:\\repo", agent: "gpt" }),
    (error) => isCode("unknown_agent")(error) && /claude/.test(/** @type {Error} */ (error).message),
  );
});

test("edit：改 task 和 agent；agent 也要檢查", async () => {
  const { deps, stored } = setup([card({})]);
  await edit(deps, "c7f", { task: "新的", agent: "claude" });
  assert.equal(stored().cards[0]?.task, "新的");
  await assert.rejects(edit(deps, "c7f", { agent: "nope" }), isCode("unknown_agent"));
});

test("edit --repo . 也轉成 toplevel", async () => {
  const { deps, stored } = setup([card({})], { cwd: "D:\\other\\sub" });
  await edit(deps, "c7f", { repo: "." });
  assert.equal(stored().cards[0]?.repo, "D:\\other");
});

test("move：搬到 ready 並排在指定卡前面", async () => {
  const { deps, stored } = setup([card({ id: "aaa", order: 0 }), card({ id: "bbb", state: "inbox", order: 0 })]);
  await move(deps, "bbb", "ready", { before: "aaa" });
  assert.deepEqual(
    stored().cards.map((each) => [each.id, each.state, each.order]),
    [
      ["aaa", "ready", 1],
      ["bbb", "ready", 0],
    ],
  );
});

test("rm：沒認領直接刪；已認領要 force", async () => {
  const { deps, stored } = setup([card({ id: "aaa" }), card({ id: "bbb", claim: { by: "t9", at: now, terminal: null } })]);
  await rm(deps, "aaa", {});
  await assert.rejects(rm(deps, "bbb", {}), (error) => isCode("claimed")(error) && /--force/.test(/** @type {Error} */ (error).message));
  await rm(deps, "bbb", { force: true });
  assert.deepEqual(stored().cards, []);
});

test("rm 找不到卡：not_found", async () => {
  const { deps } = setup([]);
  await assert.rejects(rm(deps, "zzz", {}), isCode("not_found"));
});

/** @param {number[]} values */
const sequence = (values) => {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)] ?? 0;
};

test("add：新 id 避開 archive doc 裡的 id", async () => {
  const { deps, doc } = setup([], { random: sequence([0.5, 0.1]) });
  doc.put("herdr-board-archive", board([card({ id: "i00", done_at: 1 })]));
  const { card: added } = await add(deps, { title: "x", repo: "D:\\repo" });
  assert.notEqual(added.id, "i00");
});

test("add：新 id 避開還有 terminal 帶著 card label 的 id", async () => {
  const app = fakeApp({ terminals: [{ address: "t9", state: "live", labels: { card: "i00" } }] });
  const { deps } = setup([], { random: sequence([0.5, 0.1]), app: app.api });
  const { card: added } = await add(deps, { title: "x", repo: "D:\\repo" });
  assert.notEqual(added.id, "i00");
});
