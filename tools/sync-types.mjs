import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const typeFiles = ["herdr.d.ts", "gpui-kit.d.ts"];

const { values } = parseArgs({
  options: {
    check: { type: "boolean", default: false },
    from: { type: "string" },
    to: { type: "string" },
  },
});

const from = values.from ?? process.env.HERDR_APP_HOME ?? join(homedir(), ".config", "herdr-app");
const to = values.to ?? resolve(import.meta.dirname, "..", "types");

/** @param {string} path */
const readLf = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

if (!typeFiles.every((name) => existsSync(join(from, name)))) {
  console.log(`skip：本機沒有 herdr-app 的型別檔（${from}），沒有比對 types/。`);
  process.exit(0);
}

if (values.check) {
  const stale = typeFiles.filter((name) => !existsSync(join(to, name)) || readLf(join(from, name)) !== readLf(join(to, name)));
  if (stale.length > 0) {
    console.error(`herdr 更新了（${stale.join("、")} 跟 ${from} 不同）。跑 \`node tools/sync-types.mjs\` 再重跑 \`npm run typecheck\`，型別錯誤照新的 API 修。`);
    process.exit(1);
  }
  console.log(`types/ 跟 ${from} 一致。`);
  process.exit(0);
}

mkdirSync(to, { recursive: true });
for (const name of typeFiles) writeFileSync(join(to, name), readLf(join(from, name)));
console.log(`已從 ${from} 複製 ${typeFiles.join("、")} 到 ${to}。`);
