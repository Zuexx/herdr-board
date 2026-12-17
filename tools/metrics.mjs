import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { localDataDir } from "../mod/node/data-dir.mjs";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

/**
 * @typedef {{ state?: string | null } | null} HcStatus
 * @typedef {{ address?: string, state?: string, status?: HcStatus, status_ms?: number }} HcTerminal
 * @typedef {{ address?: string, status?: HcStatus, status_ms?: number, finished_ms?: number }} HcEventData
 * @typedef {{ terminals?: HcTerminal[], method?: string, params?: { type?: string, terminal?: string, data?: HcEventData } }} HcPayload
 * @typedef {{ received_at: string, kind: string, payload: unknown }} HcRecord
 * @typedef {{ kind: string, at: number, card?: string, merged_at?: number, [field: string]: unknown }} BoardEvent
 * @typedef {{ count: number, median_ms: number | null, open: number, durations_ms: number[] }} BlockedStats
 * @typedef {{ day: string, blocked: BlockedStats, hourly_agents: Record<string, number>, peak_hourly_agents: number | null, conflicts: number, claim_rejected: number }} DayMetrics
 * @typedef {{ card: string, claimed_at: number, merged_at: number, ms: number }} StartToMerge
 * @typedef {{ days: DayMetrics[], start_to_merge: StartToMerge[], start_to_merge_median_ms: number | null }} Metrics
 */

const hourMs = 60 * 60 * 1000;
const activeStates = new Set(["working", "blocked"]);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @param {unknown} value @returns {value is HcRecord} */
export const isHcRecord = (value) => isObject(value) && typeof value.received_at === "string" && typeof value.kind === "string";

/** @param {unknown} value @returns {value is BoardEvent} */
export const isBoardEvent = (value) => isObject(value) && typeof value.kind === "string" && typeof value.at === "number";

/** @param {unknown} payload @returns {HcPayload} */
const asPayload = (payload) => (isObject(payload) ? payload : {});

/**
 * @template T
 * @param {string} text
 * @param {string} source
 * @param {(value: unknown) => value is T} accept
 * @returns {T[]}
 */
export const parseLines = (text, source, accept) =>
  text.split("\n").flatMap((line, index) => {
    if (line.trim() === "") return [];
    /** @type {unknown} */
    let value;
    try {
      value = JSON.parse(line);
    } catch (error) {
      throw new Error(`${source}:${index + 1} 不是 JSON：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!accept(value)) throw new Error(`${source}:${index + 1} 少了必要欄位：${line.slice(0, 120)}`);
    return [value];
  });

/** @param {number[]} values */
const median = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? null) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

/** @param {string} timeZone */
const clock = (timeZone) => {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  /** @param {number} time */
  const parts = (time) => {
    const values = Object.fromEntries(format.formatToParts(time).map((part) => [part.type, part.value]));
    return { day: `${values.year}-${values.month}-${values.day}`, hour: String(values.hour) };
  };
  return parts;
};

/**
 * @typedef {{ start: number, end: number, active: number }} Span
 */

/** @param {HcRecord[]} records */
const replay = (records) => {
  /** @type {Map<string, string | null>} */
  let terminals = new Map();
  /** @type {Map<string, number>} */
  let blockedSince = new Map();
  /** @type {{ entered: number, left: number | null }[]} */
  const blocked = [];
  /** @type {Span[]} */
  const spans = [];
  /** @type {number | null} */
  let observedFrom = null;
  let lastSeen = 0;

  const activeCount = () => [...terminals.values()].filter((state) => state !== null && activeStates.has(state)).length;

  /** @param {number} time */
  const advance = (time) => {
    if (observedFrom === null || time <= lastSeen) return;
    const from = Math.max(lastSeen, observedFrom);
    if (time > from) spans.push({ start: from, end: time, active: activeCount() });
    lastSeen = time;
  };

  /** @param {string} address @param {string | null} state @param {number} time */
  const setState = (address, state, time) => {
    const entered = blockedSince.get(address);
    if (entered !== undefined && state !== "blocked") {
      blocked.push({ entered, left: time });
      blockedSince.delete(address);
    }
    if (state === "blocked" && entered === undefined) blockedSince.set(address, time);
    terminals.set(address, state);
  };

  for (const record of records) {
    const time = Date.parse(record.received_at);
    if (record.kind !== "event") continue;
    const payload = asPayload(record.payload);
    if (Array.isArray(payload.terminals)) {
      const carried = blockedSince;
      blockedSince = new Map();
      terminals = new Map();
      for (const terminal of payload.terminals) {
        const { address } = terminal;
        if (address === undefined) continue;
        const state = terminal.state === "finished" ? null : (terminal.status?.state ?? null);
        const since = typeof terminal.status_ms === "number" ? terminal.status_ms : time;
        const previous = carried.get(address);
        carried.delete(address);
        if (previous !== undefined && !(state === "blocked" && previous === since)) blocked.push({ entered: previous, left: null });
        if (state === "blocked") blockedSince.set(address, since);
        terminals.set(address, state);
      }
      for (const entered of carried.values()) blocked.push({ entered, left: null });
      observedFrom = time;
      lastSeen = time;
      continue;
    }
    if (observedFrom === null) continue;
    if (payload.method !== "event") {
      advance(time);
      continue;
    }
    const { type, terminal, data } = payload.params ?? {};
    const address = type === "created" ? (terminal ?? data?.address) : terminal;
    if (type === "status") {
      const at = typeof data?.status_ms === "number" ? data.status_ms : time;
      advance(at);
      if (address !== undefined) setState(address, data?.status?.state ?? null, at);
    } else if (type === "finished") {
      const at = typeof data?.finished_ms === "number" ? data.finished_ms : time;
      advance(at);
      if (address !== undefined) setState(address, null, at);
    } else if (type === "created") {
      advance(time);
      if (address !== undefined) setState(address, data?.status?.state ?? null, time);
    } else {
      advance(time);
    }
  }
  for (const entered of blockedSince.values()) blocked.push({ entered, left: null });
  return { blocked, spans };
};

/** @param {Span[]} spans */
const splitByHour = function* (spans) {
  for (const span of spans) {
    let start = span.start;
    while (start < span.end) {
      const end = Math.min(span.end, (Math.floor(start / hourMs) + 1) * hourMs);
      yield { start, end, active: span.active };
      start = end;
    }
  }
};

/**
 * @param {{ hc: HcRecord[], board: BoardEvent[], timeZone?: string, from?: string, to?: string }} input
 * @returns {Metrics}
 */
export const computeMetrics = ({ hc, board, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone, from, to }) => {
  const when = clock(timeZone);
  /** @type {Map<string, DayMetrics>} */
  const days = new Map();
  /** @param {string} day */
  const dayEntry = (day) => {
    let entry = days.get(day);
    if (!entry) {
      entry = { day, blocked: { count: 0, median_ms: null, open: 0, durations_ms: [] }, hourly_agents: {}, peak_hourly_agents: null, conflicts: 0, claim_rejected: 0 };
      days.set(day, entry);
    }
    return entry;
  };

  const { blocked, spans } = replay(hc);
  for (const interval of blocked) {
    const entry = dayEntry(when(interval.entered).day);
    if (interval.left === null) entry.blocked.open += 1;
    else entry.blocked.durations_ms.push(interval.left - interval.entered);
  }

  /** @type {Map<string, { day: string, hour: string, weighted: number, observed: number }>} */
  const hours = new Map();
  for (const piece of splitByHour(spans)) {
    const { day, hour } = when(piece.start);
    const key = `${day} ${hour}`;
    const bucket = hours.get(key) ?? { day, hour, weighted: 0, observed: 0 };
    bucket.weighted += piece.active * (piece.end - piece.start);
    bucket.observed += piece.end - piece.start;
    hours.set(key, bucket);
  }
  for (const bucket of hours.values()) {
    const entry = dayEntry(bucket.day);
    const average = Math.round((bucket.weighted / bucket.observed) * 100) / 100;
    entry.hourly_agents[bucket.hour] = average;
    entry.peak_hourly_agents = Math.max(entry.peak_hourly_agents ?? 0, average);
  }

  /** @type {Map<string, number>} */
  const firstClaim = new Map();
  /** @type {StartToMerge[]} */
  const startToMerge = [];
  for (const event of [...board].sort((a, b) => a.at - b.at)) {
    if (event.kind === "conflict") dayEntry(when(event.at).day).conflicts += 1;
    if (event.kind === "claim_rejected") dayEntry(when(event.at).day).claim_rejected += 1;
    if (event.kind === "claim" && event.card !== undefined && !firstClaim.has(event.card)) firstClaim.set(event.card, event.at);
    if (event.kind === "done" && event.card !== undefined && typeof event.merged_at === "number") {
      const claimedAt = firstClaim.get(event.card);
      if (claimedAt !== undefined) startToMerge.push({ card: event.card, claimed_at: claimedAt, merged_at: event.merged_at, ms: event.merged_at - claimedAt });
    }
  }

  /** @param {string} day */
  const inRange = (day) => (from === undefined || day >= from) && (to === undefined || day <= to);
  const selected = [...days.values()].filter((entry) => inRange(entry.day)).sort((a, b) => a.day.localeCompare(b.day));
  for (const entry of selected) {
    entry.blocked.count = entry.blocked.durations_ms.length;
    entry.blocked.median_ms = median(entry.blocked.durations_ms);
  }
  const merges = startToMerge.filter((item) => inRange(when(item.merged_at).day));
  return { days: selected, start_to_merge: merges, start_to_merge_median_ms: median(merges.map((item) => item.ms)) };
};

/** @param {number | null} ms */
const minutes = (ms) => (ms === null ? "-" : (ms / 60_000).toFixed(1));

/** @param {Metrics} metrics */
export const formatMetrics = (metrics) => {
  const lines = ["日期        blocked 中位數(分)  次數  沒離開  每小時同時 agent 最高  版本衝突  拒絕認領"];
  for (const day of metrics.days) {
    lines.push(
      [day.day, minutes(day.blocked.median_ms).padStart(19), String(day.blocked.count).padStart(5), String(day.blocked.open).padStart(7), String(day.peak_hourly_agents ?? "-").padStart(22), String(day.conflicts).padStart(9), String(day.claim_rejected).padStart(9)].join(" "),
    );
  }
  lines.push("", `開工到合併：${metrics.start_to_merge.length} 張，中位數 ${minutes(metrics.start_to_merge_median_ms)} 分`);
  for (const item of metrics.start_to_merge) lines.push(`  ${item.card}  ${minutes(item.ms)} 分`);
  return lines.join("\n");
};

/** @param {string} directory */
const readDirectory = (directory) => {
  const names = readdirSync(directory).sort();
  /** @template T @param {RegExp} pattern @param {(value: unknown) => value is T} accept */
  const load = (pattern, accept) =>
    names.filter((name) => pattern.test(name)).flatMap((name) => parseLines(readFileSync(join(directory, name), "utf8"), name, accept));
  return { hc: load(/^\d{4}-\d{2}-\d{2}\.jsonl$/, isHcRecord), board: load(/^board-\d{4}-\d{2}-\d{2}\.jsonl$/, isBoardEvent) };
};

/** @param {string[]} argv @param {NodeJS.ProcessEnv} env */
export const main = (argv, env) => {
  const { values } = parseArgs({
    args: argv,
    options: { from: { type: "string" }, to: { type: "string" }, dir: { type: "string" }, tz: { type: "string" }, json: { type: "boolean", default: false } },
    strict: true,
  });
  const directory = values.dir ?? join(localDataDir(env), "events");
  const metrics = computeMetrics({ ...readDirectory(directory), timeZone: values.tz, from: values.from, to: values.to });
  return values.json ? JSON.stringify(metrics, null, 2) : formatMetrics(metrics);
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.stdout.write(`${main(process.argv.slice(2), process.env)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
