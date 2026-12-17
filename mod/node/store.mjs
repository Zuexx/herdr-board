import { appendFile, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** @import { Store } from "./deps.js" */

export const backupDays = 30;
const dayMs = 24 * 60 * 60 * 1000;

/** @param {number} at */
const day = (at) => new Date(at).toISOString().slice(0, 10);

/** @param {{ root: string, now: () => number }} options @returns {Store} */
export const fileStore = ({ root, now }) => ({
  backupDir: join(root, "backup"),
  event: async (record) => {
    const dir = join(root, "events");
    await mkdir(dir, { recursive: true });
    const at = now();
    await appendFile(join(dir, `board-${day(at)}.jsonl`), `${JSON.stringify({ received_at: new Date(at).toISOString(), ...record })}\n`);
  },
  backup: async (board) => {
    const dir = join(root, "backup");
    await mkdir(dir, { recursive: true });
    const at = now();
    const target = join(dir, `${day(at)}.json`);
    const temporary = `${target}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(board, null, 2)}\n`);
    await rename(temporary, target);
    const oldest = day(at - backupDays * dayMs);
    for (const name of await readdir(dir)) {
      const match = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(name);
      if (match?.[1] !== undefined && match[1] < oldest) await rm(join(dir, name), { force: true });
    }
  },
});
