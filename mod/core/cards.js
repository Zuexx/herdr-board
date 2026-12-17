import { BoardError } from "./errors.js";
import { slugify } from "./slug.js";

/** @import { Board, Card, CardPatch, CardState, NewCard } from "./types.js" */

const editable = new Set(["title", "repo", "task", "agent", "kind"]);
const maxIdAttempts = 1000;

/** @returns {Board} */
export const emptyBoard = () => ({ schema: 1, cards: [] });

/** @param {string} path */
export const isWindowsPath = (path) => /^[A-Za-z]:|^[\\/]{2}[^\\/]/.test(path);

/** @param {string} path */
const normalizeWindows = (path) => {
  const backslashed = path.replace(/\//g, "\\").replace(/^([a-z]):/, (_, drive) => `${drive.toUpperCase()}:`);
  return /^[A-Z]:\\$/.test(backslashed) ? backslashed : backslashed.replace(/\\+$/, "");
};

/** @param {string} path */
const normalizePosix = (path) => (/^\/+$/.test(path) ? "/" : path.replace(/\/+$/, ""));

/** @param {string} path */
export const normalizeRepo = (path) => (isWindowsPath(path) ? normalizeWindows(path) : normalizePosix(path));

/** @param {string} a @param {string} b */
export const sameRepo = (a, b) => normalizeRepo(a).toLowerCase() === normalizeRepo(b).toLowerCase();

/** @param {Board} board @param {string} id */
export const findCard = (board, id) => {
  const found = board.cards.find((card) => card.id === id);
  if (!found) throw new BoardError("not_found", `沒有卡片 ${id}。用 \`node board.mjs show\` 看現有的卡片。`, { id });
  return found;
};

/** @param {Pick<Card, "id" | "title" | "repo" | "task">} card */
export const assertReady = (card) => {
  const missing = /** @type {const} */ (["title", "repo", "task"]).filter((field) => card[field].trim() === "");
  if (missing.length > 0) {
    throw new BoardError("not_ready", `卡片 ${card.id} 缺 ${missing.join("、")}，Ready 的卡要 title、repo、task 都有，開工時 task 就是第一則訊息。`, {
      id: card.id,
      missing,
    });
  }
};

/** @param {() => number} random @param {Set<string>} taken */
const newId = (random, taken) => {
  for (let attempt = 0; attempt < maxIdAttempts; attempt++) {
    const id = Math.floor(random() * 36 ** 3)
      .toString(36)
      .padStart(3, "0");
    if (!taken.has(id)) return id;
  }
  throw new BoardError("id_exhausted", `${maxIdAttempts} 次都產生重複的卡片 id，先跑 \`node board.mjs archive\` 清掉舊卡。`);
};

/** @param {Card[]} cards @param {CardState} state */
const nextOrder = (cards, state) =>
  cards.filter((card) => card.state === state).reduce((max, card) => Math.max(max, card.order + 1), 0);

/** @param {Board} board @param {NewCard} input @param {{ now: number, createdBy: string, random: () => number, reserved?: Iterable<string> }} context */
export const addCard = (board, input, context) => {
  if (input.title.trim() === "") throw new BoardError("invalid_input", "卡片要有 title。");
  if (input.repo.trim() === "") throw new BoardError("invalid_input", "卡片要有 repo（本機 repo 路徑）。");
  const state = input.ready ? "ready" : "inbox";
  const id = newId(context.random, new Set([...board.cards.map((card) => card.id), ...(context.reserved ?? [])]));
  /** @type {Card} */
  const card = {
    id,
    title: input.title.trim(),
    repo: normalizeRepo(input.repo),
    task: input.task ?? "",
    agent: input.agent ?? "claude",
    branch: null,
    kind: input.kind ?? "feat",
    order: nextOrder(board.cards, state),
    created_at: context.now,
    created_by: context.createdBy,
    state,
    claim: null,
    done_at: null,
  };
  if (state === "ready") assertReady(card);
  return { board: { ...board, cards: [...board.cards, card] }, card };
};

/** @param {Board} board @param {string} id @param {CardPatch} patch */
export const editCard = (board, id, patch) => {
  const rejected = Object.keys(patch).filter((key) => !editable.has(key));
  if (rejected.length > 0) {
    throw new BoardError("invalid_input", `不能改 ${rejected.join("、")}。能改的只有 ${[...editable].join("、")}；搬欄用 \`move\`。`, { id });
  }
  const current = findCard(board, id);
  const updated = { ...current, ...patch, ...(patch.repo === undefined ? {} : { repo: normalizeRepo(patch.repo) }) };
  if (updated.title.trim() === "") throw new BoardError("invalid_input", "卡片要有 title。", { id });
  if (updated.state === "ready") assertReady(updated);
  return { ...board, cards: board.cards.map((card) => (card.id === id ? updated : card)) };
};

/** @param {Board} board @param {string} id @param {CardState} state @param {{ before?: string }} options */
export const moveCard = (board, id, state, options) => {
  const moving = findCard(board, id);
  if (options.before !== undefined) findCard(board, options.before);
  if (state === "ready") assertReady(moving);
  const lane = board.cards
    .filter((card) => card.state === state && card.id !== id)
    .sort((a, b) => a.order - b.order);
  const index = options.before === undefined ? lane.length : lane.findIndex((card) => card.id === options.before);
  const placed = [...lane.slice(0, index < 0 ? lane.length : index), { ...moving, state }, ...lane.slice(index < 0 ? lane.length : index)];
  const orders = new Map(placed.map((card, order) => [card.id, order]));
  return {
    ...board,
    cards: board.cards.map((card) => {
      const order = orders.get(card.id);
      if (order === undefined) return card;
      return card.id === id ? { ...card, state, order } : { ...card, order };
    }),
  };
};

/** @param {Board} board @param {string} id */
export const removeCard = (board, id) => {
  findCard(board, id);
  return { ...board, cards: board.cards.filter((card) => card.id !== id) };
};

/** @param {Board} board @param {Card} updated */
export const replaceCard = (board, updated) => ({ ...board, cards: board.cards.map((card) => (card.id === updated.id ? updated : card)) });

/** @param {Board} board @param {Card} card */
export const branchFor = (board, card) => {
  const branch = `${card.kind}/${slugify(card.title, card.id)}`;
  const taken = board.cards.some((other) => other.id !== card.id && other.branch === branch);
  return taken ? `${branch}-${card.id}` : branch;
};
