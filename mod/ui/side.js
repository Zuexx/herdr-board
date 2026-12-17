import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { sideGroups, statusLine } from "../core/view.js";
import { button, columnColor, columnTitles, focusCard, liveTerminal, mark, openPage } from "./parts.js";

/** @import { NativeElement } from "gpui-kit" */
/** @import { CardView } from "../core/types.js" */
/** @import { Source } from "./source.js" */
/** @import { Theme } from "./parts.js" */

export class Side {
  /** @param {Source} source */
  constructor(source) {
    this.source = source;
  }

  /** @param {Theme} t @param {CardView} card @param {number} now @returns {NativeElement[]} */
  row(t, card, now) {
    const status = statusLine(card, now);
    const row = h_flex()
      .id(`side-${card.id}`)
      .h(30)
      .px(8)
      .gap(7)
      .rounded(7)
      .flex_none()
      .items_center()
      .hover((s) => s.bg(t.hover))
      .cursor_pointer()
      .tooltip(card.repo)
      .on_click(() => {
        if (!focusCard(card)) openPage(this.source.doc, card.id);
      })
      .child(div().flex_1().min_w(0).truncate().child(card.title))
      .when(card.column === "ready", (el) => el.child(button(t, `side-start-${card.id}`, "開工", (_e, cx) => this.source.act(["start", card.id], cx), { primary: true }).h(22).px(8)))
      .when(card.column !== "ready" && status !== "" && card.flag !== "blocked", (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(status)))
      .child(mark(t, card));
    const said = card.flag === "blocked" ? (liveTerminal(card)?.last_line ?? null) : null;
    if (said === null) return [row];
    return [
      row,
      div()
        .ml(12)
        .mr(8)
        .mb(4)
        .pl(8)
        .border_l(2)
        .border_color(t.blocked)
        .text_size(12)
        .text_color(t.muted)
        .truncate()
        .tooltip(said)
        .child(said),
    ];
  }

  /** @param {Theme} t */
  render(t) {
    const now = Date.now();
    const { groups, counts } = sideGroups(this.source.cards(now));
    const source = this.source;
    const heading = h_flex()
      .h(30)
      .mt(6)
      .mx(8)
      .px(8)
      .flex_none()
      .items_center()
      .gap(6)
      .text_size(11.5)
      .font_medium()
      .text_color(t.dim)
      .child("Board")
      .when(source.shown !== null && source.shown.warnings.length > 0, (el) => el.child(div().text_color(t.working).tooltip(source.shown?.warnings.join("\n") ?? "").child("⚠")))
      .child(div().flex_1())
      .child(
        h_flex()
          .id("side-open-page")
          .px(6)
          .h(22)
          .items_center()
          .rounded(6)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("打開整頁看板")
          .on_click(() => openPage(source.doc))
          .child("⤢"),
      );
    const body = groups.flatMap(({ column, cards }) => [
      h_flex()
        .mt(4)
        .h(26)
        .px(8)
        .gap(7)
        .flex_none()
        .items_center()
        .text_size(11.5)
        .text_color(columnColor(t, column))
        .child(div().font_medium().child(columnTitles[column]))
        .child(div().text_color(t.dim).child(String(cards.length))),
      ...cards.flatMap((card) => this.row(t, card, now)),
    ]);
    const empty =
      source.error !== null
        ? div().px(8).text_size(12).text_color(t.blocked).child(source.error)
        : source.shown === null
          ? div().px(8).text_size(12).text_color(t.dim).child("讀取中…")
          : groups.length === 0
            ? div().px(8).text_size(12).text_color(t.dim).child("沒有進行中的卡片。")
            : null;
    const more = (/** @type {"inbox" | "done"} */ column) =>
      h_flex()
        .id(`side-more-${column}`)
        .h(24)
        .px(6)
        .gap(5)
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => openPage(source.doc))
        .child(`▸ ${columnTitles[column]}`)
        .child(div().text_color(t.dim).child(String(counts[column])));
    return v_flex()
      .size_full()
      .min_h(0)
      .text_size(13)
      .text_color(t.foreground)
      .child(heading)
      .child(
        v_flex()
          .id("side-cards")
          .flex_1()
          .min_h(0)
          .px(8)
          .overflow_y_scrollbar()
          .mode("hover")
          .children(empty === null ? body : [empty]),
      )
      .child(h_flex().h(30).px(10).gap(6).flex_none().items_center().text_size(12).text_color(t.muted).child(more("inbox")).child(more("done")));
  }
}
