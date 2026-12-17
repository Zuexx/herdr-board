import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @param {unknown} node @param {Record<string, unknown>} content @returns {{ node: unknown, found: boolean }} */
const replaceAgents = (node, content) => {
  if (!isObject(node)) return { node, found: false };
  if (node.id === "agents" && node.type === "block") return { node: { ...node, content }, found: true };
  if (!Array.isArray(node.children)) return { node, found: false };
  let found = false;
  const children = node.children.map((child) => {
    const result = replaceAgents(child, content);
    found ||= result.found;
    return result.node;
  });
  return { node: { ...node, children }, found };
};

/** @param {unknown} layout @param {{ doc: string | null }} options */
export const patchLayout = (layout, { doc }) => {
  const props = doc === null ? { part: "side" } : { part: "side", doc };
  const { node, found } = replaceAgents(layout, { mod: "herdr-board", props });
  if (!found) {
    throw new Error("版面裡找不到 id 是 agents 的 block。herdr-app 的 main 版面可能改了：打開 layouts/main.json 找側欄的 Agents 區塊，更新 tools/layout.mjs 找的 id。");
  }
  return node;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values } = parseArgs({ options: { doc: { type: "string" }, as: { type: "string", default: "herdr-board" } } });
  const layouts = join(process.env.HERDR_APP_HOME ?? join(homedir(), ".config", "herdr-app"), "layouts");
  const target = join(layouts, `${values.as}.json`);
  readFile(join(layouts, "main.json"), "utf8")
    .then((text) => writeFile(target, `${JSON.stringify(patchLayout(JSON.parse(text), { doc: values.doc ?? null }), null, 2)}\n`))
    .then(
      () => process.stdout.write(`寫好 ${target}。換過去：herdr-app do layout.switch '{"name":"${values.as}"}'\n`),
      (error) => {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
      },
    );
}
