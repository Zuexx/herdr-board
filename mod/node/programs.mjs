import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { BoardError } from "../core/errors.js";

/** @import { Programs } from "./deps.js" */

export const defaultProgramsFile = () => join(homedir(), ".config", "herdr-app", "programs.json");

/** @param {string} file @returns {Promise<Map<string, string[]>>} */
const load = async (file) => {
  /** @param {string} problem */
  const invalid = (problem) =>
    new BoardError("invalid_programs", `${file} ${problem}。格式是 {"programs": {"<key>": {"run": ["指令", ...]}}}，在 herdr-app 的設定裡修好再重跑。`, { file });
  let parsed;
  try {
    parsed = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    throw invalid(`讀不到或不是 JSON（${/** @type {Error} */ (error).message}）`);
  }
  const programs = parsed?.programs;
  if (typeof programs !== "object" || programs === null || Array.isArray(programs)) throw invalid("沒有 programs 物件");
  /** @type {Map<string, string[]>} */
  const runs = new Map();
  for (const [key, program] of Object.entries(programs)) {
    const run = program?.run;
    if (!Array.isArray(run) || run.length === 0 || !run.every((part) => typeof part === "string")) {
      throw invalid(`的 programs.${key}.run 要是非空的字串陣列`);
    }
    runs.set(key, run);
  }
  return runs;
};

/** @param {string} file @returns {Programs} */
export const readPrograms = (file) => ({
  keys: async () => [...(await load(file)).keys()],
  argv: async (agent) => {
    const runs = await load(file);
    const run = runs.get(agent);
    if (run === undefined) throw unknownAgent(agent, [...runs.keys()]);
    return run;
  },
});

/** @param {string} agent @param {string[]} keys */
export const unknownAgent = (agent, keys) =>
  new BoardError("unknown_agent", `programs.json 沒有 agent「${agent}」。可用的有：${keys.join("、")}。`, { agent, available: keys });
