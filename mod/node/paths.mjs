import { posix, win32 } from "node:path";
import { isWindowsPath } from "../core/cards.js";

/** @param {string} path */
export const pathFor = (path) => (isWindowsPath(path) ? win32 : posix);
