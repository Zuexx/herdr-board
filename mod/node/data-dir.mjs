import { homedir } from "node:os";
import { posix, win32 } from "node:path";

/** @param {{ platform: NodeJS.Platform, env: Record<string, string | undefined>, home: string }} where */
export const dataDir = ({ platform, env, home }) => {
  if (platform === "win32") return win32.join(env.LOCALAPPDATA ?? win32.join(home, "AppData", "Local"), "herdr-board");
  return posix.join(env.XDG_STATE_HOME ?? posix.join(home, "Library", "Application Support"), "herdr-board");
};

/** @param {Record<string, string | undefined>} [env] */
export const localDataDir = (env = process.env) => dataDir({ platform: process.platform, env, home: homedir() });
