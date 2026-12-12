import { assertReady, branchFor, findCard, replaceCard } from "./core/cards.js";
import { BoardError } from "./core/errors.js";
import { claimStatus } from "./core/lease.js";
import { cardTerminals } from "./core/terminals.js";
import { parseBoard } from "./core/validate.js";
import { CoreError } from "./node/core-client.mjs";

/** @import { Board, Card, PullRequest } from "./core/types.js" */
/** @import { Deps } from "./node/deps.js" */

const maxAttempts = 5;

/**
 * @template T
 * @param {Deps} deps
 * @param {(board: Board) => { board: Board, result: T } | Promise<{ board: Board, result: T }>} change
 * @returns {Promise<T>}
 */
export const mutate = async (deps, change) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { value, version } = await deps.doc.get(deps.names.board);
    const current = parseBoard(value);
    const { board: next, result } = await change(current);
    if (next === current) return result;
    try {
      await deps.doc.set(deps.names.board, next, version);
    } catch (error) {
      if (error instanceof CoreError && error.kind === "conflict") {
        await deps.store.event({ kind: "conflict", actor: deps.actor, at: deps.now(), attempt });
        continue;
      }
      throw error;
    }
    await deps.store.backup(next);
    return result;
  }
  throw new BoardError("conflict_retries", `看板連續 ${maxAttempts} 次在讀寫之間被別人改了，等一下再跑一次。`);
};

/** @param {Deps} deps @returns {Promise<Board>} */
export const readBoard = async (deps) => parseBoard((await deps.doc.get(deps.names.board)).value);

/** @param {Deps} deps @param {string} id @returns {Promise<{ card: Card, reused: boolean }>} */
export const claim = async (deps, id) => {
  const terminals = await deps.app.terminals();
  /** @type {Map<string, PullRequest | null>} */
  const prs = new Map();
  /** @param {string} repo @param {string} branch */
  const prFor = async (repo, branch) => {
    if (!prs.has(branch)) prs.set(branch, await deps.platform.findPullRequest({ repo, branch }));
    return prs.get(branch) ?? null;
  };

  try {
    const outcome = await mutate(deps, async (board) => {
      const card = findCard(board, id);
      const now = deps.now();
      const status = claimStatus(card, cardTerminals(id, terminals), now);
      if (card.claim && (status === "held" || status === "grace")) {
        if (card.claim.by === deps.actor) return { board, result: { card, reused: true } };
        throw new BoardError(
          "already_claimed",
          `卡片 ${id} 已經被 ${card.claim.by} 領走（${new Date(card.claim.at).toISOString()}），它的 terminal 還在或剛消失不到 10 分鐘。`,
          { id, by: card.claim.by },
        );
      }
      if (status === "expired" && card.branch) {
        const pr = await prFor(card.repo, card.branch);
        if (pr && pr.state !== "closed") {
          throw new BoardError("has_pr", `卡片 ${id} 的分支 ${card.branch} 有 ${pr.state} 的 PR（${pr.url}），不重新開工。`, { id, url: pr.url });
        }
      }
      if (status === "free" && card.state !== "ready") {
        throw new BoardError("not_ready", `卡片 ${id} 還在 inbox，先補好 task 再 \`node board.mjs move ${id} ready\`。`, { id });
      }
      assertReady(card);
      /** @type {Card} */
      const claimed = { ...card, branch: card.branch ?? branchFor(board, card), claim: { by: deps.actor, at: now, terminal: null } };
      return { board: replaceCard(board, claimed), result: { card: claimed, reused: false } };
    });
    if (!outcome.reused) await deps.store.event({ kind: "claim", card: id, by: deps.actor, at: outcome.card.claim?.at });
    return outcome;
  } catch (error) {
    if (error instanceof BoardError && error.code === "already_claimed") {
      await deps.store.event({ kind: "claim_rejected", card: id, by: deps.actor, holder: error.details.by, at: deps.now() });
    }
    throw error;
  }
};
