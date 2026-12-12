/** @import { CardView, Flag } from "./types.js" */

/** @type {ReadonlySet<Flag>} */
const noticeFlags = new Set(["blocked", "done", "ci_failed"]);

/** @param {CardView[]} cards @param {string[]} sent @returns {{ due: { key: string, card: CardView }[], sent: string[] }} */
export const notices = (cards, sent) => {
  const current = cards.flatMap((card) => (card.flag !== null && noticeFlags.has(card.flag) ? [{ key: `${card.id}:${card.flag}`, card }] : []));
  const before = new Set(sent);
  return { due: current.filter((notice) => !before.has(notice.key)), sent: current.map((notice) => notice.key) };
};

/** @param {CardView[]} cards @param {string[]} settled @returns {{ due: string[], sent: string[] }} */
export const settles = (cards, settled) => {
  const current = cards
    .filter((card) => card.column === "done")
    .flatMap((card) => card.terminals.flatMap((terminal) => (terminal.tab === null ? [] : [{ key: `${card.id}:${terminal.tab}`, tab: terminal.tab }])));
  const before = new Set(settled);
  return { due: current.filter((item) => !before.has(item.key)).map((item) => item.tab), sent: current.map((item) => item.key) };
};
