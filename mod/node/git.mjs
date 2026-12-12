import { execFile } from "node:child_process";
import { basename, dirname } from "node:path";
import { normalizeRepo } from "../core/cards.js";
import { BoardError } from "../core/errors.js";

/** @param {string[]} args @param {string} cwd @returns {Promise<string>} */
export const git = (args, cwd) =>
  new Promise((resolve, reject) => {
    execFile("git", args, { cwd, encoding: "utf8", windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        reject(new BoardError("git_failed", `git ${args.join(" ")} 失敗（在 ${cwd}）：${stderr.trim() || error.message}`, { cwd, args }));
        return;
      }
      resolve(stdout);
    });
  });

/** @param {string} cwd */
export const toplevel = async (cwd) => {
  try {
    const [top = "", common = ""] = (await git(["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], cwd)).trim().split(/\r?\n/);
    return normalizeRepo(basename(common) === ".git" ? dirname(common) : top);
  } catch {
    throw new BoardError("not_a_repo", `${cwd} 不在 git repo 裡。--repo 要指到一個 git repo（或在 repo 裡用 --repo .）。`, { path: cwd });
  }
};

/** @param {string} text @returns {import("./deps.js").Worktree[]} */
export const parseWorktrees = (text) =>
  text
    .split(/\r?\n\r?\n/)
    .map((block) => block.split(/\r?\n/))
    .flatMap((lines) => {
      const path = lines.find((line) => line.startsWith("worktree "))?.slice("worktree ".length);
      if (path === undefined) return [];
      const ref = lines.find((line) => line.startsWith("branch "))?.slice("branch ".length);
      const prunable = lines.some((line) => line === "prunable" || line.startsWith("prunable "));
      return [{ path: normalizeRepo(path), branch: ref === undefined ? null : ref.replace(/^refs\/heads\//, ""), ...(prunable ? { prunable: /** @type {const} */ (true) } : {}) }];
    });

/** @returns {import("./deps.js").GitApi} */
export const realGit = () => ({
  toplevel,
  worktrees: async (repo) => parseWorktrees(await git(["worktree", "list", "--porcelain"], repo)),
  branchExists: async (repo, branch) =>
    git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], repo).then(
      () => true,
      () => false,
    ),
  defaultBase: async (repo) =>
    git(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], repo).then(
      (ref) => ref.trim(),
      () => "main",
    ),
  prune: async (repo) => {
    await git(["worktree", "prune"], repo);
  },
  addWorktree: async (repo, path, branch, base) => {
    await git(base === null ? ["worktree", "add", path, branch] : ["worktree", "add", "--no-track", "-b", branch, path, base], repo);
  },
});
