import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backupDays, fileStore } from "../mod/node/store.mjs";
import { board, card } from "./fakes.mjs";

const dayMs = 24 * 60 * 60 * 1000;
const noon = Date.parse("2026-12-12T12:00:00Z");

/** @param {(root: string) => Promise<void>} body */
const inTemp = async (body) => {
  const root = mkdtempSync(join(tmpdir(), "herdr-board-store-"));
  try {
    await body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test("backup：一天一份，同一天覆蓋，不留暫存檔", async () => {
  await inTemp(async (root) => {
    let now = noon;
    const store = fileStore({ root, now: () => now });
    await store.backup(board([card({ id: "aaa" })]));
    now += 60_000;
    await store.backup(board([card({ id: "bbb" })]));
    assert.deepEqual(readdirSync(join(root, "backup")), ["2026-12-12.json"]);
    assert.equal(store.backupDir, join(root, "backup"), "mod 監看的資料夾要跟寫入的一樣");
    assert.equal(JSON.parse(readFileSync(join(root, "backup", "2026-12-12.json"), "utf8")).cards[0].id, "bbb");
  });
});

test(`backup：刪掉 ${backupDays} 天前的，剛好 ${backupDays} 天的留著，別的檔案不碰`, async () => {
  await inTemp(async (root) => {
    const store = fileStore({ root, now: () => noon });
    await store.backup(board([]));
    const day = (/** @type {number} */ offset) => new Date(noon - offset * dayMs).toISOString().slice(0, 10);
    for (const name of [`${day(backupDays)}.json`, `${day(backupDays + 1)}.json`, `${day(200)}.json`, "notes.txt"]) {
      writeFileSync(join(root, "backup", name), "{}");
    }
    await store.backup(board([]));
    assert.deepEqual(readdirSync(join(root, "backup")).sort(), [`${day(backupDays)}.json`, "2026-12-12.json", "notes.txt"].sort());
  });
});

test("event：依 UTC 日期分檔，一行一筆", async () => {
  await inTemp(async (root) => {
    let now = Date.parse("2026-12-12T23:59:59Z");
    const store = fileStore({ root, now: () => now });
    await store.event({ kind: "claim", card: "aaa", at: 1 });
    now += 2000;
    await store.event({ kind: "conflict", at: 2 });
    assert.deepEqual(readdirSync(join(root, "events")).sort(), ["board-2026-12-12.jsonl", "board-2026-12-13.jsonl"]);
    const first = JSON.parse(readFileSync(join(root, "events", "board-2026-12-12.jsonl"), "utf8"));
    assert.deepEqual(first, { received_at: "2026-12-12T23:59:59.000Z", kind: "claim", card: "aaa", at: 1 });
  });
});
