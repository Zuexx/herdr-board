import assert from "node:assert/strict";
import { test } from "node:test";
import { next, start } from "../mod/commands.mjs";
import { BoardError } from "../mod/core/errors.js";
import { board, card, fakeApp, fakeDeps, fakeDoc, fakeGit, now } from "./fakes.mjs";

/** @import { Board, Card } from "../mod/core/types.js" */
/** @import { SpaceRef, Worktree } from "../mod/node/deps.js" */

const worktreePath = "D:\\repo\\.claude\\worktrees\\feat-lint";
const message = "把 lint 修好\n\n卡片 c7f，分支 feat/lint；做完用 /ship 開 PR。";

/**
 * @param {Card[]} cards
 * @param {{ spaces?: SpaceRef[], worktrees?: Worktree[], branches?: string[], terminals?: unknown[], actor?: string }} [options]
 */
const setup = (cards, options = {}) => {
  const doc = fakeDoc();
  doc.put("herdr-board", board(cards));
  const app = fakeApp({ spaces: options.spaces ?? [], terminals: options.terminals ?? [] });
  const git = fakeGit({ worktrees: options.worktrees ?? [], branches: options.branches ?? [] });
  const fake = fakeDeps({ doc: doc.api, app: app.api, git: git.api, ...(options.actor ? { actor: options.actor } : {}) });
  const stored = () => /** @type {Board} */ (doc.value("herdr-board"));
  const labeled = () =>
    app.terminals.filter((raw) => /** @type {{ labels: Record<string, string> }} */ (raw).labels.card === "c7f");
  return { doc, app, git, stored, labeled, ...fake };
};

/** @param {string} step */
const failedAt = (step) => (/** @type {unknown} */ error) =>
  error instanceof BoardError && error.code === "start_failed" && error.details.step === step;

test("全新開工：建 worktree、建 space、開 tab、貼 label、寫回 terminal", async () => {
  const { deps, app, git, stored, events } = setup([card({})]);
  const result = await start(deps, "c7f");
  assert.deepEqual(git.calls, [["addWorktree", "D:\\repo", worktreePath, "feat/lint", "origin/main"]]);
  assert.deepEqual(
    app.calls.filter(([name]) => name !== "terminals" && name !== "spaces"),
    [
      ["newSpace", "D:\\repo"],
      ["newTab", JSON.stringify({ name: "修 lint", space: "sp1", folder: worktreePath, argv: ["cswitch", "run", "--"], task: message, focus: true })],
      ["label", "t2", JSON.stringify({ card: "c7f" })],
    ],
  );
  assert.deepEqual(stored().cards[0]?.claim, { by: "user", at: now, terminal: "t2" });
  assert.deepEqual(result, { card: stored().cards[0], worktree: worktreePath, tab: "tb2", terminal: "t2", reused: false });
  assert.deepEqual(
    events.map((event) => event.kind),
    ["claim", "start"],
  );
});

test("已有同一個 repo 的 space（大小寫、結尾斜線不同）就沿用", async () => {
  const { deps, app } = setup([card({})], { spaces: [{ id: "spX", folder: "d:\\repo\\" }] });
  await start(deps, "c7f");
  assert.equal(app.calls.filter(([name]) => name === "newSpace").length, 0);
  assert.equal(JSON.parse(app.calls.find(([name]) => name === "newTab")?.[1] ?? "{}").space, "spX");
});

test("branch 已存在：worktree add 不帶 base", async () => {
  const { deps, git } = setup([card({ branch: "feat/lint" })], { branches: ["feat/lint"] });
  await start(deps, "c7f");
  assert.deepEqual(git.calls, [["addWorktree", "D:\\repo", worktreePath, "feat/lint", "null"]]);
});

test("worktree 已在：沿用，不再 add", async () => {
  const { deps, git } = setup([card({ branch: "feat/lint" })], { worktrees: [{ path: worktreePath.replace("D:", "d:"), branch: "feat/lint" }], branches: ["feat/lint"] });
  const result = await start(deps, "c7f");
  assert.deepEqual(git.calls, []);
  assert.equal(result.worktree, worktreePath.replace("D:", "d:"));
});

test("branch 已在別的 worktree 簽出：用那個 worktree", async () => {
  const { deps, git } = setup([card({ branch: "feat/lint" })], { worktrees: [{ path: "D:\\elsewhere", branch: "feat/lint" }], branches: ["feat/lint"] });
  const result = await start(deps, "c7f");
  assert.deepEqual(git.calls, []);
  assert.equal(result.worktree, "D:\\elsewhere");
});

test("worktree 路徑被別的 branch 占了：在 worktree 這步失敗", async () => {
  const { deps } = setup([card({})], { worktrees: [{ path: worktreePath, branch: "feat/other" }] });
  await assert.rejects(start(deps, "c7f"), failedAt("worktree"));
});

test("卡片已有活著、帶 label 的 terminal：不再開 tab，只回報它", async () => {
  const mine = card({ branch: "feat/lint", claim: { by: "user", at: now - 1000, terminal: "t9" } });
  const terminals = [{ address: "t9", state: "live", status: { state: "working" }, labels: { card: "c7f", "herdr.tab": "tb9" } }];
  const { deps, app, doc } = setup([mine], { terminals, worktrees: [{ path: worktreePath, branch: "feat/lint" }], branches: ["feat/lint"] });
  const result = await start(deps, "c7f");
  assert.equal(app.calls.filter(([name]) => name === "newTab").length, 0);
  assert.deepEqual({ tab: result.tab, terminal: result.terminal, reused: result.reused }, { tab: "tb9", terminal: "t9", reused: true });
  assert.equal(doc.sets(), 0);
});

test("tab 開了但 label 前就失敗：重跑沿用 claim.terminal 那個 terminal、補 label", async () => {
  const { deps, app, stored, labeled } = setup([card({})]);
  app.failOn("label");
  await assert.rejects(start(deps, "c7f"), failedAt("label"));
  assert.equal(stored().cards[0]?.claim?.terminal, "t2");
  const result = await start(deps, "c7f");
  assert.equal(app.calls.filter(([name]) => name === "newTab").length, 1);
  assert.deepEqual({ terminal: result.terminal, reused: result.reused }, { terminal: "t2", reused: true });
  assert.equal(labeled().length, 1);
});

test("活著、帶同一個 card label 但不是 claim.terminal 的 terminal（舊卡留下的）：不沿用，開新 tab", async () => {
  const terminals = [{ address: "t9", state: "live", status: { state: "idle" }, labels: { card: "c7f", "herdr.tab": "tb9" } }];
  const mine = card({ branch: "feat/lint", claim: { by: "user", at: now - 1000, terminal: null } });
  const { deps, app, stored } = setup([mine], { terminals, worktrees: [{ path: worktreePath, branch: "feat/lint" }], branches: ["feat/lint"] });
  const result = await start(deps, "c7f");
  assert.equal(app.calls.filter(([name]) => name === "newTab").length, 1);
  assert.notEqual(result.terminal, "t9");
  assert.equal(stored().cards[0]?.claim?.terminal, result.terminal);
});

test("agent 開工（有 HC_TERMINAL_ID）：focus false", async () => {
  const { deps, app } = setup([card({})], { actor: "t42" });
  await start(deps, "c7f");
  assert.equal(JSON.parse(app.calls.find(([name]) => name === "newTab")?.[1] ?? "{}").focus, false);
});

for (const [step, target] of /** @type {const} */ ([
  ["worktree", "git"],
  ["space", "app"],
  ["tab", "app"],
  ["label", "app"],
])) {
  test(`在 ${step} 這步失敗，重跑收斂到一個 worktree、一個帶 label 的 terminal`, async () => {
    const { deps, app, git, stored, labeled } = setup([card({})]);
    const fakeStep = { worktree: "addWorktree", space: "newSpace", tab: "newTab", label: "label" }[step];
    (target === "git" ? git : app).failOn(fakeStep);
    await assert.rejects(start(deps, "c7f"), failedAt(step));
    await start(deps, "c7f");
    assert.equal(git.calls.filter(([name]) => name === "addWorktree").length, step === "worktree" ? 2 : 1);
    assert.equal(labeled().length, 1);
    assert.equal(app.terminals.length, 1, "重跑不能再開第二個 agent tab");
    const terminal = /** @type {{ address: string }} */ (labeled()[0]).address;
    assert.equal(stored().cards[0]?.claim?.terminal, terminal);
  });
}

test("寫回 terminal 時發現 claim 被別人拿走：lost_claim", async () => {
  const { deps, doc } = setup([card({})]);
  let sets = 0;
  doc.beforeSet(() => {
    sets++;
    if (sets === 2) doc.put("herdr-board", board([card({ branch: "feat/lint", claim: { by: "t9", at: now, terminal: null } })]));
  });
  await assert.rejects(start(deps, "c7f"), (error) => error instanceof BoardError && error.code === "lost_claim");
});

test("next：領該 repo 最上面、沒被認領的 Ready 卡", async () => {
  const cards = [
    card({ id: "aaa", order: 0, claim: { by: "t9", at: now - 1000, terminal: null } }),
    card({ id: "bbb", order: 2 }),
    card({ id: "ccc", order: 1, title: "第三" }),
    card({ id: "ddd", order: 0, state: "inbox" }),
    card({ id: "eee", order: 0, repo: "D:\\other" }),
  ];
  const { deps, app } = setup(cards, { actor: "t42", spaces: [{ id: "spX", folder: "D:\\repo" }] });
  const result = await next(deps, { repo: "." });
  assert.equal(result.card.id, "ccc");
  assert.equal(JSON.parse(app.calls.find(([name]) => name === "newTab")?.[1] ?? "{}").focus, false);
});

test("next：沒有可領的卡回 nothing_ready", async () => {
  const { deps } = setup([card({ state: "inbox" })]);
  await assert.rejects(next(deps, { repo: "." }), (error) => error instanceof BoardError && error.code === "nothing_ready");
});

test("next：開工中途失敗後重跑，接著做自己領的那張，不另領一張", async () => {
  const cards = [card({ id: "aaa", order: 0 }), card({ id: "bbb", order: 1, title: "第二" })];
  const { deps, git, stored } = setup(cards, { actor: "t42", spaces: [{ id: "spX", folder: "D:\\repo" }] });
  git.failOn("addWorktree");
  await assert.rejects(next(deps, { repo: "." }), failedAt("worktree"));
  const result = await next(deps, { repo: "." });
  assert.equal(result.card.id, "aaa");
  assert.equal(stored().cards.find((each) => each.id === "bbb")?.claim, null);
});

test("next：同一個 actor 連跑兩次，第二次領下一張", async () => {
  const cards = [card({ id: "aaa", order: 0 }), card({ id: "bbb", order: 1, title: "第二" })];
  const { deps } = setup(cards, { actor: "t42", spaces: [{ id: "spX", folder: "D:\\repo" }] });
  assert.equal((await next(deps, { repo: "." })).card.id, "aaa");
  assert.equal((await next(deps, { repo: "." })).card.id, "bbb");
});

test("branch 的 worktree 資料夾被手動刪掉（prunable）：prune 後重建，不沿用不存在的路徑", async () => {
  const { deps, git } = setup([card({ branch: "feat/lint" })], {
    worktrees: [{ path: "D:\\gone", branch: "feat/lint", prunable: true }],
    branches: ["feat/lint"],
  });
  const result = await start(deps, "c7f");
  assert.deepEqual(git.calls, [["prune", "D:\\repo"], ["addWorktree", "D:\\repo", worktreePath, "feat/lint", "null"]]);
  assert.equal(result.worktree, worktreePath);
});

test("Mac：posix repo 的 worktree 開在 <repo>/.claude/worktrees，space 用同一個資料夾", async () => {
  const { deps, app, git } = setup([card({ repo: "/Users/z/repo" })], { spaces: [{ id: "spM", folder: "/Users/z/repo/" }] });
  const result = await start(deps, "c7f");
  assert.deepEqual(git.calls, [["addWorktree", "/Users/z/repo", "/Users/z/repo/.claude/worktrees/feat-lint", "feat/lint", "origin/main"]]);
  assert.equal(result.worktree, "/Users/z/repo/.claude/worktrees/feat-lint");
  assert.equal(JSON.parse(app.calls.find(([name]) => name === "newTab")?.[1] ?? "{}").space, "spM");
});

test("Mac：next --repo . 從 posix cwd 找 repo", async () => {
  const { deps } = setup([card({ repo: "/Users/z/repo" })], { actor: "t42" });
  const result = await next({ ...deps, cwd: "/Users/z/repo/sub" }, { repo: "." });
  assert.equal(result.card.id, "c7f");
});
