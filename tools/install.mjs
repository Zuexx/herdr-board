import { cp, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const preserved = ["jsconfig.json", "gpui-kit.d.ts"];

/** @param {string} path */
const exists = async (path) =>
  stat(path).then(
    () => true,
    () => false,
  );

const retryable = new Set(["EPERM", "EBUSY", "EACCES"]);

/** @param {(from: string, to: string) => Promise<void>} move @param {number} delayMs */
const retrying = (move, delayMs) => async (/** @type {string} */ from, /** @type {string} */ to) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await move(from, to);
    } catch (error) {
      const code = /** @type {NodeJS.ErrnoException} */ (error).code ?? "";
      if (!retryable.has(code) || attempt >= 5) throw error;
      await new Promise((done) => setTimeout(done, delayMs * attempt));
    }
  }
};

/** @param {{ source: string, target: string, rename?: (from: string, to: string) => Promise<void>, retryDelayMs?: number }} options */
export const install = async ({ source, target, rename: move = rename, retryDelayMs = 100 }) => {
  const swap = retrying(move, retryDelayMs);
  const staging = `${target}.installing`;
  const old = `${target}.old`;
  if (!(await exists(target)) && (await exists(old))) await swap(old, target);
  await rm(staging, { recursive: true, force: true });
  await rm(old, { recursive: true, force: true });
  await cp(source, staging, { recursive: true });
  const replacing = await exists(target);
  if (replacing) {
    for (const name of preserved) {
      if ((await exists(join(target, name))) && !(await exists(join(staging, name)))) await cp(join(target, name), join(staging, name));
    }
    await swap(target, old);
  }
  try {
    await swap(staging, target);
  } catch (error) {
    if (replacing) await swap(old, target);
    throw error;
  }
  if (replacing) await rm(old, { recursive: true, force: true });
};

/** @param {NodeJS.ProcessEnv} env */
export const defaultTarget = (env) => join(env.HERDR_APP_HOME ?? join(homedir(), ".config", "herdr-app"), "mods", "herdr-board");

export const defaultSource = resolve(import.meta.dirname, "..", "mod");

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const target = process.argv[2] ?? defaultTarget(process.env);
  install({ source: defaultSource, target }).then(
    () => process.stdout.write(`installed ${defaultSource} -> ${target}\n`),
    (error) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
