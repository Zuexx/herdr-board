import { columnOf } from "./columns.js";
import { cardTerminals } from "./terminals.js";

/** @import { BoardView, CardView, Column } from "./types.js" */

/** @type {Column[]} */
export const columnOrder = ["inbox", "ready", "running", "needs_human", "review", "done"];

/** @type {Column[]} */
const sideOrder = ["needs_human", "running", "review", "ready"];

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @param {string} stdout @returns {BoardView} */
export const parseShown = (stdout) => {
  /** @type {unknown} */
  let value;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new Error(`show --json 印的不是 JSON：${stdout.slice(0, 200)}`);
  }
  if (!isObject(value) || !Array.isArray(value.cards) || !Array.isArray(value.warnings) || typeof value.backup_dir !== "string") {
    throw new Error(`show --json 少了 cards、warnings 或 backup_dir：${stdout.slice(0, 200)}。mod 和 board.mjs 的版本可能對不上，重新安裝。`);
  }
  return /** @type {BoardView} */ (/** @type {unknown} */ (value));
};

/** @param {CardView[]} shown @param {unknown[]} rawTerminals @param {number} now @returns {CardView[]} */
export const liveCards = (shown, rawTerminals, now) =>
  shown.map((card) => {
    const terminals = cardTerminals(card.id, rawTerminals);
    const placement = columnOf(card, { terminals, pr: card.pr === "unknown" ? null : card.pr, now });
    return { ...card, ...placement, terminals };
  });

/** @param {CardView} a @param {CardView} b */
const byUrgency = (a, b) => Number(b.flag === "blocked") - Number(a.flag === "blocked") || a.order - b.order;

/** @param {CardView[]} cards @param {Column} column */
const inColumn = (cards, column) => cards.filter((card) => card.column === column).sort(byUrgency);

/** @param {CardView[]} cards */
export const sideGroups = (cards) => ({
  groups: sideOrder.map((column) => ({ column, cards: inColumn(cards, column) })).filter((group) => group.cards.length > 0),
  counts: { inbox: inColumn(cards, "inbox").length, done: inColumn(cards, "done").length },
});

/** @param {CardView[]} cards */
export const pageColumns = (cards) => columnOrder.map((column) => ({ column, cards: inColumn(cards, column) }));

/** @param {number} ms */
export const age = (ms) => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
};

/** @param {string} url */
export const prNumber = (url) => /\/pull\/(\d+)/.exec(url)?.[1] ?? null;

/** @param {CardView} card @param {number} now */
const sinceStatus = (card, now) => {
  const times = card.terminals.flatMap((terminal) => (terminal.alive && terminal.since !== null ? [terminal.since] : []));
  return times.length === 0 ? "" : ` ${age(now - Math.max(...times))}`;
};

/** @param {CardView} card @param {number} now */
export const statusLine = (card, now) => {
  const pr = card.pr === null || card.pr === "unknown" ? null : card.pr;
  const tag = pr === null ? "" : `#${prNumber(pr.url) ?? "?"} `;
  switch (card.flag) {
    case "blocked":
      return `等你${sinceStatus(card, now)}`;
    case "done":
      return `做完了${sinceStatus(card, now)}`;
    case "ci_failed":
      return `${tag}CI 失敗`;
    case "idle":
      return `閒著${sinceStatus(card, now) || (card.claim === null ? "" : ` ${age(now - card.claim.at)}`)}`;
    case "terminal_missing":
      return "terminal 不見了";
    case "lease_expired":
      return "租約過期";
    case null:
      break;
  }
  if (card.column === "running" && card.claim !== null) return `領了 ${age(now - card.claim.at)}`;
  if (pr === null) return "";
  if (pr.state === "merged") return `${tag}已合併`;
  if (pr.checks === "pending") return `${tag}CI 跑中`;
  if (pr.review === "approved") return `${tag}已核准`;
  if (pr.review === "changes") return `${tag}要改`;
  return `${tag}等 review`;
};
