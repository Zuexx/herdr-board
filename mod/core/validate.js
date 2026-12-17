import { BoardError } from "./errors.js";

/** @import { Board, Card } from "./types.js" */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @param {unknown} value */
const isString = (value) => typeof value === "string";
/** @param {unknown} value */
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
/** @param {unknown} value */
const isStringOrNull = (value) => value === null || isString(value);
/** @param {unknown} value */
const isNumberOrNull = (value) => value === null || isNumber(value);
/** @param {unknown} value */
const isClaim = (value) =>
  value === null || (isObject(value) && isString(value.by) && isNumber(value.at) && isStringOrNull(value.terminal));

/** @type {Record<keyof Card, (value: unknown) => boolean>} */
const cardFields = {
  id: (value) => isString(value) && /^[0-9a-z]{3,}$/.test(value),
  title: isString,
  repo: isString,
  task: isString,
  agent: isString,
  branch: isStringOrNull,
  kind: (value) => value === "feat" || value === "fix",
  order: isNumber,
  created_at: isNumber,
  created_by: isString,
  state: (value) => value === "inbox" || value === "ready",
  claim: isClaim,
  done_at: isNumberOrNull,
};

/** @param {string} hint */
const invalid = (hint) =>
  new BoardError("invalid_board", `${hint}。看板 doc 不會自動修：用 \`hc connect\` 的 doc.get 看內容，或從 herdr-board 資料夾的 backup 還原（Windows：%LOCALAPPDATA%\\herdr-board\\backup；Mac：~/Library/Application Support/herdr-board/backup）。`);

/** @param {unknown} value @returns {Board} */
export const parseBoard = (value) => {
  if (value === null) return { schema: 1, cards: [] };
  if (!isObject(value)) throw invalid("看板不是物件");
  if (value.schema !== 1) throw invalid(`看板 schema 是 ${JSON.stringify(value.schema)}，這版只認得 1`);
  if (!Array.isArray(value.cards)) throw invalid("看板的 cards 不是陣列");
  const seen = new Set();
  value.cards.forEach((entry, index) => {
    const label = isObject(entry) && isString(entry.id) ? `卡片 ${entry.id}` : `第 ${index} 張卡片`;
    if (!isObject(entry)) throw invalid(`${label} 不是物件`);
    for (const [field, valid] of Object.entries(cardFields)) {
      if (!(field in entry)) throw invalid(`${label} 缺欄位 ${field}`);
      if (!valid(entry[field])) throw invalid(`${label} 的 ${field} 不合法：${JSON.stringify(entry[field])}`);
    }
    if (seen.has(entry.id)) throw invalid(`${label} 的 id 重複`);
    seen.add(entry.id);
  });
  /** @type {Card[]} */
  const cards = value.cards;
  return { schema: 1, cards };
};
