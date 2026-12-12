import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

const tool = join(import.meta.dirname, "..", "tools", "sync-types.mjs");
/** @type {string} */
let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "herdr-board-sync-types-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** @param {string} dir @param {Record<string, string>} files */
const writeAll = (dir, files) => {
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
};

/** @param {string[]} args */
const run = (args) => spawnSync(process.execPath, [tool, ...args], { encoding: "utf8" });

test("沒有 herdr-app 時 skip，exit 0", () => {
  const result = run(["--check", "--from", join(root, "missing"), "--to", join(root, "types")]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /skip/);
});

test("內容相同（只差換行）時通過", () => {
  writeAll(join(root, "app"), { "herdr.d.ts": "a\r\nb\r\n", "gpui-kit.d.ts": "c\n" });
  writeAll(join(root, "types"), { "herdr.d.ts": "a\nb\n", "gpui-kit.d.ts": "c\n" });
  assert.equal(run(["--check", "--from", join(root, "app"), "--to", join(root, "types")]).status, 0);
});

test("內容不同時失敗並說怎麼修", () => {
  writeAll(join(root, "app"), { "herdr.d.ts": "new\n", "gpui-kit.d.ts": "c\n" });
  writeAll(join(root, "types"), { "herdr.d.ts": "old\n", "gpui-kit.d.ts": "c\n" });
  const result = run(["--check", "--from", join(root, "app"), "--to", join(root, "types")]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /herdr\.d\.ts/);
  assert.match(result.stderr, /node tools\/sync-types\.mjs/);
});

test("不帶 --check 時複製並轉成 LF，之後 --check 通過", () => {
  writeAll(join(root, "app"), { "herdr.d.ts": "a\r\nb\r\n", "gpui-kit.d.ts": "c\n" });
  assert.equal(run(["--from", join(root, "app"), "--to", join(root, "types")]).status, 0);
  assert.equal(readFileSync(join(root, "types", "herdr.d.ts"), "utf8"), "a\nb\n");
  assert.equal(run(["--check", "--from", join(root, "app"), "--to", join(root, "types")]).status, 0);
});
