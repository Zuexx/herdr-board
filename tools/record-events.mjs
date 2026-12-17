import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { localDataDir } from "../mod/node/data-dir.mjs";

const hcPath = process.env.HC_BIN ?? (process.platform === "win32" ? join(process.env.LOCALAPPDATA ?? "", "Programs", "herdr-core", "hc.exe") : "hc");
const outDir = process.argv[2] ?? join(localDataDir(), "events");
const restartDelayMs = 5000;

mkdirSync(outDir, { recursive: true });

/** @param {Date} now */
const fileFor = (now) => join(outDir, `${now.toISOString().slice(0, 10)}.jsonl`);

/** @param {string} kind @param {unknown} payload */
const record = (kind, payload) => {
  const now = new Date();
  appendFileSync(fileFor(now), `${JSON.stringify({ received_at: now.toISOString(), kind, payload })}\n`);
};

const follow = () => {
  const child = spawn(hcPath, ["events", "--json"], { stdio: ["ignore", "pipe", "pipe"] });
  let pending = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    pending += chunk;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const text = line.trim();
      if (!text) continue;
      try {
        record("event", JSON.parse(text));
      } catch {
        record("unparsed", text);
      }
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (text) => record("stderr", text));
  child.on("error", (error) => record("spawn-error", String(error)));
  child.on("close", (code) => {
    record("closed", { code });
    setTimeout(follow, restartDelayMs);
  });
};

record("started", { hcPath, outDir });
follow();
