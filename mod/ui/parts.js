import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, spaces, theme } from "herdr";

/** @import { Color, NativeElement, ClickEvent, Context } from "gpui-kit" */
/** @import { CardView, Column } from "../core/types.js" */

/** @typedef {Record<string, Color>} Theme */

/** @returns {Theme} */
export const palette = () => {
  const t = /** @type {Theme} */ (theme());
  return { ...t, ready: t.link ?? t.accent ?? t.foreground };
};

/** @type {Record<Column, string>} */
export const columnTitles = {
  inbox: "Inbox",
  ready: "Ready",
  running: "Running",
  needs_human: "Needs human",
  review: "Review",
  done: "Done",
};

/** @param {Theme} t @param {Column} column @returns {Color} */
export const columnColor = (t, column) => {
  switch (column) {
    case "needs_human":
      return t.blocked ?? t.foreground;
    case "running":
      return t.working ?? t.foreground;
    case "review":
      return t.accent ?? t.foreground;
    case "ready":
      return t.ready ?? t.foreground;
    case "done":
      return t.done ?? t.foreground;
    case "inbox":
      return t.dim ?? t.foreground;
  }
};

/** @param {Theme} t @param {CardView} card @returns {NativeElement} */
export const mark = (t, card) => {
  if (card.flag === "blocked") {
    return h_flex().h(18).px(6).flex_none().items_center().rounded(5).bg(/** @type {Color} */ (`${t.blocked}26`)).text_color(t.blocked).text_size(10.5).font_semibold().child("Needs you");
  }
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (card.column === "running" && card.flag === null) return slot.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  const dot = div().size(7).rounded_full();
  if (card.flag === "ci_failed" || card.flag === "terminal_missing" || card.flag === "lease_expired") return slot.child(dot.bg(t.blocked));
  if (card.flag === "idle" || card.column === "inbox") return slot.child(dot.border(1.5).border_color(t.idle ?? t.dim));
  return slot.child(dot.bg(columnColor(t, card.column)));
};

/** @param {Theme} t @param {string} id @param {string} label @param {(event: ClickEvent, cx: Context) => void} action @param {{ primary?: boolean, danger?: boolean }} [style] */
export const button = (t, id, label, action, style = {}) =>
  h_flex()
    .id(id)
    .h(26)
    .px(10)
    .flex_none()
    .items_center()
    .rounded(6)
    .text_size(12)
    .font_medium()
    .cursor_pointer()
    .when(style.primary === true, (el) => el.bg(t.solid ?? t.accent).text_color(t.solid_foreground ?? t.background))
    .when(style.primary !== true, (el) => el.border_1().border_color(t.input ?? t.border).text_color(style.danger === true ? t.blocked : t.foreground))
    .hover((s) => s.opacity(0.85))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((event, cx) => {
      cx.stop_propagation();
      action(event, cx);
    })
    .child(label);

/** @param {CardView} card */
export const liveTerminal = (card) => card.terminals.find((terminal) => terminal.alive) ?? null;

/** @param {CardView} card @returns {boolean} */
export const focusCard = (card) => {
  const terminal = liveTerminal(card);
  if (terminal === null) return false;
  run("pane.focus", { terminal: terminal.terminal });
  return true;
};

/** @param {string | null} doc @param {string} [select] */
export const openPage = (doc, select) => {
  const tab = spaces()
    .flatMap((space) => space.tabs)
    .find((candidate) => candidate.name === pageTitle(doc));
  if (tab !== undefined) {
    run("tab.select", { id: tab.id });
    return;
  }
  run("tab.new", {
    name: pageTitle(doc),
    mod: "herdr-board",
    props: { part: "page", ...(doc === null ? {} : { doc }), ...(select === undefined ? {} : { select }) },
  });
};

/** @param {string | null} doc */
export const pageTitle = (doc) => (doc === null ? "Board" : `Board · ${doc}`);

export const activeFolder = () => spaces().find((space) => space.active)?.folder ?? "";
