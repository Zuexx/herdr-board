import { claim } from "../../mod/commands.mjs";
import { connectCore } from "../../mod/node/core-client.mjs";
import { coreDoc, coreTerminals } from "../../mod/node/doc.mjs";
import { fileStore } from "../../mod/node/store.mjs";
import { fakeDeps } from "../fakes.mjs";

const [docName, actor, root, cardId, startAt] = process.argv.slice(2);
if (!docName || !actor || !root || !cardId || !startAt) throw new Error("usage: claim-child <doc> <actor> <root> <card> <start-at-ms>");
const pauseAfterFirstReadMs = 300;

const client = connectCore({ command: process.env.HC_BIN ?? "hc" });
const { deps } = fakeDeps({
  doc: coreDoc(client),
  store: fileStore({ root, now: Date.now }),
  now: Date.now,
  actor,
  names: { board: docName, archive: `${docName}-archive` },
});
deps.app.terminals = coreTerminals(client);
const read = deps.doc.get;
let reads = 0;
deps.doc.get = async (name) => {
  const result = await read(name);
  if (reads++ === 0) await new Promise((resolve) => setTimeout(resolve, pauseAfterFirstReadMs));
  return result;
};
await deps.doc.get(docName);
reads = 0;
await new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(startAt) - Date.now())));

try {
  const { card } = await claim(deps, cardId);
  process.stdout.write(JSON.stringify({ ok: true, by: card.claim?.by }));
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: /** @type {{ code?: string, kind?: string }} */ (error).code ?? /** @type {{ kind?: string }} */ (error).kind }));
} finally {
  client.close();
}
