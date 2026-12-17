import { View, div } from "gpui-kit";
import { props } from "herdr";
import { Dialog } from "./ui/dialog.js";
import { Page } from "./ui/page.js";
import { palette } from "./ui/parts.js";
import { Side } from "./ui/side.js";
import { Source } from "./ui/source.js";

/** @import { AsyncContext } from "gpui-kit" */

export default class Board extends View {
  /** @param {unknown} _props @param {AsyncContext} cx */
  init(_props, cx) {
    const given = props() ?? {};
    const doc = typeof given.doc === "string" ? given.doc : null;
    if (given.part === "dialog") {
      this.view = new Dialog(given, cx);
      return;
    }
    this.source = new Source(doc, cx, { effects: given.part === "side" });
    this.view = given.part === "page" ? new Page(this.source, typeof given.select === "string" ? given.select : null, cx) : new Side(this.source);
  }

  close() {
    this.source?.close();
  }

  render() {
    return this.view === undefined ? div() : this.view.render(palette());
  }
}
