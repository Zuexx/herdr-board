import { checking, hc, notify, run, setShared, shared, terminals, watchFolder, window } from "herdr";
import { notices, settles } from "../core/notices.js";
import { lastLine } from "../core/screen.js";
import { liveCards, parseShown } from "../core/view.js";
import { board, messageOf } from "./cli.js";

/** @import { AsyncContext, Context } from "gpui-kit" */
/** @import { BoardView, CardTerminal, CardView } from "../core/types.js" */
/** @import { FolderWatch } from "herdr" */

const pollMs = 60_000;
const effectsMs = 2_000;

/** @param {string} key @returns {string[]} */
const sharedList = (key) => {
  const value = shared(key);
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
};

/** @param {string[]} a @param {string[]} b */
const sameList = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);

/** @param {CardTerminal} terminal */
const lineKey = (terminal) => `${terminal.terminal}@${terminal.since ?? ""}`;

const flagTitles = { blocked: "等你回", done: "agent 做完了", ci_failed: "CI 失敗" };

export class Source {
  /** @param {string | null} doc @param {AsyncContext} cx @param {{ effects: boolean }} options */
  constructor(doc, cx, { effects }) {
    this.doc = doc;
    /** @type {BoardView | null} */
    this.shown = null;
    /** @type {string | null} */
    this.error = null;
    this.busy = false;
    this.again = false;
    /** @type {string | null} */
    this.watching = null;
    /** @type {FolderWatch | null} */
    this.watch = null;
    /** @type {Map<string, string | null>} */
    this.lines = new Map();
    this.reading = new Set();
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(pollMs, (cx) => {
      if (window()?.visible) this.refresh(cx);
    });
    if (effects) cx.timer.every(effectsMs, (cx) => this.effects(cx));
  }

  /** @param {Context} cx */
  refresh(cx) {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        do {
          this.again = false;
          this.shown = parseShown(await board(this.doc, ["show", "--json"]));
          this.error = null;
        } while (this.again);
        this.follow(this.shown.backup_dir, cx);
      } catch (error) {
        this.error = messageOf(error);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  /** @param {string} dir @param {Context} cx */
  follow(dir, cx) {
    if (this.watching === dir) return;
    this.watch?.cancel();
    this.watching = dir;
    cx.spawn(async (cx) => {
      while (this.watching === dir) {
        const watch = watchFolder(dir);
        this.watch = watch;
        try {
          await watch;
        } catch {
          this.watching = null;
          return;
        }
        if (this.watching === dir) this.refresh(cx);
      }
    });
  }

  close() {
    this.watching = null;
    this.watch?.cancel();
  }

  /** @param {number} now @returns {CardView[]} */
  cards(now) {
    if (this.shown === null) return [];
    return liveCards(this.shown.cards, terminals(), now).map((card) => ({
      ...card,
      terminals: card.terminals.map((terminal) => ({ ...terminal, last_line: this.lines.get(lineKey(terminal)) ?? null })),
    }));
  }

  /** @param {CardView} card @param {AsyncContext} cx */
  readLastLine(card, cx) {
    for (const terminal of card.terminals) {
      const key = lineKey(terminal);
      if (!terminal.alive || this.lines.has(key) || this.reading.has(key)) continue;
      this.reading.add(key);
      cx.spawn(async (cx) => {
        try {
          const result = await hc(["read", terminal.terminal, "--json"]);
          const text = result.code === 0 ? JSON.parse(result.stdout).text : null;
          this.lines.set(key, typeof text === "string" ? lastLine(text) : null);
        } catch {
          this.lines.set(key, null);
        } finally {
          this.reading.delete(key);
          cx.notify();
        }
      });
    }
  }

  /** @param {AsyncContext} cx */
  effects(cx) {
    if (this.shown === null) return;
    const cards = this.cards(Date.now());
    for (const card of cards) if (card.flag === "blocked") this.readLastLine(card, cx);
    const scope = this.doc ?? "herdr-board";
    const noticeKey = `herdr-board.notices.${scope}`;
    const sent = sharedList(noticeKey);
    const told = notices(cards, sent);
    if (!sameList(told.sent, sent)) setShared(noticeKey, told.sent);
    for (const { card } of told.due) {
      const terminal = card.terminals.find((candidate) => candidate.alive);
      const flag = /** @type {keyof typeof flagTitles} */ (card.flag);
      notify({
        title: `${flagTitles[flag]}：${card.title}`,
        level: flag === "blocked" || flag === "ci_failed" ? "warning" : "info",
        ...(terminal === undefined ? {} : { action: { name: "pane.focus", args: { terminal: terminal.terminal } } }),
      });
    }
    const settleKey = `herdr-board.settled.${scope}`;
    const settled = sharedList(settleKey);
    const put = settles(cards, settled);
    if (!sameList(put.sent, settled)) setShared(settleKey, put.sent);
    for (const tab of put.due) run("tab.settle", { id: tab });
  }

  /** @param {string[]} args @param {Context} cx */
  act(args, cx) {
    cx.spawn(async (cx) => {
      try {
        await board(this.doc, args);
      } catch (error) {
        notify({ title: "看板沒改成", body: messageOf(error), level: "error" });
      }
      this.refresh(cx);
    });
  }
}
