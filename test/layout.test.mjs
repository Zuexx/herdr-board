import assert from "node:assert/strict";
import { test } from "node:test";
import { patchLayout } from "../tools/layout.mjs";

/** @typedef {{ id?: string, children?: LayoutNode[], content?: { props?: unknown } }} LayoutNode */

const main = () => ({
  id: "root",
  type: "row",
  children: [
    {
      id: "sidebar",
      type: "column",
      children: [
        { id: "spaces", type: "block", content: { mod: "sheet-side", props: { part: "spaces" } } },
        { id: "agents", type: "block", size: { weight: 1 }, content: { mod: "sheet-side", props: { part: "agents" } } },
      ],
    },
  ],
});

test("patchLayout：agents 區塊換成看板側欄，其他不動，原本的樹不改", () => {
  const original = main();
  const patched = patchLayout(original, { doc: null });
  const sidebar = /** @type {LayoutNode} */ (patched).children?.[0]?.children;
  assert.deepEqual(sidebar?.[1], { id: "agents", type: "block", size: { weight: 1 }, content: { mod: "herdr-board", props: { part: "side" } } });
  assert.deepEqual(sidebar?.[0], main().children[0]?.children[0]);
  assert.deepEqual(original, main());
});

test("patchLayout：給 doc 就帶進 props", () => {
  const patched = /** @type {LayoutNode} */ (patchLayout(main(), { doc: "herdr-board-test-ui1" }));
  assert.deepEqual(patched.children?.[0]?.children?.[1]?.content?.props, { part: "side", doc: "herdr-board-test-ui1" });
});

test("patchLayout：找不到 agents 區塊就停，說清楚", () => {
  assert.throws(() => patchLayout({ id: "root", type: "row", children: [] }, { doc: null }), /agents/);
});
