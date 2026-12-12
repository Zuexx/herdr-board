import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { openOverlay, run } from "herdr";
import { age, pageColumns, prNumber, statusLine } from "../core/view.js";
import { activeFolder, button, columnColor, columnTitles, liveTerminal, mark } from "./parts.js";

/** @import { AsyncContext, Context, FocusHandle, KeyEvent, NativeElement } from "gpui-kit" */
/** @import { CardView } from "../core/types.js" */
/** @import { Source } from "./source.js" */
/** @import { Theme } from "./parts.js" */

const columnWidth = 236;
const detailWidth = 320;

/** @param {string | null} doc @param {Record<string, unknown>} fields */
export const openDialog = (doc, fields) =>
  openOverlay({ mod: "herdr-board", kind: "dialog", width: 480, props: { part: "dialog", ...(doc === null ? {} : { doc }), ...fields } });

export class Page {
  /** @param {Source} source @param {string | null} selected @param {AsyncContext} cx */
  constructor(source, selected, cx) {
    this.source = source;
    /** @type {string | null} */
    this.selected = selected;
    /** @type {FocusHandle} */
    this.handle = cx.focus_handle();
  }

  /** @param {KeyEvent} event @param {Context} cx */
  key(event, cx) {
    if (event.key !== "escape" || this.selected === null) return;
    this.selected = null;
    cx.stop_propagation();
    cx.notify();
  }

  /** @param {Theme} t @param {CardView} card @param {number} now */
  card(t, card, now) {
    const status = statusLine(card, now);
    const chosen = this.selected === card.id;
    return v_flex()
      .id(`page-${card.id}`)
      .flex_none()
      .p(10)
      .gap(6)
      .rounded(8)
      .border_1()
      .border_color(chosen ? t.accent : t.border)
      .bg(chosen ? t.selected : t.background)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        this.selected = chosen ? null : card.id;
        this.handle.focus();
        cx.notify();
      })
      .child(h_flex().gap(6).items_start().child(div().flex_1().min_w(0).text_size(13).child(card.title)).child(mark(t, card)))
      .child(
        h_flex()
          .gap(6)
          .text_size(11.5)
          .text_color(t.dim)
          .child(div().flex_1().min_w(0).truncate().child(card.repo.split(/[\\/]/).filter(Boolean).at(-1) ?? card.repo))
          .when(status !== "", (el) => el.child(div().flex_none().child(status))),
      );
  }

  /** @param {Theme} t @param {CardView[]} cards @param {number} now */
  columns(t, cards, now) {
    const doc = this.source.doc;
    return pageColumns(cards).map(({ column, cards: inColumn }) =>
      v_flex()
        .w(columnWidth)
        .flex_none()
        .min_h(0)
        .gap(8)
        .child(
          h_flex()
            .h(28)
            .gap(7)
            .items_center()
            .text_size(12)
            .text_color(columnColor(t, column))
            .child(div().font_medium().child(columnTitles[column]))
            .child(div().text_color(t.dim).child(String(inColumn.length))),
        )
        .when(column === "inbox", (el) =>
          el.child(
            h_flex()
              .id("page-quick-add")
              .h(30)
              .px(10)
              .items_center()
              .rounded(8)
              .border_1()
              .border_color(t.border)
              .text_size(12.5)
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() => openDialog(doc, { form: "add", repo: activeFolder() }))
              .child("＋ 快速新增"),
          ),
        )
        .child(
          v_flex()
            .id(`page-column-${column}`)
            .flex_1()
            .min_h(0)
            .gap(8)
            .overflow_y_scrollbar()
            .mode("hover")
            .children(inColumn.map((card) => this.card(t, card, now))),
        ),
    );
  }

  /** @param {Theme} t @param {string} label @param {NativeElement | string} value */
  field(t, label, value) {
    return h_flex().gap(10).items_start().text_size(12.5).child(div().w(64).flex_none().text_color(t.dim).child(label)).child(div().flex_1().min_w(0).child(value));
  }

  /** @param {Theme} t @param {CardView} card @param {number} now */
  detail(t, card, now) {
    const source = this.source;
    const doc = source.doc;
    const terminal = liveTerminal(card);
    const pr = card.pr === null ? "還沒開" : card.pr === "unknown" ? "查不到" : `#${prNumber(card.pr.url) ?? "?"} ${card.pr.state}`;
    const claim = card.claim === null ? card.agent : `${card.agent} · 領了 ${age(now - card.claim.at)}${card.flag === "lease_expired" ? "（租約過期）" : ""}`;
    const status = statusLine(card, now);
    const said = terminal?.last_line ?? null;
    const section = (/** @type {string} */ title) => div().pt(14).pb(4).text_size(11.5).font_medium().text_color(t.dim).child(title);
    return v_flex()
      .id("page-detail")
      .w(detailWidth)
      .h_full()
      .flex_none()
      .min_h(0)
      .p(16)
      .gap(8)
      .border_l(1)
      .border_color(t.border)
      .bg(t.background)
      .child(h_flex().gap(8).items_start().child(div().flex_1().min_w(0).text_size(15).font_semibold().child(card.title)).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(this.field(t, "欄", `${columnTitles[card.column]}${status === "" ? "" : ` · ${status}`}`))
      .child(this.field(t, "agent", claim))
      .child(this.field(t, "repo", card.repo))
      .child(this.field(t, "分支", card.branch ?? "—"))
      .child(this.field(t, "PR", pr))
      .child(section("說明"))
      .child(
        div()
          .id("page-detail-task")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .text_size(12.5)
          .text_color(card.task === "" ? t.dim : t.foreground)
          .child(card.task === "" ? "（沒寫）" : card.task),
      )
      .when(said !== null, (el) => el.child(section("agent 最後一句")).child(div().pl(8).border_l(2).border_color(t.blocked).text_size(12.5).text_color(t.muted).child(said ?? "")))
      .child(
        h_flex()
          .pt(12)
          .gap(6)
          .flex_wrap()
          .when(terminal !== null, (el) => el.child(button(t, "detail-focus", "到它的 terminal", () => run("pane.focus", { terminal: terminal?.terminal ?? "" }), { primary: true })))
          .when(card.column === "ready", (el) => el.child(button(t, "detail-start", "開工", (_e, cx) => source.act(["start", card.id], cx), { primary: true })))
          .child(button(t, "detail-edit", "編輯", () => openDialog(doc, { form: "edit", id: card.id, card: { title: card.title, task: card.task, repo: card.repo, agent: card.agent, kind: card.kind } })))
          .when(card.state === "inbox" && card.claim === null, (el) => el.child(button(t, "detail-move", "移到 Ready", (_e, cx) => source.act(["move", card.id, "ready"], cx))))
          .when(card.state === "ready" && card.claim === null, (el) => el.child(button(t, "detail-move", "移回 Inbox", (_e, cx) => source.act(["move", card.id, "inbox"], cx))))
          .child(
            button(
              t,
              "detail-archive",
              "封存",
              (_e, cx) => {
                this.selected = null;
                source.act(["archive", card.id], cx);
              },
              { danger: true },
            ),
          ),
      );
  }

  /** @param {Theme} t */
  render(t) {
    const now = Date.now();
    const source = this.source;
    const cards = source.cards(now);
    const chosen = cards.find((card) => card.id === this.selected) ?? null;
    const header = h_flex()
      .h(40)
      .px(16)
      .gap(10)
      .flex_none()
      .items_center()
      .child(div().text_size(15).font_semibold().child(source.doc === null ? "Board" : `Board · ${source.doc}`))
      .when(source.busy, (el) => el.child(div().text_size(11.5).text_color(t.dim).child("更新中…")))
      .when(source.error !== null, (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.blocked).tooltip(source.error ?? "").child(source.error ?? "")))
      .when(source.shown !== null && source.shown.warnings.length > 0, (el) => el.child(div().text_size(12).text_color(t.working).tooltip(source.shown?.warnings.join("\n") ?? "").child("⚠ 有 PR 查不到")))
      .child(div().flex_1())
      .child(button(t, "page-refresh", "重新整理", (_e, cx) => source.refresh(cx)));
    return v_flex()
      .id("page")
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.key(event, cx))
      .size_full()
      .min_h(0)
      .bg(t.background)
      .text_color(t.foreground)
      .child(header)
      .child(
        h_flex()
          .flex_1()
          .min_h(0)
          .child(h_flex().id("page-columns").flex_1().min_w(0).min_h(0).items_start().px(16).pb(12).gap(12).overflow_x_scrollbar().children(this.columns(t, cards, now)))
          .when(chosen !== null, (el) => el.child(this.detail(t, /** @type {CardView} */ (chosen), now))),
      );
  }
}
