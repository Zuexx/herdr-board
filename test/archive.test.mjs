import assert from "node:assert/strict";
import { test } from "node:test";
import { archive, archiveAfterMs, show } from "../mod/commands.mjs";
import { board, card, fakeDeps, fakeDoc, now } from "./fakes.mjs";

/** @import { Board, Card, PullRequest } from "../mod/core/types.js" */

/** @param {number} mergedAt @returns {PullRequest} */
const merged = (mergedAt) => ({ state: "merged", checks: "pass", review: "approved", url: "u", merged_at: mergedAt });

/** @param {Card[]} cards @param {Record<string, PullRequest | null>} [prs] */
const setup = (cards, prs = {}) => {
  const doc = fakeDoc();
  doc.put("herdr-board", board(cards));
  const fake = fakeDeps({ doc: doc.api, prs });
  const main = () => /** @type {Board} */ (doc.value("herdr-board"));
  const archived = () => /** @type {Board | null} */ (doc.value("herdr-board-archive"));
  return { doc, main, archived, ...fake };
};

test("show 第一次看到 merged：寫 done_at（用 PR 的合併時間）", async () => {
  const { deps, main, doc, events } = setup([card({ branch: "feat/lint" })], { "feat/lint": merged(now - 5000) });
  await show(deps);
  assert.equal(main().cards[0]?.done_at, now - 5000);
  assert.deepEqual(
    events.filter((event) => event.kind === "done"),
    [{ kind: "done", card: "c7f", merged_at: now - 5000, by: "user", at: now }],
  );
  const sets = doc.sets();
  await show(deps);
  assert.equal(doc.sets(), sets, "已有 done_at 就不再寫");
  assert.equal(events.filter((event) => event.kind === "done").length, 1);
});

test("show：沒有 merged 的卡不寫", async () => {
  const { deps, doc } = setup([card({ branch: "feat/lint" })], { "feat/lint": null });
  await show(deps);
  assert.equal(doc.sets(), 0);
});

test(`archive：done_at 超過 ${archiveAfterMs / 86_400_000} 天（含剛好）的搬到 archive doc`, async () => {
  const cards = [
    card({ id: "old", branch: "feat/a", done_at: now - archiveAfterMs }),
    card({ id: "new", branch: "feat/b", done_at: now - archiveAfterMs + 1 }),
    card({ id: "wip" }),
  ];
  const { deps, main, archived } = setup(cards);
  const result = await archive(deps);
  assert.deepEqual(result, { archived: ["old"] });
  assert.deepEqual(
    main().cards.map((each) => each.id),
    ["new", "wip"],
  );
  assert.deepEqual(
    archived()?.cards.map((each) => each.id),
    ["old"],
  );
});

test("archive 也會先補 done_at：剛看到 merged、合併超過 7 天的直接搬", async () => {
  const { deps, archived } = setup([card({ id: "old", branch: "feat/a" })], { "feat/a": merged(now - archiveAfterMs - 1) });
  await archive(deps);
  assert.equal(archived()?.cards[0]?.done_at, now - archiveAfterMs - 1);
});

test("archive 在寫進 archive 後、主 doc 移除前失敗：重跑結果一致、不重複", async () => {
  const { deps, doc, main, archived } = setup([card({ id: "old", branch: "feat/a", done_at: now - archiveAfterMs }), card({ id: "wip" })]);
  let failed = false;
  doc.beforeSet((name) => {
    if (name === "herdr-board" && !failed) {
      failed = true;
      throw new Error("crash between docs");
    }
  });
  await assert.rejects(archive(deps), /crash between docs/);
  assert.deepEqual(
    archived()?.cards.map((each) => each.id),
    ["old"],
  );
  assert.deepEqual(
    main().cards.map((each) => each.id),
    ["old", "wip"],
  );
  await archive(deps);
  assert.deepEqual(
    archived()?.cards.map((each) => each.id),
    ["old"],
  );
  assert.deepEqual(
    main().cards.map((each) => each.id),
    ["wip"],
  );
});

test("archive：沒有要搬的就什麼都不寫", async () => {
  const { deps, doc } = setup([card({})]);
  assert.deepEqual(await archive(deps), { archived: [] });
  assert.equal(doc.sets(), 0);
});

test("archive：archive doc 已有同 id 的另一張舊卡（created_at 不同）時照樣搬，不會兩邊都不見", async () => {
  const { deps, doc, main, archived } = setup([card({ id: "abc", created_at: 200, branch: "feat/a", done_at: now - archiveAfterMs })]);
  doc.put("herdr-board-archive", board([card({ id: "abc", created_at: 100, done_at: 1 })]));
  const result = await archive(deps);
  assert.deepEqual(result, { archived: ["abc"] });
  assert.deepEqual(main().cards, []);
  assert.deepEqual(
    archived()?.cards.map((each) => each.created_at),
    [100, 200],
  );
});

test("archive <id>：不管 Done 幾天，只封存那一張", async () => {
  const { deps, main, archived, events } = setup([card({ id: "aaa" }), card({ id: "bbb", done_at: now - archiveAfterMs })]);
  assert.deepEqual(await archive(deps, { id: "aaa" }), { archived: ["aaa"] });
  assert.deepEqual(main().cards.map((c) => c.id), ["bbb"]);
  assert.deepEqual(archived()?.cards.map((c) => c.id), ["aaa"]);
  assert.deepEqual(events.at(-1), { kind: "archive", cards: ["aaa"], by: "user", at: now });
});

test("archive <id>：沒有這張卡回 not_found，什麼都不寫", async () => {
  const { deps, doc } = setup([card({ id: "aaa" })]);
  await assert.rejects(archive(deps, { id: "zzz" }), (error) => error instanceof Error && "code" in error && error.code === "not_found");
  assert.equal(doc.sets(), 0);
});

test("show 回 backup_dir，mod 照它監看", async () => {
  const { deps } = setup([]);
  assert.equal((await show(deps)).backup_dir, "D:\\data\\backup");
});
