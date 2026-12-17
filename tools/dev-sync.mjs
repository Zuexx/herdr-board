import { watch } from "node:fs";
import { cp, mkdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { defaultSource, defaultTarget, install, preserved } from "./install.mjs";

/**
 * @param {number} delayMs
 * @param {(paths: string[]) => void} flush
 */
export const batcher = (delayMs, flush) => {
  /** @type {Set<string>} */
  let pending = new Set();
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  /** @param {string} path */
  return (path) => {
    pending.add(path);
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      const paths = [...pending];
      pending = new Set();
      timer = null;
      flush(paths);
    }, delayMs);
  };
};

/** @param {{ source: string, target: string, paths: string[] }} options */
export const syncPaths = async ({ source, target, paths }) => {
  for (const path of paths) {
    if (preserved.includes(path)) continue;
    const from = join(source, path);
    const to = join(target, path);
    const found = await stat(from).catch(() => null);
    if (found === null) await rm(to, { recursive: true, force: true });
    else if (found.isFile()) {
      await mkdir(dirname(to), { recursive: true });
      await cp(from, to);
    }
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const target = process.argv[2] ?? defaultTarget(process.env);
  await install({ source: defaultSource, target });
  process.stdout.write(`watching ${defaultSource} -> ${target}\n`);
  const add = batcher(200, (paths) => {
    syncPaths({ source: defaultSource, target, paths }).then(
      () => process.stdout.write(`synced ${paths.join(", ")}\n`),
      (error) => process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`),
    );
  });
  watch(defaultSource, { recursive: true }, (_event, name) => {
    if (name) add(name.replaceAll("\\", "/"));
  });
}
