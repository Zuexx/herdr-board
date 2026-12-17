import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const coreDir = join(import.meta.dirname, "..", "mod", "core");

/** @param {string} source */
export const forbiddenImports = (source) => {
  const patterns = [
    /\b(?:import|export)\b[^;'"]*?\bfrom\s*["']([^"']*)["']/g,
    /\bimport\s*["']([^"']*)["']/g,
    /\bimport\s*\(\s*([^)]*)\)/g,
  ];
  /** @type {string[]} */
  const found = [];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const specifier = (match[1] ?? "").trim().replace(/^["']|["']$/g, "");
      if (!specifier.startsWith("./") && !specifier.startsWith("../")) found.push(specifier);
    }
  }
  return found;
};

/** @param {string} dir @returns {string[]} */
const jsFiles = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? jsFiles(join(dir, entry.name)) : entry.name.endsWith(".js") ? [join(dir, entry.name)] : [],
      )
    : [];

test("mod/core 只 import 相對路徑", () => {
  const offenders = jsFiles(coreDir).flatMap((file) =>
    forbiddenImports(readFileSync(file, "utf8")).map((specifier) => `${relative(coreDir, file)} → ${specifier}`),
  );
  assert.deepEqual(
    offenders,
    [],
    "mod/core 是 node CLI 和 mod 共用的純邏輯，不能 import node:*、herdr、gpui-kit 或任何套件。要碰外面的程式放 mod/node/（node）或 mod/main.js（mod），用參數傳進 core 的函式。",
  );
});

test("相對路徑合法", () => {
  assert.deepEqual(forbiddenImports(`import { a } from "./a.js";\nexport { b } from "../b.js";\nimport "./side.js";\nconst c = import("./c.js");`), []);
});

test("node、herdr、gpui-kit、套件、動態 import 都擋", () => {
  const source = [
    `import { readFileSync } from "node:fs";`,
    `import * as h from 'herdr';`,
    `import {\n  div,\n} from "gpui-kit";`,
    `export * from "lodash";`,
    `import "path";`,
    `const m = await import("node:child_process");`,
    `const n = await import(name);`,
  ].join("\n");
  assert.deepEqual(forbiddenImports(source).sort(), ["gpui-kit", "herdr", "lodash", "name", "node:child_process", "node:fs", "path"]);
});
