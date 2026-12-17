import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { parseInvocation, placesFor } from "../mod/board.mjs";
import { BoardError } from "../mod/core/errors.js";

/** @param {string} code */
const isCode = (code) => (/** @type {unknown} */ error) => error instanceof BoardError && error.code === code;

test("parseInvocation：最前面的 --doc 拿掉，其他交給 parseCommand", () => {
  assert.deepEqual(parseInvocation(["--doc", "herdr-board-test-ui1", "show", "--json"]), {
    doc: "herdr-board-test-ui1",
    command: { command: "show", json: true },
  });
  assert.deepEqual(parseInvocation(["show"]), { doc: null, command: { command: "show", json: false } });
});

test("parseInvocation：--doc 名稱要能接上 -archive 還在 32 字元內", () => {
  assert.throws(() => parseInvocation(["--doc"]), isCode("usage"));
  assert.throws(() => parseInvocation(["--doc", "Herdr", "show"]), isCode("usage"));
  assert.throws(() => parseInvocation(["--doc", "a".repeat(25), "show"]), isCode("usage"));
  assert.equal(parseInvocation(["--doc", "a".repeat(24), "show"]).doc, "a".repeat(24));
});

test("placesFor：沒給 doc 用環境變數或預設；給了 doc，archive 和資料夾都跟著它", () => {
  const base = join("C:", "L");
  assert.deepEqual(placesFor({ LOCALAPPDATA: base }, null), {
    names: { board: "herdr-board", archive: "herdr-board-archive" },
    root: join(base, "herdr-board"),
  });
  assert.deepEqual(placesFor({ LOCALAPPDATA: base, HERDR_BOARD_DOC: "x", HERDR_BOARD_ARCHIVE_DOC: "y" }, null).names, { board: "x", archive: "y" });
  assert.deepEqual(placesFor({ LOCALAPPDATA: base, HERDR_BOARD_DOC: "x" }, "herdr-board-test-ui1"), {
    names: { board: "herdr-board-test-ui1", archive: "herdr-board-test-ui1-archive" },
    root: join(base, "herdr-board", "docs", "herdr-board-test-ui1"),
  });
});
