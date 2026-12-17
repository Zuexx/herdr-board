import { spawn } from "node:child_process";

export class CoreError extends Error {
  /** @param {string} kind @param {string} message @param {unknown} [data] */
  constructor(kind, message, data) {
    super(message);
    this.name = "CoreError";
    this.kind = kind;
    this.data = data;
  }
}

/** @typedef {{ call: (method: string, params: Record<string, unknown>) => Promise<unknown>, close: () => void }} CoreClient */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @param {{ command?: string, args?: string[], timeoutMs?: number, closeGraceMs?: number }} [options] @returns {CoreClient} */
export const connectCore = ({ command = "hc", args = ["connect"], timeoutMs = 30_000, closeGraceMs = 2_000 } = {}) => {
  /** @type {import("node:child_process").ChildProcessWithoutNullStreams | null} */
  let child = null;
  let nextId = 1;
  let buffer = "";
  /** @type {CoreError | null} */
  let failure = null;
  /** @type {Map<number, { resolve: (value: unknown) => void, reject: (error: Error) => void }>} */
  const pending = new Map();

  /** @param {CoreError} error */
  const failAll = (error) => {
    failure = error;
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };

  /** @param {string} line */
  const receive = (line) => {
    if (line.trim() === "") return;
    /** @type {unknown} */
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      failAll(new CoreError("bad_response", `hc connect 回了不是 JSON 的一行：${line}`));
      return;
    }
    if (!isObject(message) || typeof message.id !== "number") return;
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (isObject(message.error)) {
      const data = isObject(message.error.data) ? message.error.data : {};
      const kind = typeof data.kind === "string" ? data.kind : `rpc_${String(message.error.code)}`;
      waiter.reject(new CoreError(kind, String(message.error.message ?? kind), data));
    } else {
      waiter.resolve(message.result);
    }
  };

  const start = () => {
    const spawned = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    spawned.stdout.setEncoding("utf8");
    spawned.stdout.on("data", (/** @type {string} */ chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) receive(line);
    });
    let stderr = "";
    spawned.stderr.setEncoding("utf8");
    spawned.stderr.on("data", (/** @type {string} */ chunk) => {
      stderr += chunk;
    });
    spawned.stdin.on("error", () => {});
    spawned.on("error", (error) => {
      failAll(new CoreError("hc_unavailable", `跑不了 ${command}：${error.message}。確認 herdr-core 有裝、hc 在 PATH 上，或設 HC_BIN。`));
    });
    spawned.on("close", (code) => {
      if (pending.size > 0) failAll(new CoreError("disconnected", `hc connect 結束了（exit ${code}）還有請求沒回：${stderr.trim()}`));
      child = null;
    });
    return spawned;
  };

  return {
    call: (method, params) => {
      if (failure) return Promise.reject(failure);
      child ??= start();
      const id = nextId++;
      const running = child;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (!pending.delete(id)) return;
          reject(new CoreError("timeout", `hc connect 的 ${method} ${timeoutMs}ms 沒有回應。herdr-core 可能卡住了，用 \`hc ls\` 確認它還活著。`));
        }, timeoutMs);
        pending.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        running.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      });
    },
    close: () => {
      const closing = child;
      if (closing === null) return;
      closing.stdin.end();
      const killer = setTimeout(() => closing.kill(), closeGraceMs);
      killer.unref();
      closing.once("close", () => clearTimeout(killer));
    },
  };
};
