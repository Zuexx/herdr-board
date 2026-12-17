import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/** @type {{ palette: { title: unknown, command: unknown, args: { mod?: unknown, props?: { part?: unknown } }, words?: unknown }[] }} */
const modJson = JSON.parse(readFileSync(new URL("../mod/mod.json", import.meta.url), "utf8"));

test("palette 每一項都是 herdr-app 收的格式，不然整項會被默默略過", () => {
  assert.ok(Array.isArray(modJson.palette) && modJson.palette.length > 0);
  for (const entry of modJson.palette) {
    assert.equal(typeof entry.title, "string");
    assert.equal(typeof entry.command, "string");
    assert.equal(typeof entry.args, "object");
    if ("words" in entry) assert.equal(typeof entry.words, "string", "words 要是一個字串（用空白分開），不能是陣列");
  }
});

test("palette 開的頁面用 page part", () => {
  const page = modJson.palette.find((entry) => entry.command === "tab.new");
  assert.equal(page?.args.mod, "herdr-board");
  assert.equal(page?.args.props?.part, "page");
});
