import { BoardError } from "./errors.js";

/** @import { AgentStatus, CardTerminal } from "./types.js" */

const statuses = new Set(["working", "blocked", "done", "idle"]);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @param {unknown} value */
const numberOrNull = (value) => (typeof value === "number" ? value : null);

/** @param {unknown} raw @returns {CardTerminal} */
const toCardTerminal = (raw) => {
  if (!isObject(raw) || typeof raw.address !== "string") {
    throw new BoardError("invalid_terminal", `herdr-core 的 terminal 紀錄沒有 address：${JSON.stringify(raw)}。hc 的輸出格式可能改了，對照 \`hc schema\` 的 terminal.list。`);
  }
  const labels = isObject(raw.labels) ? raw.labels : {};
  const state = isObject(raw.status) ? raw.status.state : raw.status;
  return {
    terminal: raw.address,
    tab: typeof labels["herdr.tab"] === "string" ? labels["herdr.tab"] : null,
    status: typeof state === "string" && statuses.has(state) ? /** @type {AgentStatus} */ (state) : null,
    since: numberOrNull(raw.status_ms),
    alive: raw.state === "live",
    finished_at: numberOrNull(raw.finished_ms),
    last_line: null,
  };
};

/** @param {string} cardId @param {unknown[]} rawTerminals */
export const cardTerminals = (cardId, rawTerminals) =>
  rawTerminals.filter((raw) => isObject(raw) && isObject(raw.labels) && raw.labels.card === cardId).map(toCardTerminal);

/** @param {string} address @param {unknown[]} rawTerminals @returns {CardTerminal | null} */
export const findTerminal = (address, rawTerminals) => {
  const raw = rawTerminals.find((candidate) => isObject(candidate) && candidate.address === address);
  return raw === undefined ? null : toCardTerminal(raw);
};

/** @param {unknown[]} rawTerminals @returns {string[]} */
export const labeledCardIds = (rawTerminals) =>
  rawTerminals.flatMap((raw) => (isObject(raw) && isObject(raw.labels) && typeof raw.labels.card === "string" ? [raw.labels.card] : []));
