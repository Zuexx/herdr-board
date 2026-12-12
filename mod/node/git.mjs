import { execFile } from "node:child_process";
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
    return (await git(["rev-parse", "--show-toplevel"], cwd)).trim();
  } catch {
    throw new BoardError("not_a_repo", `${cwd} 不在 git repo 裡。--repo 要指到一個 git repo（或在 repo 裡用 --repo .）。`, { path: cwd });
  }
};
