import { pathFor } from "./node/paths.mjs";
import { addCard, assertReady, branchFor, editCard, findCard, moveCard, normalizeRepo, removeCard, replaceCard, sameRepo } from "./core/cards.js";
import { BoardError } from "./core/errors.js";
import { columnOf } from "./core/columns.js";
import { claimStatus } from "./core/lease.js";
import { cardTerminals, findTerminal, labeledCardIds } from "./core/terminals.js";
import { parseBoard } from "./core/validate.js";
import { CoreError } from "./node/core-client.mjs";
import { unknownAgent } from "./node/programs.mjs";

/** @import { Board, BoardView, Card, CardPatch, CardView, NewCard, PullRequest } from "./core/types.js" */
/** @import { Deps } from "./node/deps.js" */

const maxAttempts = 5;

/** @param {Deps} deps @param {Board} board */
const backupQuietly = async (deps, board) => {
  try {
    await deps.store.backup(board);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await deps.store.event({ kind: "backup_failed", message, at: deps.now() }).catch(() => {});
  }
};

/**
 * @template T
 * @param {Deps} deps
 * @param {(board: Board) => { board: Board, result: T } | Promise<{ board: Board, result: T }>} change
 * @param {{ doc?: string }} [options]
 * @returns {Promise<T>}
 */
export const mutate = async (deps, change, options = {}) => {
  const name = options.doc ?? deps.names.board;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { value, version } = await deps.doc.get(name);
    const current = parseBoard(value);
    const { board: next, result } = await change(current);
    if (next === current) return result;
    try {
      await deps.doc.set(name, next, version);
    } catch (error) {
      if (error instanceof CoreError && error.kind === "conflict") {
        await deps.store.event({ kind: "conflict", doc: name, actor: deps.actor, at: deps.now(), attempt });
        continue;
      }
      throw error;
    }
    if (name === deps.names.board) await backupQuietly(deps, next);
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

  /** @param {Card} card @param {string} branch */
  const freshBranch = async (card, branch) => {
    const used =
      (await deps.git.branchExists(card.repo, branch)) ||
      (await prFor(card.repo, branch).then(
        (pr) => pr !== null,
        () => true,
      ));
    return used ? `${branch}-${card.id}` : branch;
  };

  try {
    const outcome = await mutate(deps, async (board) => {
      const card = findCard(board, id);
      const now = deps.now();
      const status = claimStatus(card, cardTerminals(id, terminals), now);
      if (card.claim && (status === "held" || status === "grace")) {
        if (card.claim.by === deps.actor) return { board, result: { card, claimedAt: /** @type {number | null} */ (null) } };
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
      const claimed = { ...card, branch: card.branch ?? (await freshBranch(card, branchFor(board, card))), claim: { by: deps.actor, at: now, terminal: null } };
      return { board: replaceCard(board, claimed), result: { card: claimed, claimedAt: now } };
    });
    if (outcome.claimedAt !== null) await deps.store.event({ kind: "claim", card: id, by: deps.actor, at: outcome.claimedAt });
    return { card: outcome.card, reused: outcome.claimedAt === null };
  } catch (error) {
    if (error instanceof BoardError && error.code === "already_claimed") {
      await deps.store.event({ kind: "claim_rejected", card: id, by: deps.actor, holder: error.details.by, at: deps.now() });
    }
    throw error;
  }
};

/** @param {Deps} deps @param {string} repo */
const resolveRepo = (deps, repo) => deps.git.toplevel(pathFor(deps.cwd).resolve(deps.cwd, repo));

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
  const [archived, terminals] = await Promise.all([deps.doc.get(deps.names.archive), deps.app.terminals()]);
  const reserved = [...parseBoard(archived.value).cards.map((card) => card.id), ...labeledCardIds(terminals)];
  return mutate(deps, (board) => {
    const { board: next, card } = addCard(board, { ...input, repo }, { now: deps.now(), createdBy: deps.actor, random: deps.random, reserved });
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

/** @param {Card} card */
export const firstMessage = (card) => `${card.task}\n\n卡片 ${card.id}，分支 ${card.branch}；做完用 /ship 開 PR。`;

/** @param {string} repo @param {string} branch */
export const worktreePathFor = (repo, branch) => pathFor(repo).join(repo, ".claude", "worktrees", branch.replaceAll("/", "-"));

/**
 * @template T
 * @param {string} id @param {string} step @param {() => Promise<T>} action @returns {Promise<T>}
 */
const step = async (id, step, action) => {
  try {
    return await action();
  } catch (error) {
    const reason = error instanceof BoardError ? error.toJSON() : { error: "unexpected", hint: /** @type {Error} */ (error)?.message ?? String(error) };
    throw new BoardError(
      "start_failed",
      `開工卡在「${step}」：${reason.hint}\n已經做完的步驟會留著，修好後再跑一次 \`node board.mjs start ${id}\` 會從這裡接下去。`,
      { id, step, cause: reason },
    );
  }
};

/** @param {Deps} deps @param {Card} card @returns {Promise<string>} */
const ensureWorktree = async (deps, card) => {
  const branch = /** @type {string} */ (card.branch);
  const path = worktreePathFor(card.repo, branch);
  const listed = await deps.git.worktrees(card.repo);
  const stale = listed.some((worktree) => worktree.prunable && (worktree.branch === branch || sameRepo(worktree.path, path)));
  if (stale) await deps.git.prune(card.repo);
  const worktrees = stale ? await deps.git.worktrees(card.repo) : listed;
  const checkedOut = worktrees.find((worktree) => worktree.branch === branch);
  if (checkedOut) return checkedOut.path;
  const occupying = worktrees.find((worktree) => sameRepo(worktree.path, path));
  if (occupying) {
    throw new BoardError("worktree_conflict", `${path} 已經是 ${occupying.branch ?? "detached HEAD"} 的 worktree，不是 ${branch}。搬走或刪掉那個 worktree 再開工。`, { path });
  }
  const base = (await deps.git.branchExists(card.repo, branch)) ? null : await deps.git.defaultBase(card.repo);
  await deps.git.addWorktree(card.repo, path, branch, base);
  return path;
};

/** @param {Deps} deps @param {string} repo @returns {Promise<string>} */
const ensureSpace = async (deps, repo) => {
  const found = (await deps.app.spaces()).find((space) => space.folder !== null && sameRepo(space.folder, repo));
  return found ? found.id : deps.app.newSpace(normalizeRepo(repo));
};

/**
 * @param {Deps} deps @param {string} id @param {{ focus?: boolean }} [options]
 * @returns {Promise<{ card: Card, worktree: string, tab: string, terminal: string, reused: boolean }>}
 */
export const start = async (deps, id, options = {}) => {
  const focus = options.focus ?? deps.actor === "user";
  const { card: claimed } = await claim(deps, id);
  const worktree = await step(id, "worktree", () => ensureWorktree(deps, claimed));
  const recorded = claimed.claim?.terminal ?? null;
  const existing = recorded === null ? null : findTerminal(recorded, await deps.app.terminals());
  const reused = existing?.alive === true;
  /** @type {{ tab: string, terminal: string }} */
  let opened;
  if (existing !== null && reused) {
    opened = { tab: existing.tab ?? "", terminal: existing.terminal };
  } else {
    const space = await step(id, "space", () => ensureSpace(deps, claimed.repo));
    const argv = await step(id, "tab", () => deps.programs.argv(claimed.agent));
    opened = await step(id, "tab", () =>
      deps.app.newTab({ name: claimed.title, space, folder: worktree, argv, task: firstMessage(claimed), focus }),
    );
  }
  const card = await mutate(deps, (board) => {
    const current = findCard(board, id);
    if (current.claim?.by !== deps.actor) {
      throw new BoardError("lost_claim", `卡片 ${id} 的認領被 ${current.claim?.by ?? "清掉"} 拿走了，terminal ${opened.terminal} 還開著，自己決定要不要關。`, { id, terminal: opened.terminal });
    }
    if (current.claim.terminal === opened.terminal) return { board, result: current };
    /** @type {Card} */
    const updated = { ...current, claim: { ...current.claim, terminal: opened.terminal } };
    return { board: replaceCard(board, updated), result: updated };
  });
  await step(id, "label", () => deps.app.label(opened.terminal, { card: id }));
  if (!reused) await deps.store.event({ kind: "start", card: id, by: deps.actor, terminal: opened.terminal, at: deps.now() });
  return { card, worktree, tab: opened.tab, terminal: opened.terminal, reused };
};

/** @param {Deps} deps @param {{ repo: string }} options */
export const next = async (deps, options) => {
  const repo = await resolveRepo(deps, options.repo);
  const board = await readBoard(deps);
  const terminals = await deps.app.terminals();
  /** @param {Card} card */
  const unfinished = (card) => card.claim?.by === deps.actor && card.claim.terminal === null;
  const candidates = board.cards
    .filter((card) => card.state === "ready" && sameRepo(card.repo, repo))
    .filter((card) => {
      if (unfinished(card)) return true;
      const status = claimStatus(card, cardTerminals(card.id, terminals), deps.now());
      return status === "free" || status === "expired";
    })
    .sort((a, b) => Number(unfinished(b)) - Number(unfinished(a)) || a.order - b.order);
  for (const card of candidates) {
    try {
      return await start(deps, card.id, { focus: false });
    } catch (error) {
      if (error instanceof BoardError && (error.code === "already_claimed" || error.code === "has_pr")) continue;
      throw error;
    }
  }
  throw new BoardError("nothing_ready", `${normalizeRepo(repo)} 沒有可以領的 Ready 卡。`, { repo: normalizeRepo(repo) });
};

/** @param {Deps} deps @returns {Promise<BoardView>} */
export const show = async (deps) => {
  const [board, terminals] = await Promise.all([readBoard(deps), deps.app.terminals()]);
  /** @type {Set<string>} */
  const warnings = new Set();
  const now = deps.now();
  const cards = await Promise.all(
    board.cards.map(async (card) => {
      /** @type {CardView["pr"]} */
      let pr = null;
      if (card.branch !== null) {
        try {
          pr = await deps.platform.findPullRequest({ repo: card.repo, branch: card.branch });
        } catch (error) {
          if (!(error instanceof BoardError)) throw error;
          warnings.add(`${error.code}: ${error.hint}`);
          pr = "unknown";
        }
      }
      const own = cardTerminals(card.id, terminals);
      /** @type {CardView} */
      const view = { ...card, ...columnOf(card, { terminals: own, pr: pr === "unknown" ? null : pr, now }), terminals: own, pr };
      return view;
    }),
  );
  /** @type {Map<string, number>} */
  const done = new Map();
  for (const card of cards) {
    if (card.done_at === null && card.pr !== null && card.pr !== "unknown" && card.pr.state === "merged") done.set(card.id, card.pr.merged_at ?? now);
  }
  if (done.size > 0) {
    const recorded = await mutate(deps, (current) => {
      const updated = current.cards.map((card) => (card.done_at === null && done.has(card.id) ? { ...card, done_at: done.get(card.id) ?? now } : card));
      const changed = updated.filter((card, index) => card !== current.cards[index]);
      return { board: changed.length > 0 ? { ...current, cards: updated } : current, result: changed };
    });
    for (const card of recorded) await deps.store.event({ kind: "done", card: card.id, merged_at: card.done_at, by: deps.actor, at: now });
  }
  return {
    cards: cards.map((card) => ({ ...card, done_at: card.done_at ?? done.get(card.id) ?? null })),
    warnings: [...warnings],
    backup_dir: deps.store.backupDir,
  };
};

export const archiveAfterMs = 7 * 24 * 60 * 60 * 1000;

/** @param {Deps} deps @param {{ id?: string }} [options] @returns {Promise<{ archived: string[] }>} */
export const archive = async (deps, options = {}) => {
  const only = options.id;
  if (only === undefined) await show(deps);
  const now = deps.now();
  /** @param {Card} card */
  const due = (card) => (only === undefined ? card.done_at !== null && now - card.done_at >= archiveAfterMs : card.id === only);
  const stored = await readBoard(deps);
  if (only !== undefined) findCard(stored, only);
  const moving = stored.cards.filter(due);
  if (moving.length === 0) return { archived: [] };
  await mutate(
    deps,
    (stored) => {
      /** @param {Card} card */
      const identity = (card) => `${card.id}@${card.created_at}`;
      const present = new Set(stored.cards.map(identity));
      const fresh = moving.filter((card) => !present.has(identity(card)));
      return fresh.length === 0 ? { board: stored, result: null } : { board: { ...stored, cards: [...stored.cards, ...fresh] }, result: null };
    },
    { doc: deps.names.archive },
  );
  const ids = new Set(moving.map((card) => card.id));
  const archived = await mutate(deps, (current) => {
    const leaving = current.cards.filter((card) => ids.has(card.id) && due(card));
    if (leaving.length === 0) return { board: current, result: /** @type {string[]} */ ([]) };
    return { board: { ...current, cards: current.cards.filter((card) => !leaving.includes(card)) }, result: leaving.map((card) => card.id) };
  });
  await deps.store.event({ kind: "archive", cards: archived, by: deps.actor, at: now });
  return { archived };
};
