import { claimStatus } from "./lease.js";

/** @import { Card, CardTerminal, Placement, PullRequest } from "./types.js" */

/** @param {Card} card @param {{ terminals: CardTerminal[], pr: PullRequest | null, now: number }} live @returns {Placement} */
export const columnOf = (card, { terminals, pr, now }) => {
  if (pr?.state === "merged") return { column: "done", flag: null };
  const alive = terminals.filter((terminal) => terminal.alive);
  if (alive.some((terminal) => terminal.status === "blocked")) return { column: "needs_human", flag: "blocked" };
  if (alive.some((terminal) => terminal.status === "done")) return { column: "needs_human", flag: "done" };
  if (pr?.state === "open") return pr.checks === "fail" ? { column: "running", flag: "ci_failed" } : { column: "review", flag: null };
  if (alive.length > 0) {
    return { column: "running", flag: alive.every((terminal) => terminal.status === "idle") ? "idle" : null };
  }
  const lease = claimStatus(card, terminals, now);
  if (lease === "grace") return { column: "running", flag: "terminal_missing" };
  if (lease === "expired") return { column: "ready", flag: "lease_expired" };
  return { column: card.state, flag: null };
};
