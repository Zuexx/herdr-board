import assert from "node:assert/strict";
import { test } from "node:test";
import { dataDir } from "../mod/node/data-dir.mjs";

test("dataDir：Windows 用 %LOCALAPPDATA%\\herdr-board，沒設就用 home 底下的 AppData\\Local", () => {
  assert.equal(dataDir({ platform: "win32", env: { LOCALAPPDATA: "C:\\Users\\z\\AppData\\Local" }, home: "C:\\Users\\z" }), "C:\\Users\\z\\AppData\\Local\\herdr-board");
  assert.equal(dataDir({ platform: "win32", env: {}, home: "C:\\Users\\z" }), "C:\\Users\\z\\AppData\\Local\\herdr-board");
});

test("dataDir：Mac 用 ~/Library/Application Support/herdr-board，有 XDG_STATE_HOME 就用它", () => {
  assert.equal(dataDir({ platform: "darwin", env: {}, home: "/Users/z" }), "/Users/z/Library/Application Support/herdr-board");
  assert.equal(dataDir({ platform: "darwin", env: { XDG_STATE_HOME: "/Users/z/.state" }, home: "/Users/z" }), "/Users/z/.state/herdr-board");
});

test("dataDir：Mac 上設了 LOCALAPPDATA 也不理它", () => {
  assert.equal(dataDir({ platform: "darwin", env: { LOCALAPPDATA: "/x" }, home: "/Users/z" }), "/Users/z/Library/Application Support/herdr-board");
});
