import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { lastLine } from "../mod/core/screen.js";

/** @param {string} name */
const screen = (name) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");

test("lastLine：Claude Code 問問題時，回最後一段它說的話，不是狀態列或工具呼叫", () => {
  assert.equal(lastLine(screen("screen-question.txt")), "測試都過了，要不要順便把舊的 cache 一起刪掉？ 舊格式跟新的不相容。");
});

test("lastLine：最後一段話後面接工具呼叫，照樣回那段話", () => {
  assert.equal(lastLine(screen("screen-statement.txt")), "改好了，測試 165 個全過。");
});

test("lastLine：等權限確認時回選單上面那句問題", () => {
  assert.equal(lastLine(screen("screen-permission.txt")), "Do you want to proceed?");
});

test("lastLine：認不得的 agent 回最後一行有字的", () => {
  assert.equal(lastLine("$ codex\n> 要繼續嗎？ (y/n)  \n\n\n"), "> 要繼續嗎？ (y/n)");
  assert.equal(lastLine("\n  \n"), null);
});

test("lastLine：太長的截到 200 字", () => {
  assert.equal(lastLine("x".repeat(500))?.length, 200);
});
