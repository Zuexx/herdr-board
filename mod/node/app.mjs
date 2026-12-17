import { execFile } from "node:child_process";
import { normalizeRepo } from "../core/cards.js";
import { BoardError } from "../core/errors.js";
import { coreTerminals } from "./doc.mjs";

/** @import { CoreClient } from "./core-client.mjs" */
/** @import { AppApi, SpaceRef } from "./deps.js" */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @param {string} what @param {unknown} value */
const badShape = (what, value) =>
  new BoardError("bad_response", `herdr-app ${what} 回的格式不對：${JSON.stringify(value)}。herdr-app 可能改了，對照 \`herdr-app commands\`。`);

/** @param {unknown} value @returns {SpaceRef[]} */
export const parseSpaces = (value) => {
  if (!isObject(value) || !Array.isArray(value.spaces)) throw badShape("ls", value);
  return value.spaces.flatMap((space) => {
    if (!isObject(space) || typeof space.id !== "string") throw badShape("ls", space);
    if (space.machine !== null && space.machine !== undefined) return [];
    return [{ id: space.id, folder: typeof space.folder === "string" ? normalizeRepo(space.folder) : null }];
  });
};

/** @param {unknown} value @returns {{ tab: string, terminal: string }} */
export const parseOpened = (value) => {
  if (!isObject(value) || typeof value.tab !== "string" || typeof value.terminal !== "string") throw badShape("tab.new", value);
  return { tab: value.tab, terminal: value.terminal };
};

/** @param {string} command @returns {(args: string[]) => Promise<unknown>} */
const runner = (command) => (args) =>
  new Promise((resolve, reject) => {
    execFile(command, args, { encoding: "utf8", windowsHide: true }, (error, stdout, stderr) => {
      /** @type {unknown} */
      let parsed = null;
      try {
        parsed = JSON.parse(stdout);
      } catch {
        parsed = null;
      }
      if (error) {
        const reason = isObject(parsed) && typeof parsed.error === "string" ? parsed.error : stderr.trim() || error.message;
        reject(new BoardError("app_failed", `herdr-app ${args.slice(0, 2).join(" ")} 失敗：${reason}。herdr-app 的視窗要開著。`, { args }));
        return;
      }
      if (parsed === null) {
        reject(badShape(args.slice(0, 2).join(" "), stdout));
        return;
      }
      resolve(parsed);
    });
  });

/** @param {{ client: CoreClient, command?: string }} options @returns {AppApi} */
export const herdrApp = ({ client, command = "herdr-app" }) => {
  const run = runner(command);
  /** @param {string} name @param {Record<string, unknown>} args */
  const act = (name, args) => run(["do", name, JSON.stringify(args)]);
  return {
    terminals: coreTerminals(client),
    spaces: async () => parseSpaces(await run(["ls"])),
    newSpace: async (folder) => {
      const result = await act("space.new", { folder, focus: false });
      if (!isObject(result) || typeof result.space !== "string") throw badShape("space.new", result);
      return result.space;
    },
    newTab: async (tab) => parseOpened(await act("tab.new", { ...tab })),
    label: async (terminal, labels) => {
      await client.call("terminal.label", { terminal, labels });
    },
    settleTab: async (tab) => {
      await act("tab.settle", { id: tab });
    },
  };
};
