import { execFile } from "node:child_process";
import { BoardError } from "../core/errors.js";
import { toPullRequest } from "../core/pr.js";

/** @import { Platform } from "./deps.js" */

const fields = "state,url,mergedAt,reviewDecision,statusCheckRollup,createdAt";
const authRequiredExit = 4;

/** @param {{ command?: string, prefix?: string[] }} [options] @returns {Platform} */
export const githubPlatform = ({ command = "gh", prefix = [] } = {}) => ({
  findPullRequest: ({ repo, branch }) =>
    new Promise((resolve, reject) => {
      const args = [...prefix, "pr", "list", "--head", branch, "--state", "all", "--json", fields, "--limit", "5"];
      execFile(command, args, { cwd: repo, encoding: "utf8", windowsHide: true }, (error, stdout, stderr) => {
        if (error) {
          const missing = /** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT";
          if (missing || error.code === authRequiredExit) {
            reject(
              new BoardError("gh_unavailable", missing ? "找不到 gh。裝 GitHub CLI（winget install GitHub.cli）再 gh auth login。" : "gh 沒登入。跑 gh auth login。", { repo }),
            );
            return;
          }
          reject(new BoardError("gh_failed", `gh pr list 失敗（在 ${repo}）：${stderr.trim() || error.message}`, { repo, branch }));
          return;
        }
        try {
          resolve(toPullRequest(JSON.parse(stdout)));
        } catch (parseError) {
          reject(parseError instanceof BoardError ? parseError : new BoardError("gh_failed", `gh 回的不是 JSON：${stdout.slice(0, 200)}`, { repo, branch }));
        }
      });
    }),
});
