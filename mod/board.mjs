import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { add, archive, edit, move, next, rm, show, start } from "./commands.mjs";
import { BoardError } from "./core/errors.js";
import { connectCore } from "./node/core-client.mjs";
import { herdrApp } from "./node/app.mjs";
import { coreDoc } from "./node/doc.mjs";
import { realGit } from "./node/git.mjs";
import { githubPlatform } from "./node/gh.mjs";
import { defaultProgramsFile, readPrograms } from "./node/programs.mjs";
import { fileStore } from "./node/store.mjs";

/** @import { BoardView, CardKind, CardPatch, CardState, Column, NewCard } from "./core/types.js" */
/** @import { Deps } from "./node/deps.js" */

/**
 * @typedef {{ command: "show", json: boolean }
 *   | { command: "add", input: NewCard }
 *   | { command: "edit", id: string, patch: CardPatch }
 *   | { command: "move", id: string, state: CardState, before?: string }
 *   | { command: "rm", id: string, force?: boolean }
 *   | { command: "start", id: string }
 *   | { command: "next", repo: string }
 *   | { command: "archive", id?: string }} Command
 */

const usage = `用法：
  node board.mjs show [--json]
  node board.mjs add --repo <r> --title <t> [--task <md>] [--agent <k>] [--kind feat|fix] [--ready]
  node board.mjs edit <id> [--title ...] [--task ...] [--repo ...] [--agent ...] [--kind feat|fix]
  node board.mjs move <id> inbox|ready [--before <id>]
  node board.mjs rm <id> [--force]
  node board.mjs start <id>
  node board.mjs next --repo <r>
  node board.mjs archive [<id>]
全域：--doc <名稱> 放在指令前面，改用那個 doc（實測用；archive 是 <名稱>-archive）`;

/** @param {string} problem */
const usageError = (problem) => new BoardError("usage", `${problem}\n${usage}`);

/** @type {import("node:util").ParseArgsOptionsConfig} */
const cardFields = {
  title: { type: "string" },
  repo: { type: "string" },
  task: { type: "string" },
  agent: { type: "string" },
  kind: { type: "string" },
};

/** @param {string[]} args @param {import("node:util").ParseArgsOptionsConfig} options */
const parse = (args, options) => {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (error) {
    throw usageError(/** @type {Error} */ (error).message);
  }
};

/** @param {unknown} kind @returns {CardKind | undefined} */
const kindOf = (kind) => {
  if (kind === undefined || kind === "feat" || kind === "fix") return kind;
  throw usageError(`--kind 只能是 feat 或 fix，收到 ${String(kind)}。`);
};

/** @param {string[]} positionals @param {number} count @param {string} command */
const expectPositionals = (positionals, count, command) => {
  if (positionals.length !== count) throw usageError(`${command} 要 ${count} 個位置參數，收到 ${positionals.length} 個。`);
};

/** @param {Record<string, string | boolean | (string | boolean)[] | undefined>} values @returns {CardPatch} */
const patchFrom = (values) => {
  /** @type {CardPatch} */
  const patch = {};
  for (const key of /** @type {const} */ (["title", "repo", "task", "agent"])) {
    const value = values[key];
    if (typeof value === "string") patch[key] = value;
  }
  const kind = kindOf(values.kind);
  if (kind !== undefined) patch.kind = kind;
  return patch;
};

/** @param {string[]} argv @returns {Command} */
export const parseCommand = (argv) => {
  const [command, ...rest] = argv;
  switch (command) {
    case "show": {
      const { values, positionals } = parse(rest, { json: { type: "boolean" } });
      expectPositionals(positionals, 0, "show");
      return { command, json: values.json === true };
    }
    case "add": {
      const { values, positionals } = parse(rest, { ...cardFields, ready: { type: "boolean" } });
      expectPositionals(positionals, 0, "add");
      const { title, repo, ...patch } = patchFrom(values);
      if (title === undefined || repo === undefined) throw usageError("add 要 --repo 和 --title。");
      return { command, input: { title, repo, ...patch, ...(values.ready ? { ready: true } : {}) } };
    }
    case "edit": {
      const { values, positionals } = parse(rest, cardFields);
      expectPositionals(positionals, 1, "edit");
      return { command, id: /** @type {string} */ (positionals[0]), patch: patchFrom(values) };
    }
    case "move": {
      const { values, positionals } = parse(rest, { before: { type: "string" } });
      expectPositionals(positionals, 2, "move");
      const [id, state] = /** @type {[string, string]} */ (positionals);
      if (state !== "inbox" && state !== "ready") throw usageError(`move 只能搬到 inbox 或 ready，收到 ${state}。其他欄是現算的。`);
      return { command, id, state, ...(typeof values.before === "string" ? { before: values.before } : {}) };
    }
    case "rm": {
      const { values, positionals } = parse(rest, { force: { type: "boolean" } });
      expectPositionals(positionals, 1, "rm");
      return { command, id: /** @type {string} */ (positionals[0]), ...(values.force ? { force: true } : {}) };
    }
    case "start": {
      const { positionals } = parse(rest, {});
      expectPositionals(positionals, 1, "start");
      return { command, id: /** @type {string} */ (positionals[0]) };
    }
    case "next": {
      const { values, positionals } = parse(rest, { repo: { type: "string" } });
      expectPositionals(positionals, 0, "next");
      if (typeof values.repo !== "string") throw usageError("next 要 --repo（在 repo 裡可以用 --repo .）。");
      return { command, repo: values.repo };
    }
    case "archive": {
      const { positionals } = parse(rest, {});
      if (positionals.length > 1) throw usageError(`archive 最多 1 個位置參數，收到 ${positionals.length} 個。`);
      const [id] = positionals;
      return id === undefined ? { command } : { command, id };
    }
    default:
      throw usageError(command === undefined ? "沒有指令。" : `不認識的指令 ${command}。`);
  }
};

/** @type {[Column, string][]} */
const columnTitles = [
  ["inbox", "Inbox"],
  ["ready", "Ready"],
  ["running", "Running"],
  ["needs_human", "Needs human"],
  ["review", "Review"],
  ["done", "Done"],
];

/** @param {BoardView} view */
export const formatBoard = (view) => {
  const lines = columnTitles.flatMap(([column, title]) => {
    const cards = view.cards.filter((card) => card.column === column).sort((a, b) => a.order - b.order);
    if (cards.length === 0) return [];
    return [
      title,
      ...cards.map((card) =>
        [
          `  ${card.id}`,
          card.title,
          ...(card.flag ? [`[${card.flag}]`] : []),
          ...(card.branch ? [card.branch] : []),
          ...(card.pr === "unknown" ? ["PR ?"] : card.pr ? [card.pr.url] : []),
        ].join("  "),
      ),
    ];
  });
  return `${[...lines, ...view.warnings.map((warning) => `! ${warning}`)].join("\n")}\n`;
};

/** @param {Record<string, string | undefined>} env */
export const actorFrom = (env) => (env.HC_TERMINAL_ID ? env.HC_TERMINAL_ID : "user");

/** @param {Command} command @param {Deps} deps */
export const run = async (command, deps) => {
  switch (command.command) {
    case "show":
      return show(deps);
    case "add":
      return add(deps, command.input);
    case "edit":
      return edit(deps, command.id, command.patch);
    case "move":
      return move(deps, command.id, command.state, command.before === undefined ? {} : { before: command.before });
    case "rm":
      return rm(deps, command.id, { force: command.force ?? false });
    case "start":
      return start(deps, command.id);
    case "next":
      return next(deps, { repo: command.repo });
    case "archive":
      return archive(deps, command.id === undefined ? {} : { id: command.id });
  }
};

const docPattern = /^[a-z0-9_.-]{1,24}$/;

/** @param {string[]} argv @returns {{ doc: string | null, command: Command }} */
export const parseInvocation = (argv) => {
  if (argv[0] !== "--doc") return { doc: null, command: parseCommand(argv) };
  const doc = argv[1];
  if (doc === undefined || !docPattern.test(doc)) {
    throw usageError(`--doc 要接 1–24 個 a-z0-9-_. 字元的名稱（後面要接得上 -archive），收到 ${doc ?? "空的"}。`);
  }
  return { doc, command: parseCommand(argv.slice(2)) };
};

/** @param {Record<string, string | undefined>} env @param {string | null} doc */
export const placesFor = (env, doc) => {
  const base = join(env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "herdr-board");
  if (doc !== null) return { names: { board: doc, archive: `${doc}-archive` }, root: join(base, "docs", doc) };
  return { names: { board: env.HERDR_BOARD_DOC ?? "herdr-board", archive: env.HERDR_BOARD_ARCHIVE_DOC ?? "herdr-board-archive" }, root: base };
};

/** @param {Record<string, string | undefined>} env @param {string} cwd @param {string | null} doc */
const realDeps = (env, cwd, doc) => {
  const client = connectCore({ command: env.HC_BIN ?? "hc" });
  const { names, root } = placesFor(env, doc);
  /** @type {Deps} */
  const deps = {
    doc: coreDoc(client),
    app: herdrApp({ client, command: env.HERDR_APP_BIN ?? "herdr-app" }),
    git: realGit(),
    platform: githubPlatform({ command: env.GH_BIN ?? "gh" }),
    programs: readPrograms(env.HERDR_PROGRAMS ?? defaultProgramsFile()),
    store: fileStore({ root, now: Date.now }),
    now: Date.now,
    random: Math.random,
    actor: actorFrom(env),
    cwd,
    names,
  };
  return { deps, close: client.close };
};

/** @param {unknown} error */
const toErrorJson = (error) => {
  if (error instanceof BoardError) return error.toJSON();
  const kind = /** @type {{ kind?: unknown }} */ (error)?.kind;
  return { error: typeof kind === "string" ? kind : "unexpected", hint: /** @type {Error} */ (error)?.message ?? String(error) };
};

/** @param {string[]} argv */
const main = async (argv) => {
  /** @type {(() => void) | null} */
  let close = null;
  try {
    const { doc, command } = parseInvocation(argv);
    const real = realDeps(process.env, process.cwd(), doc);
    close = real.close;
    const output = await run(command, real.deps);
    process.stdout.write(command.command === "show" && !command.json ? formatBoard(/** @type {BoardView} */ (output)) : `${JSON.stringify(output)}\n`);
  } catch (error) {
    process.stderr.write(`${JSON.stringify(toErrorJson(error))}\n`);
    process.exitCode = 1;
  } finally {
    close?.();
  }
};

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
