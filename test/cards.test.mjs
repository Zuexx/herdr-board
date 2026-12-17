import assert from "node:assert/strict";
import { test } from "node:test";
import { addCard, editCard, emptyBoard, moveCard, normalizeRepo, removeCard } from "../mod/core/cards.js";
import { BoardError } from "../mod/core/errors.js";
import { slugify } from "../mod/core/slug.js";
import { parseBoard } from "../mod/core/validate.js";

/** @import { Board, Card } from "../mod/core/types.js" */

/** @param {number[]} values */
const sequence = (values) => {
  let index = 0;
  return () => values[index++ % values.length] ?? 0;
};

const context = { now: 1_000, createdBy: "user", random: sequence([0.1, 0.2, 0.3, 0.4, 0.5]) };

/** @param {Partial<Card>} fields @returns {Card} */
const card = (fields) => ({
  id: "abc",
  title: "t",
  repo: "D:\\r",
  task: "do it",
  agent: "claude",
  branch: null,
  kind: "feat",
  order: 0,
  created_at: 0,
  created_by: "user",
  state: "ready",
  claim: null,
  done_at: null,
  ...fields,
});

/** @param {() => unknown} fn @param {string} code */
const throwsCode = (fn, code) =>
  assert.throws(fn, (error) => error instanceof BoardError && error.code === code);

test("parseBoard(null) 是空看板", () => {
  assert.deepEqual(parseBoard(null), emptyBoard());
});

test("parseBoard 接受合法看板", () => {
  const board = { schema: 1, cards: [card({}), card({ id: "def", claim: { by: "t1", at: 5, terminal: null } })] };
  assert.deepEqual(parseBoard(structuredClone(board)), board);
});

test("parseBoard：schema 不對", () => {
  assert.throws(() => parseBoard({ schema: 2, cards: [] }), (error) => error instanceof BoardError && error.code === "invalid_board" && /schema/.test(error.hint));
});

test("parseBoard：錯誤指出卡片 id 和欄位", () => {
  for (const [fields, field] of /** @type {const} */ ([
    [{ title: 3 }, "title"],
    [{ state: "running" }, "state"],
    [{ kind: "chore" }, "kind"],
    [{ claim: { by: "x" } }, "claim"],
    [{ order: Number.NaN }, "order"],
    [{ branch: 1 }, "branch"],
  ])) {
    const value = { schema: 1, cards: [{ ...card({}), ...fields }] };
    assert.throws(
      () => parseBoard(value),
      (error) => error instanceof BoardError && error.code === "invalid_board" && error.hint.includes("abc") && error.hint.includes(field),
      field,
    );
  }
});

test("parseBoard：缺欄位、重複 id", () => {
  const { task: _task, ...missing } = card({});
  throwsCode(() => parseBoard({ schema: 1, cards: [missing] }), "invalid_board");
  throwsCode(() => parseBoard({ schema: 1, cards: [card({}), card({})] }), "invalid_board");
});

test("addCard 沒 ready 進 inbox，排在最後，帶 created_by", () => {
  const start = { schema: /** @type {const} */ (1), cards: [card({ id: "aaa", state: "inbox", order: 4 })] };
  const { board, card: added } = addCard(start, { title: "新卡", repo: "d:/labs/x/" }, { ...context, createdBy: "t9" });
  assert.equal(added.state, "inbox");
  assert.equal(added.order, 5);
  assert.equal(added.created_by, "t9");
  assert.equal(added.created_at, 1_000);
  assert.equal(added.repo, "D:\\labs\\x");
  assert.equal(added.agent, "claude");
  assert.equal(added.kind, "feat");
  assert.match(added.id, /^[0-9a-z]{3}$/);
  assert.equal(board.cards.length, 2);
  assert.equal(start.cards.length, 1);
});

test("addCard 產生不重複 id", () => {
  const collide = sequence([0.5, 0.5, 0.25]);
  const first = addCard(emptyBoard(), { title: "a", repo: "D:\\r" }, { ...context, random: collide });
  const second = addCard(first.board, { title: "b", repo: "D:\\r" }, { ...context, random: collide });
  assert.notEqual(first.card.id, second.card.id);
});

test("addCard --ready 要 title、repo、task 都有", () => {
  throwsCode(() => addCard(emptyBoard(), { title: "a", repo: "D:\\r", ready: true }, context), "not_ready");
  const { card: added } = addCard(emptyBoard(), { title: "a", repo: "D:\\r", task: "x", ready: true }, context);
  assert.equal(added.state, "ready");
});

test("addCard 空 title 不行", () => {
  throwsCode(() => addCard(emptyBoard(), { title: "  ", repo: "D:\\r" }, context), "invalid_input");
});

test("moveCard 改 state、排到最後或指定卡之前", () => {
  /** @type {Board} */
  const start = {
    schema: 1,
    cards: [card({ id: "aaa", order: 0 }), card({ id: "bbb", order: 1 }), card({ id: "ccc", state: "inbox", order: 0 })],
  };
  const toEnd = moveCard(start, "ccc", "ready", {});
  assert.deepEqual(readyOrder(toEnd), ["aaa", "bbb", "ccc"]);
  const before = moveCard(start, "ccc", "ready", { before: "aaa" });
  assert.deepEqual(readyOrder(before), ["ccc", "aaa", "bbb"]);
  const reorder = moveCard(start, "bbb", "ready", { before: "aaa" });
  assert.deepEqual(readyOrder(reorder), ["bbb", "aaa"]);
});

test("moveCard 到 ready 要檢查", () => {
  const start = { schema: /** @type {const} */ (1), cards: [card({ id: "ccc", state: "inbox", task: "" })] };
  throwsCode(() => moveCard(start, "ccc", "ready", {}), "not_ready");
  throwsCode(() => moveCard(start, "zzz", "ready", {}), "not_found");
  throwsCode(() => moveCard(start, "ccc", "inbox", { before: "zzz" }), "not_found");
});

test("editCard 改允許的欄位，不准改 id、claim、created_*", () => {
  const start = { schema: /** @type {const} */ (1), cards: [card({})] };
  const edited = editCard(start, "abc", { title: "新", repo: "d:/x/" });
  assert.equal(edited.cards[0]?.title, "新");
  assert.equal(edited.cards[0]?.repo, "D:\\x");
  for (const key of ["id", "claim", "created_at", "created_by", "state", "order", "branch", "done_at"]) {
    throwsCode(() => editCard(start, "abc", /** @type {never} */ ({ [key]: "x" })), "invalid_input");
  }
});

test("editCard 不能讓 ready 卡變成不完整", () => {
  const start = { schema: /** @type {const} */ (1), cards: [card({})] };
  throwsCode(() => editCard(start, "abc", { task: "" }), "not_ready");
});

test("removeCard", () => {
  const start = { schema: /** @type {const} */ (1), cards: [card({})] };
  assert.deepEqual(removeCard(start, "abc").cards, []);
  throwsCode(() => removeCard(start, "zzz"), "not_found");
});

test("normalizeRepo", () => {
  assert.equal(normalizeRepo("d:/Labs/ai-projects/"), "D:\\Labs\\ai-projects");
  assert.equal(normalizeRepo("D:\\"), "D:\\");
  assert.equal(normalizeRepo("C:/"), "C:\\");
  assert.equal(normalizeRepo("\\\\server/share/"), "\\\\server\\share");
});

test("normalizeRepo：posix 路徑只去掉結尾斜線，不換成反斜線", () => {
  assert.equal(normalizeRepo("/Users/z/ai-projects/"), "/Users/z/ai-projects");
  assert.equal(normalizeRepo("/Users/z/ai-projects"), "/Users/z/ai-projects");
  assert.equal(normalizeRepo("/"), "/");
});

test("slugify 只留 [a-z0-9-]，全被去掉時退回 id", () => {
  assert.equal(slugify("修 Windows 上的 lint", "c7f"), "windows-lint");
  assert.equal(slugify("Café déjà vu!!", "c7f"), "cafe-deja-vu");
  assert.equal(slugify("全部中文", "c7f"), "c7f");
  assert.match(slugify("a".repeat(100), "c7f"), /^a{40}$/);
  assert.match(slugify(`${"a".repeat(39)} b`, "c7f"), /^a{39}$/);
});

/** @param {Board} board */
function readyOrder(board) {
  return board.cards.filter((c) => c.state === "ready").sort((a, b) => a.order - b.order).map((c) => c.id);
}
