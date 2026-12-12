import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connectCore } from "../mod/node/core-client.mjs";
import { coreDoc } from "../mod/node/doc.mjs";
import { board, card } from "./fakes.mjs";

const hc = process.env.HC_BIN ?? "hc";
const hasHc = spawnSync(hc, ["--version"], { encoding: "utf8" }).status === 0;
const child = join(import.meta.dirname, "fixtures", "claim-child.mjs");

/** @param {string[]} args @returns {Promise<{ ok: boolean, by?: string, error?: string }>} */
const runChild = (args) =>
  new Promise((resolve, reject) => {
    const running = spawn(process.execPath, [child, ...args], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    running.stdout.setEncoding("utf8");
    running.stdout.on("data", (chunk) => {
      out += chunk;
    });
    running.on("error", reject);
    running.on("close", () => {
      try {
        resolve(JSON.parse(out));
      } catch (error) {
        reject(new Error(`child output: ${out}`, { cause: error }));
      }
    });
  });

test("兩個行程同時認領同一張卡，只有一個成功（真的 hc connect）", { skip: hasHc ? false : "沒有 hc：這條只在裝了 herdr-core 的機器上跑" }, async () => {
  const name = `herdr-board-test-${(Date.now() * 100 + (process.pid % 100)).toString(36)}`;
  const root = mkdtempSync(join(tmpdir(), "herdr-board-claim-"));
  const client = connectCore({ command: hc });
  const doc = coreDoc(client);
  try {
    await doc.set(name, board([card({ id: "itest" })]), 0);
    const startAt = String(Date.now() + 1500);
    const results = await Promise.all([runChild([name, "proc-a", root, "itest", startAt]), runChild([name, "proc-b", root, "itest", startAt])]);
    assert.equal(results.filter((result) => result.ok).length, 1, JSON.stringify(results));
    assert.deepEqual(
      results.filter((result) => !result.ok).map((result) => result.error),
      ["already_claimed"],
    );
    const winner = results.find((result) => result.ok)?.by;
    const stored = await doc.get(name);
    assert.equal(/** @type {{ cards: { claim: { by: string } }[] }} */ (stored.value).cards[0]?.claim.by, winner);
    const events = readdirSync(join(root, "events")).flatMap((file) =>
      readFileSync(join(root, "events", file), "utf8").trim().split("\n").map((line) => JSON.parse(line).kind),
    );
    assert.equal(events.filter((kind) => kind === "claim").length, 1);
    assert.ok(events.includes("conflict"), `兩個行程應該真的撞到版本衝突：${events.join(",")}`);
  } finally {
    try {
      const { version } = await doc.get(name);
      await doc.set(name, null, version);
    } finally {
      client.close();
      rmSync(root, { recursive: true, force: true });
    }
  }
});
