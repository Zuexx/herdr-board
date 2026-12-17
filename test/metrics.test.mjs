import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { computeMetrics, isBoardEvent, isHcRecord, parseLines } from "../tools/metrics.mjs";

const minute = 60_000;
const at = (/** @type {string} */ iso) => Date.parse(iso);

/** @param {number} time @param {unknown} payload @param {string} [kind] */
const record = (time, payload, kind = "event") => ({ received_at: new Date(time).toISOString(), kind, payload });

/** @param {number} time @param {Record<string, string | null>} states */
const snapshot = (time, states) =>
  record(time, {
    channel: null,
    seq: 1,
    terminals: Object.entries(states).map(([address, state]) => ({
      address,
      state: "live",
      status: state === null ? null : { app: "claude-code", state },
      status_ms: time,
    })),
  });

/** @param {string} type @param {number} time @param {string} terminal @param {Record<string, unknown>} data */
const change = (type, time, terminal, data) => record(time, { jsonrpc: "2.0", method: "event", params: { data, seq: 2, terminal, type } });

/** @param {number} time @param {string} terminal @param {string} state */
const status = (time, terminal, state) => change("status", time, terminal, { records: {}, reported: true, status: { app: "claude-code", state }, status_ms: time });

/** @param {number} time @param {string} terminal */
const finished = (time, terminal) => change("finished", time, terminal, { exit_code: 0, finished_ms: time, reason: "exited", signal: null });

/** @param {number} time */
const heartbeat = (time) => record(time, { jsonrpc: "2.0", method: "heartbeat", params: { seq: 3 } });

/** @param {number} time */
const started = (time) => record(time, { hcPath: "hc.exe", outDir: "events" }, "started");

/** @param {Parameters<typeof computeMetrics>[0]} input */
const run = (input) => computeMetrics({ timeZone: "UTC", ...input });

/** @param {ReturnType<typeof computeMetrics>} result @param {string} day */
const dayOf = (result, day) => {
  const found = result.days.find((each) => each.day === day);
  assert.ok(found, `沒有 ${day}`);
  return found;
};

test("真的事件片段：t2w 的 permission prompt 等了 6.537 秒", () => {
  const hc = parseLines(readFileSync(new URL("./fixtures/hc-events.jsonl", import.meta.url), "utf8"), "hc-events.jsonl", isHcRecord);
  const result = run({ hc, board: [] });
  const day = dayOf(result, "2026-12-12");
  assert.ok(day.blocked.count >= 1);
  assert.ok(day.blocked.durations_ms.includes(6537));
});

test("blocked：跨日算進入那天；沒離開的另外計、不進中位數", () => {
  const start = at("2026-12-01T23:50:00Z");
  const result = run({
    hc: [snapshot(start, { a: "working", b: "working" }), status(start, "a", "blocked"), status(start + 20 * minute, "a", "working"), status(start + 30 * minute, "b", "blocked"), heartbeat(start + 60 * minute)],
    board: [],
  });
  assert.deepEqual(dayOf(result, "2026-12-01").blocked, { count: 1, median_ms: 20 * minute, open: 0, durations_ms: [20 * minute] });
  assert.deepEqual(dayOf(result, "2026-12-02").blocked, { count: 0, median_ms: null, open: 1, durations_ms: [] });
});

test("blocked：重複的 blocked 狀態不重算起點；離開再進是兩段；finished 也算離開", () => {
  const start = at("2026-12-01T10:00:00Z");
  const result = run({
    hc: [
      snapshot(start, { a: "working" }),
      status(start + 1 * minute, "a", "blocked"),
      status(start + 2 * minute, "a", "blocked"),
      status(start + 4 * minute, "a", "working"),
      status(start + 10 * minute, "a", "blocked"),
      status(start + 11 * minute, "a", "done"),
      status(start + 20 * minute, "a", "blocked"),
      finished(start + 28 * minute, "a"),
    ],
    board: [],
  });
  const { blocked } = dayOf(result, "2026-12-01");
  assert.deepEqual(blocked.durations_ms, [3 * minute, 1 * minute, 8 * minute]);
  assert.equal(blocked.median_ms, 3 * minute);
});

test("blocked：中位數偶數個取中間兩個平均", () => {
  const start = at("2026-12-01T10:00:00Z");
  const result = run({
    hc: [snapshot(start, { a: "working" }), status(start, "a", "blocked"), status(start + 2 * minute, "a", "working"), status(start + 3 * minute, "a", "blocked"), status(start + 7 * minute, "a", "working")],
    board: [],
  });
  assert.equal(dayOf(result, "2026-12-01").blocked.median_ms, 3 * minute);
});

test("同時顧的 agent：每小時依觀察到的時間平均，取每天最高；shell 和 done 不算", () => {
  const start = at("2026-12-01T10:00:00Z");
  const result = run({
    hc: [
      snapshot(start, { a: "working", b: "blocked", shell: null, c: "done" }),
      status(start + 30 * minute, "b", "done"),
      heartbeat(start + 60 * minute),
      status(start + 90 * minute, "a", "done"),
      heartbeat(start + 120 * minute),
    ],
    board: [],
  });
  const day = dayOf(result, "2026-12-01");
  assert.deepEqual(day.hourly_agents, { "10": 1.5, "11": 0.5 });
  assert.equal(day.peak_hourly_agents, 1.5);
});

test("記錄器重開：中間沒觀察到的時間不算；同一段 blocked 跨過重開還是一段", () => {
  const start = at("2026-12-01T10:00:00Z");
  const blockedSince = start + 10 * minute;
  const restartedSnapshot = record(start + 40 * minute, {
    channel: null,
    seq: 9,
    terminals: [{ address: "a", state: "live", status: { app: "claude-code", state: "blocked" }, status_ms: blockedSince }],
  });
  const result = run({
    hc: [
      snapshot(start, { a: "working" }),
      status(blockedSince, "a", "blocked"),
      heartbeat(start + 20 * minute),
      started(start + 40 * minute),
      restartedSnapshot,
      status(start + 50 * minute, "a", "working"),
      heartbeat(start + 60 * minute),
    ],
    board: [],
  });
  const day = dayOf(result, "2026-12-01");
  assert.deepEqual(day.blocked.durations_ms, [40 * minute]);
  assert.deepEqual(day.hourly_agents, { "10": 1 });
});

test("記錄器重開後 agent 已經不是同一段 blocked：那段結束時間不明，算沒離開", () => {
  const start = at("2026-12-01T10:00:00Z");
  const result = run({
    hc: [snapshot(start, { a: "working" }), status(start + 5 * minute, "a", "blocked"), started(start + 30 * minute), snapshot(start + 30 * minute, { a: "working" })],
    board: [],
  });
  assert.deepEqual(dayOf(result, "2026-12-01").blocked, { count: 0, median_ms: null, open: 1, durations_ms: [] });
});

test("記錄器重開後又是另一段 blocked：舊的算沒離開，新的從新的 status_ms 起算", () => {
  const start = at("2026-12-01T10:00:00Z");
  const again = start + 35 * minute;
  const restartedSnapshot = record(start + 40 * minute, {
    channel: null,
    seq: 9,
    terminals: [{ address: "a", state: "live", status: { app: "claude-code", state: "blocked" }, status_ms: again }],
  });
  const result = run({
    hc: [snapshot(start, { a: "working" }), status(start + 5 * minute, "a", "blocked"), started(start + 30 * minute), restartedSnapshot, status(start + 45 * minute, "a", "working")],
    board: [],
  });
  assert.deepEqual(dayOf(result, "2026-12-01").blocked, { count: 1, median_ms: 10 * minute, open: 1, durations_ms: [10 * minute] });
});

test("看日子用指定時區", () => {
  const start = at("2026-12-01T17:00:00Z");
  const result = computeMetrics({
    timeZone: "Asia/Taipei",
    hc: [snapshot(start, { a: "working" }), status(start, "a", "blocked"), status(start + minute, "a", "working")],
    board: [],
  });
  assert.equal(dayOf(result, "2026-12-02").blocked.count, 1);
  assert.deepEqual(dayOf(result, "2026-12-02").hourly_agents, { "01": 1 });
});

test("開工到合併：第一次 claim 到 done 的 merged_at；沒合併的不列", () => {
  const claimed = at("2026-12-01T10:00:00Z");
  const result = run({
    hc: [],
    board: [
      { kind: "claim", card: "aaa", by: "t1", at: claimed },
      { kind: "claim", card: "aaa", by: "t2", at: claimed + 90 * minute },
      { kind: "claim", card: "bbb", by: "t1", at: claimed },
      { kind: "done", card: "aaa", merged_at: claimed + 120 * minute, at: claimed + 200 * minute },
    ],
  });
  assert.deepEqual(result.start_to_merge, [{ card: "aaa", claimed_at: claimed, merged_at: claimed + 120 * minute, ms: 120 * minute }]);
  assert.equal(result.start_to_merge_median_ms, 120 * minute);
});

test("衝突和拒絕認領：依事件時間分天", () => {
  const day1 = at("2026-12-01T10:00:00Z");
  const result = run({
    hc: [],
    board: [
      { kind: "conflict", doc: "herdr-board", actor: "t1", at: day1, attempt: 1 },
      { kind: "conflict", doc: "herdr-board", actor: "t2", at: day1, attempt: 2 },
      { kind: "claim_rejected", card: "aaa", by: "t2", holder: "t1", at: day1 + 24 * 60 * minute },
    ],
  });
  assert.equal(dayOf(result, "2026-12-01").conflicts, 2);
  assert.equal(dayOf(result, "2026-12-02").claim_rejected, 1);
  assert.equal(dayOf(result, "2026-12-02").conflicts, 0);
});

test("--from --to 只留區間內的天（含頭尾）", () => {
  const board = ["2026-12-01", "2026-12-02", "2026-12-03"].map((day) => ({ kind: "conflict", actor: "t1", at: at(`${day}T10:00:00Z`), attempt: 1 }));
  const result = run({ hc: [], board, from: "2026-12-02", to: "2026-12-03" });
  assert.deepEqual(
    result.days.map((each) => each.day),
    ["2026-12-02", "2026-12-03"],
  );
});

test("parseLines：壞掉的行指出檔名和行號", () => {
  const a = '{"kind":"conflict","at":1}';
  const b = '{"kind":"claimed","at":2,"card":"x1"}';
  assert.deepEqual(parseLines(`${a}\n\n${b}\n`, "x.jsonl", isBoardEvent), [JSON.parse(a), JSON.parse(b)]);
  assert.throws(() => parseLines(`${a}\n{oops\n`, "x.jsonl", isBoardEvent), /x\.jsonl:2 不是 JSON/);
});

test("parseLines：缺必要欄位的行指出檔名和行號，不當成事件算進去", () => {
  assert.throws(() => parseLines('{"kind":"conflict","at":1}\n{"kind":"conflict"}\n', "board.jsonl", isBoardEvent), /board\.jsonl:2 少了必要欄位/);
  assert.throws(() => parseLines('{"kind":"event","payload":{}}\n', "hc.jsonl", isHcRecord), /hc\.jsonl:1 少了必要欄位/);
  assert.throws(() => parseLines("[1]\n", "hc.jsonl", isHcRecord), /hc\.jsonl:1 少了必要欄位/);
});
