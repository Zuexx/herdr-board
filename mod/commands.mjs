import { resolve } from "node:path";
import { addCard, assertReady, branchFor, editCard, findCard, moveCard, removeCard, replaceCard } from "./core/cards.js";
import { BoardError } from "./core/errors.js";
import { claimStatus } from "./core/lease.js";
import { cardTerminals } from "./core/terminals.js";
import { parseBoard } from "./core/validate.js";
import { CoreError } from "./node/core-client.mjs";
import { unknownAgent } from "./node/programs.mjs";

/** @import { Board, Card, CardPatch, NewCard, PullRequest } from "./core/types.js" */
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

/** @param {Deps} deps @param {string} repo */
const resolveRepo = (deps, repo) => deps.git.toplevel(resolve(deps.cwd, repo));

/** @param {Deps} deps @param {string | undefined} agent */
const checkAgent = async (deps, agent) => {
  if (agent === undefined) return;
  const keys = await deps.programs.keys();
  if (!keys.includes(agent)) throw unknownAgent(agent, keys);
};

/** @param {Deps} deps @param {NewCard} input @returns {Promise<{ card: Card }>} */
export const add = async (deps, input) => {
  await checkAgent(deps, input.agent);
  const repo = input.repo.trim() === "" ? input.repo : await resolveRepo(deps, input.repo);
  return mutate(deps, (board) => {
    const { board: next, card } = addCard(board, { ...input, repo }, { now: deps.now(), createdBy: deps.actor, random: deps.random });
    return { board: next, result: { card } };
  });
};

/** @param {Deps} deps @param {string} id @param {CardPatch} patch @returns {Promise<{ card: Card }>} */
export const edit = async (deps, id, patch) => {
  await checkAgent(deps, patch.agent);
  const resolved = patch.repo === undefined || patch.repo.trim() === "" ? patch : { ...patch, repo: await resolveRepo(deps, patch.repo) };
  return mutate(deps, (board) => {
    const next = editCard(board, id, resolved);
    return { board: next, result: { card: findCard(next, id) } };
  });
};

/** @param {Deps} deps @param {string} id @param {Card["state"]} state @param {{ before?: string }} options @returns {Promise<{ card: Card }>} */
export const move = (deps, id, state, options) =>
  mutate(deps, (board) => {
    const next = moveCard(board, id, state, options);
    return { board: next, result: { card: findCard(next, id) } };
  });

/** @param {Deps} deps @param {string} id @param {{ force?: boolean }} options @returns {Promise<{ removed: string }>} */
export const rm = (deps, id, options) =>
  mutate(deps, (board) => {
    const card = findCard(board, id);
    if (card.claim && !options.force) {
      throw new BoardError("claimed", `卡片 ${id} 已經被 ${card.claim.by} 認領，可能有 agent 正在做。確定要刪就加 --force。`, { id, by: card.claim.by });
    }
    return { board: removeCard(board, id), result: { removed: id } };
  });
