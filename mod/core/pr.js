import { BoardError } from "./errors.js";

/** @import { PullRequest } from "./types.js" */

const states = /** @type {const} */ ({ OPEN: "open", MERGED: "merged", CLOSED: "closed" });
const reviews = /** @type {const} */ ({ APPROVED: "approved", CHANGES_REQUESTED: "changes", REVIEW_REQUIRED: "none", "": "none" });
const failed = new Set(["FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"]);
const passed = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const waiting = new Set(["QUEUED", "IN_PROGRESS", "WAITING", "PENDING", "REQUESTED", "EXPECTED"]);

/** @param {string} what @param {unknown} value */
const unknown = (what, value) =>
  new BoardError("unknown_pr_value", `gh 回了不認識的 ${what}：${JSON.stringify(value)}。gh 或 GitHub 可能改了，更新 core/pr.js 的對照表。`, { what, value });

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @param {unknown} check @returns {"pass" | "fail" | "pending"} */
const checkResult = (check) => {
  if (!isObject(check)) throw unknown("check", check);
  if (check.__typename === "StatusContext") {
    const state = String(check.state);
    if (state === "SUCCESS") return "pass";
    if (failed.has(state)) return "fail";
    if (waiting.has(state)) return "pending";
    throw unknown("StatusContext.state", check.state);
  }
  const status = String(check.status);
  if (status !== "COMPLETED") {
    if (waiting.has(status)) return "pending";
    throw unknown("CheckRun.status", check.status);
  }
  const conclusion = String(check.conclusion);
  if (failed.has(conclusion)) return "fail";
  if (passed.has(conclusion)) return "pass";
  throw unknown("CheckRun.conclusion", check.conclusion);
};

/** @param {unknown} rollup @returns {PullRequest["checks"]} */
const checksOf = (rollup) => {
  if (!Array.isArray(rollup)) throw unknown("statusCheckRollup", rollup);
  if (rollup.length === 0) return "none";
  const results = rollup.map(checkResult);
  if (results.includes("fail")) return "fail";
  if (results.includes("pending")) return "pending";
  return "pass";
};

/** @param {unknown} raw @returns {PullRequest & { created: number }} */
const one = (raw) => {
  if (!isObject(raw) || typeof raw.url !== "string") throw unknown("PR", raw);
  const state = states[/** @type {keyof typeof states} */ (String(raw.state))];
  if (state === undefined) throw unknown("state", raw.state);
  const review = reviews[/** @type {keyof typeof reviews} */ (String(raw.reviewDecision ?? ""))];
  if (review === undefined) throw unknown("reviewDecision", raw.reviewDecision);
  return {
    state,
    checks: checksOf(raw.statusCheckRollup),
    review,
    url: raw.url,
    merged_at: typeof raw.mergedAt === "string" ? Date.parse(raw.mergedAt) : null,
    created: typeof raw.createdAt === "string" ? Date.parse(raw.createdAt) : 0,
  };
};

/** @param {unknown} list @returns {PullRequest | null} */
export const toPullRequest = (list) => {
  if (!Array.isArray(list)) throw unknown("gh pr list 結果", list);
  const all = list.map(one).sort((a, b) => Number(b.state === "open") - Number(a.state === "open") || b.created - a.created);
  const picked = all[0];
  if (picked === undefined) return null;
  const { created: _created, ...pr } = picked;
  return pr;
};
