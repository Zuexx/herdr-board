/** @import { Card, CardTerminal } from "./types.js" */

export const leaseMs = 10 * 60 * 1000;

/** @param {Card} card @param {CardTerminal[]} terminals @param {number} now @returns {"free" | "held" | "grace" | "expired"} */
export const claimStatus = (card, terminals, now) => {
  if (card.claim === null) return "free";
  if (terminals.some((terminal) => terminal.alive)) return "held";
  const goneAt = terminals.reduce((latest, terminal) => Math.max(latest, terminal.finished_at ?? 0), card.claim.at);
  return now - goneAt >= leaseMs ? "expired" : "grace";
};
