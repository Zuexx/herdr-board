import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { connectCore, CoreError } from "../mod/node/core-client.mjs";

const fake = join(import.meta.dirname, "fixtures", "fake-hc.mjs");
/** @param {string} mode */
const connect = (mode) => connectCore({ command: process.execPath, args: [fake, mode] });

test("送出請求、依 id 收回結果", async () => {
  const client = connect("echo");
  assert.deepEqual(await client.call("doc.get", { name: "x" }), { method: "doc.get", params: { name: "x" } });
  client.close();
});

test("回應順序跟請求不同時照 id 配對", async () => {
  const client = connect("reverse");
  const [first, second] = await Promise.all([client.call("a", {}), client.call("b", {})]);
  assert.deepEqual([first, second], [{ method: "a" }, { method: "b" }]);
  client.close();
});

test("JSON-RPC 錯誤變成 CoreError，kind 取 error.data.kind", async () => {
  const client = connect("echo");
  await assert.rejects(client.call("fail", {}), (error) => error instanceof CoreError && error.kind === "conflict");
  client.close();
});

test("hc 中途結束時，還沒回的請求失敗", async () => {
  const client = connect("exit");
  await assert.rejects(client.call("a", {}), (error) => error instanceof CoreError && error.kind === "disconnected");
});

test("回了不是 JSON 的東西時失敗", async () => {
  const client = connect("garbage");
  await assert.rejects(client.call("a", {}), (error) => error instanceof CoreError && error.kind === "bad_response");
  client.close();
});

test("沒有 hc 時回 hc_unavailable", async () => {
  const client = connectCore({ command: "herdr-board-no-such-hc" });
  await assert.rejects(client.call("a", {}), (error) => error instanceof CoreError && error.kind === "hc_unavailable");
});

test("hc 一直不回：請求逾時失敗，不會卡住", { timeout: 5000 }, async () => {
  const client = connectCore({ command: process.execPath, args: [fake, "silent"], timeoutMs: 100 });
  await assert.rejects(client.call("doc.get", {}), (error) => error instanceof CoreError && error.kind === "timeout");
  client.close();
});

test("close 後 hc 不結束（收到 EOF 還在跑）：時間到就 kill，CLI 行程能結束", () => {
  const child = join(import.meta.dirname, "fixtures", "close-child.mjs");
  const result = spawnSync(process.execPath, [child], { timeout: 10_000, encoding: "utf8" });
  assert.equal(result.error, undefined, "CLI 行程沒有在 10 秒內結束");
  assert.equal(result.status, 0, result.stderr);
});
