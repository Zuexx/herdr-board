import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, Textarea, TextareaState } from "gpui-base";
import { closeOverlay } from "herdr";
import { board, messageOf } from "./cli.js";
import { button } from "./parts.js";

/** @import { AsyncContext, Context, FocusHandle, KeyEvent } from "gpui-kit" */
/** @import { InputState as Field, TextareaState as Area } from "gpui-base" */
/** @import { CardKind } from "../core/types.js" */
/** @import { Theme } from "./parts.js" */

/** @typedef {{ part: "dialog", form: "add" | "edit", overlay: string, doc?: string, id?: string, repo?: string, card?: { title: string, task: string, repo: string, agent: string, kind: CardKind } }} DialogProps */

export class Dialog {
  /** @param {DialogProps} props @param {AsyncContext} cx */
  constructor(props, cx) {
    this.props = props;
    const card = props.card;
    /** @type {Field} */
    this.title = InputState.new({ placeholder: "要做什麼", value: card?.title ?? "" });
    /** @type {Field} */
    this.repo = InputState.new({ placeholder: "D:\\repo", value: card?.repo ?? props.repo ?? "" });
    /** @type {Field} */
    this.agent = InputState.new({ placeholder: "programs.json 的 key，空的用預設", value: card?.agent ?? "" });
    /** @type {Area} */
    this.task = TextareaState.new({ placeholder: "給 agent 的第一句話（Markdown）", value: card?.task ?? "", rows: 5 });
    /** @type {CardKind} */
    this.kind = card?.kind ?? "feat";
    /** @type {string | null} */
    this.error = null;
    this.saving = false;
    /** @type {FocusHandle} */
    this.handle = cx.focus_handle();
    this.title.on("submit", (_e, cx) => this.submit(cx));
    this.repo.on("submit", (_e, cx) => this.submit(cx));
    this.title.focus();
    cx.timer.after(300, () => this.title.focus());
  }

  close() {
    closeOverlay(this.props.overlay);
  }

  args() {
    const fields = [`--title=${this.title.value().trim()}`, `--repo=${this.repo.value().trim()}`];
    if (this.props.form === "add") return ["add", ...fields];
    return ["edit", this.props.id ?? "", ...fields, `--task=${this.task.value()}`, `--agent=${this.agent.value().trim()}`, `--kind=${this.kind}`];
  }

  /** @param {Context} cx */
  submit(cx) {
    if (this.saving) return;
    if (this.title.value().trim() === "" || this.repo.value().trim() === "") {
      this.error = "標題和 repo 都要填。";
      cx.notify();
      return;
    }
    this.saving = true;
    this.error = null;
    cx.notify();
    const doc = this.props.doc ?? null;
    const args = this.args();
    cx.spawn(async (cx) => {
      try {
        await board(doc, args);
        this.close();
      } catch (error) {
        this.error = messageOf(error);
        this.saving = false;
        cx.notify();
      }
    });
  }

  /** @param {KeyEvent} event @param {Context} cx */
  key(event, cx) {
    if (event.key !== "escape") return;
    this.close();
    cx.stop_propagation();
  }

  /** @param {Theme} t */
  render(t) {
    const label = (/** @type {string} */ text) => div().pt(12).pb(6).text_size(11.5).text_color(t.dim).child(text);
    const box = (/** @type {import("gpui-kit").NativeElement} */ el) => el.px(10).rounded(8).border_1().border_color(t.input ?? t.border).bg(t.background).text_size(12.8).text_color(t.foreground);
    const editing = this.props.form === "edit";
    const kindChip = (/** @type {CardKind} */ kind) =>
      h_flex()
        .id(`dialog-kind-${kind}`)
        .h(26)
        .px(10)
        .items_center()
        .rounded(6)
        .border_1()
        .border_color(this.kind === kind ? t.accent : (t.input ?? t.border))
        .text_size(12)
        .cursor_pointer()
        .on_click((_e, cx) => {
          this.kind = kind;
          cx.notify();
        })
        .child(kind);
    return v_flex()
      .id("dialog")
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.key(event, cx))
      .w_full()
      .p(18)
      .bg(t.popover ?? t.background)
      .text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(editing ? "編輯卡片" : "快速新增")).child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(label("標題"))
      .child(box(Input.new(this.title).h(34)))
      .child(label("repo"))
      .child(box(Input.new(this.repo).h(34)))
      .when(editing, (el) =>
        el
          .child(label("說明"))
          .child(box(Textarea.new(this.task).py(6)))
          .child(label("agent"))
          .child(box(Input.new(this.agent).h(34)))
          .child(label("種類"))
          .child(h_flex().gap(6).child(kindChip("feat")).child(kindChip("fix"))),
      )
      .when(this.error !== null, (el) => el.child(div().pt(10).text_size(12).text_color(t.blocked).child(this.error ?? "")))
      .child(
        h_flex()
          .pt(18)
          .gap(8)
          .justify_end()
          .child(button(t, "dialog-cancel", "取消", () => this.close()))
          .child(button(t, "dialog-save", this.saving ? "存檔中…" : editing ? "存檔" : "加進 Inbox", (_e, cx) => this.submit(cx), { primary: true })),
      );
  }
}
