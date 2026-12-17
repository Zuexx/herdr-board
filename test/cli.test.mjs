import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { actorFrom, parseCommand, run } from "../mod/board.mjs";
import { BoardError } from "../mod/core/errors.js";
import { readPrograms } from "../mod/node/programs.mjs";
import { board, card, fakeDeps, fakeDoc } from "./fakes.mjs";

/** @param {string} code */
const isCode = (code) => (/** @type {unknown} */ error) => error instanceof BoardError && error.code === code;

test("parseCommand：add 的旗標", () => {
  assert.deepEqual(parseCommand(["add", "--repo", ".", "--title", "修 lint", "--task", "做", "--kind", "fix", "--ready"]), {
    command: "add",
    input: { repo: ".", title: "修 lint", task: "做", kind: "fix", ready: true },
  });
});

test("parseCommand：edit 只放有給的欄位", () => {
  assert.deepEqual(parseCommand(["edit", "c7f", "--task", "新"]), { command: "edit", id: "c7f", patch: { task: "新" } });
});

test("parseCommand：move 和 rm", () => {
  assert.deepEqual(parseCommand(["move", "c7f", "ready", "--before", "aaa"]), { command: "move", id: "c7f", state: "ready", before: "aaa" });
  assert.deepEqual(parseCommand(["rm", "c7f", "--force"]), { command: "rm", id: "c7f", force: true });
});

test("parseCommand：show", () => {
  assert.deepEqual(parseCommand(["show"]), { command: "show", json: false });
  assert.deepEqual(parseCommand(["show", "--json"]), { command: "show", json: true });
});

test("parseCommand：start 和 next", () => {
  assert.deepEqual(parseCommand(["start", "c7f"]), { command: "start", id: "c7f" });
  assert.deepEqual(parseCommand(["next", "--repo", "."]), { command: "next", repo: "." });
  assert.throws(() => parseCommand(["next"]), isCode("usage"));
  assert.throws(() => parseCommand(["start"]), isCode("usage"));
  assert.deepEqual(parseCommand(["archive"]), { command: "archive" });
});

test("parseCommand：錯誤都是 usage 並說怎麼用", () => {
  for (const argv of [[], ["fly"], ["add", "--title", "x"], ["move", "c7f", "done"], ["add", "--repo", ".", "--title", "x", "--kind", "chore"], ["edit"], ["rm", "a", "--bogus"]]) {
    assert.throws(() => parseCommand(argv), isCode("usage"), JSON.stringify(argv));
  }
});

test("actorFrom：有 HC_TERMINAL_ID 用它，否則 user", () => {
  assert.equal(actorFrom({ HC_TERMINAL_ID: "t42" }), "t42");
  assert.equal(actorFrom({}), "user");
  assert.equal(actorFrom({ HC_TERMINAL_ID: "" }), "user");
});

test("run：把指令接到 commands 並回 JSON", async () => {
  const doc = fakeDoc();
  doc.put("herdr-board", board([card({ id: "aaa" })]));
  const { deps } = fakeDeps({ doc: doc.api });
  const result = await run(parseCommand(["rm", "aaa"]), deps);
  assert.deepEqual(result, { removed: "aaa" });
});

test("readPrograms：讀 run，列出 key，不認識的 agent 回錯", async () => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-board-programs-"));
  try {
    const file = join(dir, "programs.json");
    writeFileSync(file, JSON.stringify({ programs: { claude: { run: ["cswitch", "run", "--"] }, other: { name: "x", run: ["o"] } } }));
    const programs = readPrograms(file);
    assert.deepEqual(await programs.keys(), ["claude", "other"]);
    assert.deepEqual(await programs.argv("claude"), ["cswitch", "run", "--"]);
    await assert.rejects(programs.argv("gpt"), isCode("unknown_agent"));
    writeFileSync(file, JSON.stringify({ programs: { claude: { run: "cswitch" } } }));
    await assert.rejects(readPrograms(file).keys(), isCode("invalid_programs"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readPrograms：跟 herdr-app 一樣，programs.json 只覆蓋內建的 claude；沒有檔案、沒有 run 的項目都照內建", async () => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-board-programs-"));
  try {
    const missing = readPrograms(join(dir, "missing.json"));
    assert.deepEqual(await missing.keys(), ["claude"]);
    assert.deepEqual(await missing.argv("claude"), ["claude"]);
    const file = join(dir, "programs.json");
    writeFileSync(file, JSON.stringify({ programs: { lazygit: { name: "Git", tile: "#f05032" }, "claude-alt": { run: ["alt"] } } }));
    assert.deepEqual(await readPrograms(file).keys(), ["claude", "claude-alt"]);
    assert.deepEqual(await readPrograms(file).argv("claude"), ["claude"]);
    writeFileSync(file, "{ not json");
    await assert.rejects(readPrograms(file).keys(), isCode("invalid_programs"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI：錯誤印 {error, hint} 到 stderr、exit 1，stdout 空", () => {
  const result = spawnSync(process.execPath, [join(import.meta.dirname, "..", "mod", "board.mjs"), "fly"], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  const error = JSON.parse(result.stderr);
  assert.equal(error.error, "usage");
  assert.match(error.hint, /board\.mjs/);
});

test("parseCommand：archive 可以指定一張卡", () => {
  assert.deepEqual(parseCommand(["archive", "c7f"]), { command: "archive", id: "c7f" });
  assert.throws(() => parseCommand(["archive", "a", "b"]), isCode("usage"));
});
