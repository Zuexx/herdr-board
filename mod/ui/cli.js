import { appHome, exec } from "herdr";

/** @param {string} stderr */
export const errorText = (stderr) => {
  try {
    const parsed = JSON.parse(stderr);
    if (typeof parsed?.hint === "string") return parsed.hint;
  } catch {}
  return stderr.trim() || "board.mjs 沒說原因就失敗了。";
};

/** @param {string | null} doc @param {string[]} args @returns {Promise<string>} */
export const board = async (doc, args) => {
  const script = `${appHome()}/mods/herdr-board/board.mjs`;
  const result = await exec("node", [script, ...(doc === null ? [] : ["--doc", doc]), ...args], { timeout: 120_000 });
  if (result.code !== 0) throw new Error(errorText(result.stderr));
  return result.stdout;
};

/** @param {unknown} error */
export const messageOf = (error) => (error instanceof Error ? error.message : String(error));
