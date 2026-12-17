import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BoardError } from "../mod/core/errors.js";
import { toPullRequest } from "../mod/core/pr.js";
import { githubPlatform } from "../mod/node/gh.mjs";

const fixtures = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "gh-pr-list.json"), "utf8"));

/** @param {Record<string, unknown>} fields */
const pr = (fields) => ({ state: "OPEN", url: "u", mergedAt: null, reviewDecision: "", statusCheckRollup: [], createdAt: "2026-12-01T00:00:00Z", ...fields });

/** @param {string} status @param {string} conclusion */
const run = (status, conclusion) => ({ __typename: "CheckRun", name: "c", status, conclusion });

test("真的 gh 輸出：open PR、CI 失敗", () => {
  assert.deepEqual(toPullRequest(fixtures.open_ci_failed), {
    state: "open",
    checks: "fail",
    review: "none",
    url: "https://github.com/Zuexx/herdr-board/pull/1",
    merged_at: null,
  });
});

test("真的 gh 輸出：merged 帶 merged_at", () => {
  const merged = toPullRequest(fixtures.merged);
  assert.equal(merged?.state, "merged");
  assert.equal(merged?.merged_at, Date.parse("2026-12-06T01:35:31Z"));
});

test("空陣列：沒有 PR", () => {
  assert.equal(toPullRequest([]), null);
});

test("多筆：open 優先，再來取最新", () => {
  const list = [
    pr({ state: "CLOSED", url: "old", createdAt: "2026-12-01T00:00:00Z" }),
    pr({ state: "OPEN", url: "open", createdAt: "2026-12-02T00:00:00Z" }),
    pr({ state: "MERGED", url: "newest", createdAt: "2026-12-03T00:00:00Z", mergedAt: "2026-12-03T01:00:00Z" }),
  ];
  assert.equal(toPullRequest(list)?.url, "open");
  assert.equal(toPullRequest([list[0], list[2]])?.url, "newest");
});

test("checks：失敗贏 pending 贏 pass；空是 none", () => {
  const checks = (/** @type {unknown[]} */ rollup) => toPullRequest([pr({ statusCheckRollup: rollup })])?.checks;
  assert.equal(checks([]), "none");
  assert.equal(checks([run("COMPLETED", "SUCCESS"), run("COMPLETED", "SKIPPED"), run("COMPLETED", "NEUTRAL")]), "pass");
  assert.equal(checks([run("COMPLETED", "SUCCESS"), run("IN_PROGRESS", "")]), "pending");
  assert.equal(checks([run("QUEUED", ""), run("COMPLETED", "TIMED_OUT")]), "fail");
  for (const conclusion of ["FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"]) {
    assert.equal(checks([run("COMPLETED", conclusion)]), "fail", conclusion);
  }
  assert.equal(checks([{ __typename: "StatusContext", context: "x", state: "PENDING" }]), "pending");
  assert.equal(checks([{ __typename: "StatusContext", context: "x", state: "ERROR" }]), "fail");
  assert.equal(checks([{ __typename: "StatusContext", context: "x", state: "SUCCESS" }]), "pass");
});

test("review 對應", () => {
  const review = (/** @type {string | null} */ decision) => toPullRequest([pr({ reviewDecision: decision })])?.review;
  assert.equal(review("APPROVED"), "approved");
  assert.equal(review("CHANGES_REQUESTED"), "changes");
  assert.equal(review("REVIEW_REQUIRED"), "none");
  assert.equal(review(""), "none");
  assert.equal(review(null), "none");
});

test("不認識的值回錯，不猜", () => {
  const unknown = (/** @type {unknown} */ error) => error instanceof BoardError && error.code === "unknown_pr_value";
  assert.throws(() => toPullRequest([pr({ statusCheckRollup: [run("COMPLETED", "MAYBE")] })]), unknown);
  assert.throws(() => toPullRequest([pr({ state: "DRAFT" })]), unknown);
  assert.throws(() => toPullRequest([pr({ reviewDecision: "DISMISSED" })]), unknown);
  assert.throws(() => toPullRequest({}), unknown);
});

const fakeGh = join(import.meta.dirname, "fixtures", "fake-gh.mjs");

/** @param {string} mode */
const withMode = async (mode, /** @type {() => Promise<void>} */ body) => {
  const previous = process.env.FAKE_GH_MODE;
  process.env.FAKE_GH_MODE = mode;
  try {
    await body();
  } finally {
    if (previous === undefined) delete process.env.FAKE_GH_MODE;
    else process.env.FAKE_GH_MODE = previous;
  }
};

test("githubPlatform：解析 gh 輸出", async () => {
  await withMode("open", async () => {
    const platform = githubPlatform({ command: process.execPath, prefix: [fakeGh] });
    const found = await platform.findPullRequest({ repo: import.meta.dirname, branch: "feat/x" });
    assert.equal(found?.checks, "fail");
  });
});

test("githubPlatform：沒登入、沒裝回 gh_unavailable，其他失敗回 gh_failed", async () => {
  const code = (/** @type {string} */ expected) => (/** @type {unknown} */ error) => error instanceof BoardError && error.code === expected;
  await withMode("auth", async () => {
    await assert.rejects(githubPlatform({ command: process.execPath, prefix: [fakeGh] }).findPullRequest({ repo: import.meta.dirname, branch: "feat/x" }), code("gh_unavailable"));
  });
  await withMode("fail", async () => {
    await assert.rejects(githubPlatform({ command: process.execPath, prefix: [fakeGh] }).findPullRequest({ repo: import.meta.dirname, branch: "feat/x" }), code("gh_failed"));
  });
  await assert.rejects(githubPlatform({ command: "gh-does-not-exist-herdr-board" }).findPullRequest({ repo: import.meta.dirname, branch: "feat/x" }), code("gh_unavailable"));
});
