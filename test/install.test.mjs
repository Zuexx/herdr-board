import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { rename as renameReal } from "node:fs/promises";
import { mock, test } from "node:test";
import { batcher, syncPaths } from "../tools/dev-sync.mjs";
import { install, preserved } from "../tools/install.mjs";

/** @param {string} root @returns {Record<string, string>} */
const snapshot = (root) => {
  /** @type {Record<string, string>} */
  const files = {};
  /** @param {string} folder */
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else files[relative(root, path).replaceAll("\\", "/")] = readFileSync(path, "utf8");
    }
  };
  walk(root);
  return files;
};

/** @param {string} root @param {Record<string, string>} files */
const writeTree = (root, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
};

/** @param {(paths: { source: string, target: string, parent: string }) => Promise<void> | void} body */
const inTemp = async (body) => {
  const parent = mkdtempSync(join(tmpdir(), "herdr-board-install-"));
  try {
    await body({ source: join(parent, "src"), target: join(parent, "mods", "herdr-board"), parent });
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
};

const sourceFiles = { "main.js": "main", "mod.json": "{}", "core/columns.js": "columns", "node/store.mjs": "store" };

test("install：目標跟 mod/ 一樣，app 寫的 jsconfig.json、gpui-kit.d.ts 留著，舊檔刪掉，不留暫存", async () => {
  await inTemp(async ({ source, target }) => {
    writeTree(source, sourceFiles);
    writeTree(target, { "jsconfig.json": "app jsconfig", "gpui-kit.d.ts": "app types", "old.js": "stale", "core/gone.js": "stale" });
    await install({ source, target });
    assert.deepEqual(snapshot(target), { ...sourceFiles, "jsconfig.json": "app jsconfig", "gpui-kit.d.ts": "app types" });
    assert.deepEqual(readdirSync(dirname(target)), ["herdr-board"]);
    assert.deepEqual(preserved, ["jsconfig.json", "gpui-kit.d.ts"]);
  });
});

test("install：目標不存在就建；重跑結果一樣", async () => {
  await inTemp(async ({ source, target }) => {
    writeTree(source, sourceFiles);
    await install({ source, target });
    const first = snapshot(target);
    assert.deepEqual(first, sourceFiles);
    writeTree(target, { "jsconfig.json": "app jsconfig" });
    await install({ source, target });
    await install({ source, target });
    assert.deepEqual(snapshot(target), { ...sourceFiles, "jsconfig.json": "app jsconfig" });
    assert.deepEqual(readdirSync(dirname(target)), ["herdr-board"]);
  });
});

test("install：上次中斷留下的暫存資料夾不影響結果", async () => {
  await inTemp(async ({ source, target }) => {
    writeTree(source, sourceFiles);
    writeTree(`${target}.installing`, { "junk.js": "junk" });
    writeTree(`${target}.old`, { "junk.js": "junk" });
    await install({ source, target });
    assert.deepEqual(snapshot(target), sourceFiles);
    assert.deepEqual(readdirSync(dirname(target)), ["herdr-board"]);
  });
});

test("install：上次在換名中途失敗（目標不見、只剩 .old）：從 .old 救回 app 寫的檔案", async () => {
  await inTemp(async ({ source, target }) => {
    writeTree(source, sourceFiles);
    writeTree(`${target}.old`, { "main.js": "previous", "jsconfig.json": "app jsconfig", "gpui-kit.d.ts": "app types" });
    await install({ source, target });
    assert.deepEqual(snapshot(target), { ...sourceFiles, "jsconfig.json": "app jsconfig", "gpui-kit.d.ts": "app types" });
    assert.deepEqual(readdirSync(dirname(target)), ["herdr-board"]);
  });
});

test("install：新版換不進去（EPERM）時把舊版搬回原位，再報錯", async () => {
  await inTemp(async ({ source, target }) => {
    writeTree(source, sourceFiles);
    writeTree(target, { "main.js": "previous", "jsconfig.json": "app jsconfig" });
    /** @param {string} from @param {string} to */
    const rename = async (from, to) => {
      if (from.endsWith(".installing")) throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
      await renameReal(from, to);
    };
    await assert.rejects(install({ source, target, rename, retryDelayMs: 1 }), /EPERM/);
    assert.deepEqual(snapshot(target), { "main.js": "previous", "jsconfig.json": "app jsconfig" });
  });
});

test("install：rename 偶發 EBUSY 時重試", async () => {
  await inTemp(async ({ source, target }) => {
    writeTree(source, sourceFiles);
    writeTree(target, { "main.js": "previous" });
    let failures = 2;
    /** @param {string} from @param {string} to */
    const rename = async (from, to) => {
      if (failures > 0) {
        failures--;
        throw Object.assign(new Error("EBUSY: resource busy"), { code: "EBUSY" });
      }
      await renameReal(from, to);
    };
    await install({ source, target, rename, retryDelayMs: 1 });
    assert.deepEqual(snapshot(target), sourceFiles);
  });
});

test("dev-sync：改過的檔案複製、刪掉的檔案刪掉、app 寫的檔案不碰", async () => {
  await inTemp(async ({ source, target }) => {
    writeTree(source, sourceFiles);
    writeTree(target, { ...sourceFiles, "jsconfig.json": "app jsconfig", "core/gone.js": "stale" });
    writeTree(source, { "core/columns.js": "columns v2", "node/new.mjs": "new" });
    await syncPaths({ source, target, paths: ["core/columns.js", "node/new.mjs", "core/gone.js", "jsconfig.json", "core"] });
    assert.deepEqual(snapshot(target), { ...sourceFiles, "core/columns.js": "columns v2", "node/new.mjs": "new", "jsconfig.json": "app jsconfig" });
  });
});

test("dev-sync：整個資料夾被刪就刪目標的那個資料夾", async () => {
  await inTemp(async ({ source, target }) => {
    writeTree(source, { "main.js": "main" });
    writeTree(target, { "main.js": "main", "node/store.mjs": "store" });
    await syncPaths({ source, target, paths: ["node"] });
    assert.equal(existsSync(join(target, "node")), false);
  });
});

test("dev-sync：200ms 內的變動合併成一批、同一個檔案只出現一次", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    /** @type {string[][]} */
    const batches = [];
    const add = batcher(200, (paths) => batches.push(paths));
    add("a.js");
    mock.timers.tick(150);
    add("b.js");
    add("a.js");
    mock.timers.tick(199);
    assert.deepEqual(batches, []);
    mock.timers.tick(1);
    assert.deepEqual(batches, [["a.js", "b.js"]]);
    add("c.js");
    mock.timers.tick(200);
    assert.deepEqual(batches, [["a.js", "b.js"], ["c.js"]]);
  } finally {
    mock.timers.reset();
  }
});
