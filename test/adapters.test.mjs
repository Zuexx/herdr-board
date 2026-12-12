import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { normalizeRepo } from "../mod/core/cards.js";
import { BoardError } from "../mod/core/errors.js";
import { parseOpened, parseSpaces } from "../mod/node/app.mjs";
import { parseWorktrees, realGit } from "../mod/node/git.mjs";

test("parseSpaces：只取本機的 space，folder 正規化", () => {
  const ls = {
    spaces: [
      { id: "sp1", name: "a", folder: "D:\\Labs\\ai-projects\\", machine: null, tabs: [] },
      { id: "sp2", name: "b", folder: "/home/x", machine: "devbox", tabs: [] },
      { id: "sp3", name: "c", folder: null, machine: null, tabs: [] },
    ],
  };
  assert.deepEqual(parseSpaces(ls), [
    { id: "sp1", folder: "D:\\Labs\\ai-projects" },
    { id: "sp3", folder: null },
  ]);
  assert.throws(() => parseSpaces({ windows: [] }), (error) => error instanceof BoardError && error.code === "bad_response");
});

test("parseOpened：tab.new 回 {space, tab, terminal}", () => {
  assert.deepEqual(parseOpened({ space: "sp1", tab: "tb1", terminal: "t2x" }), { tab: "tb1", terminal: "t2x" });
  assert.throws(() => parseOpened({ ok: true }), (error) => error instanceof BoardError && error.code === "bad_response");
});

test("parseWorktrees：git worktree list --porcelain", () => {
  const text = [
    "worktree D:/Labs/repo",
    "HEAD 6c78ceb",
    "branch refs/heads/main",
    "",
    "worktree D:/Labs/repo/.claude/worktrees/feat-x",
    "HEAD c86b363",
    "branch refs/heads/feat/x",
    "",
    "worktree D:/Labs/repo/.claude/worktrees/detached",
    "HEAD 14ac3ff",
    "detached",
    "",
  ].join("\r\n");
  assert.deepEqual(parseWorktrees(text), [
    { path: "D:\\Labs\\repo", branch: "main" },
    { path: "D:\\Labs\\repo\\.claude\\worktrees\\feat-x", branch: "feat/x" },
    { path: "D:\\Labs\\repo\\.claude\\worktrees\\detached", branch: null },
  ]);
});

test("realGit：在暫存 repo 上建 worktree、查 branch、預設 base 取 origin/HEAD，沒有就退回 main", async () => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "herdr-board-git-")));
  const repo = join(dir, "repo");
  try {
    execFileSync("git", ["init", "-q", "-b", "main", repo]);
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "init"]);
    const git = realGit();
    assert.equal(await git.defaultBase(repo), "main");
    const origin = join(dir, "origin.git");
    execFileSync("git", ["clone", "-q", "--bare", repo, origin]);
    execFileSync("git", ["-C", repo, "remote", "add", "origin", origin]);
    execFileSync("git", ["-C", repo, "fetch", "-q", "origin"]);
    execFileSync("git", ["-C", repo, "remote", "set-head", "origin", "-a"], { stdio: "ignore" });
    assert.equal(await git.toplevel(join(repo)), normalizeRepo(repo));
    await assert.rejects(git.toplevel(dir), (error) => error instanceof BoardError && error.code === "not_a_repo");
    assert.equal(await git.defaultBase(repo), "origin/main");
    assert.equal(await git.branchExists(repo, "feat/x"), false);
    const fresh = join(repo, ".claude", "worktrees", "feat-x");
    await git.addWorktree(repo, fresh, "feat/x", "origin/main");
    assert.equal(await git.branchExists(repo, "feat/x"), true);
    execFileSync("git", ["-C", repo, "branch", "fix/y"]);
    const existing = join(repo, ".claude", "worktrees", "fix-y");
    await git.addWorktree(repo, existing, "fix/y", null);
    assert.ok(existsSync(join(existing, ".git")));
    assert.deepEqual(
      (await git.worktrees(repo)).map((worktree) => [worktree.path, worktree.branch]),
      [
        [normalizeRepo(repo), "main"],
        [normalizeRepo(fresh), "feat/x"],
        [normalizeRepo(existing), "fix/y"],
      ],
    );
    const upstream = spawnSync("git", ["-C", repo, "config", "--get", "branch.feat/x.merge"], { encoding: "utf8" });
    assert.equal(upstream.stdout, "", "新分支不該追蹤 base，/ship 才推得上去");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parseWorktrees：資料夾被刪掉的 worktree 標成 prunable", () => {
  const text = ["worktree D:/Labs/repo", "HEAD 6c78ceb", "branch refs/heads/main", "", "worktree D:/Labs/repo/.claude/worktrees/feat-x", "HEAD c86b363", "branch refs/heads/feat/x", "prunable gitdir file points to non-existent location", ""].join("\n");
  assert.deepEqual(parseWorktrees(text), [
    { path: "D:\\Labs\\repo", branch: "main" },
    { path: "D:\\Labs\\repo\\.claude\\worktrees\\feat-x", branch: "feat/x", prunable: true },
  ]);
});

test("realGit.prune：刪掉資料夾已不在的 worktree 紀錄", async () => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "herdr-board-git-")));
  const repo = join(dir, "repo");
  try {
    execFileSync("git", ["init", "-q", "-b", "main", repo]);
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "init"]);
    const git = realGit();
    const gone = join(repo, ".claude", "worktrees", "feat-x");
    await git.addWorktree(repo, gone, "feat/x", "main");
    rmSync(gone, { recursive: true, force: true });
    assert.equal((await git.worktrees(repo)).find((worktree) => worktree.branch === "feat/x")?.prunable, true);
    await git.prune(repo);
    assert.deepEqual(
      (await git.worktrees(repo)).map((worktree) => worktree.branch),
      ["main"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("realGit.toplevel：在 linked worktree（和它的子資料夾）裡回主 repo，不是 worktree 自己", async () => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "herdr-board-git-")));
  const repo = join(dir, "repo");
  try {
    execFileSync("git", ["init", "-q", "-b", "main", repo]);
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "init"]);
    const git = realGit();
    const linked = join(repo, ".claude", "worktrees", "feat-x");
    await git.addWorktree(repo, linked, "feat/x", "main");
    mkdirSync(join(linked, "sub"));
    assert.equal(await git.toplevel(linked), normalizeRepo(repo));
    assert.equal(await git.toplevel(join(linked, "sub")), normalizeRepo(repo));
    assert.equal(await git.toplevel(repo), normalizeRepo(repo));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
