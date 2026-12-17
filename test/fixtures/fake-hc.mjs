import { createInterface } from "node:readline";

const mode = process.argv[2] ?? "echo";
const lines = createInterface({ input: process.stdin });
/** @type {{ id: number, method: string, params: unknown }[]} */
const held = [];

if (mode === "linger") setInterval(() => {}, 1000);

lines.on("line", (line) => {
  const request = JSON.parse(line);
  if (mode === "silent") return;
  if (mode === "exit") process.exit(3);
  if (mode === "garbage") {
    process.stdout.write("not json\n");
    return;
  }
  if (mode === "reverse") {
    held.push(request);
    if (held.length < 2) return;
    for (const item of held.reverse()) process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: item.id, result: { method: item.method } })}\n`);
    return;
  }
  if (request.method === "fail") {
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, error: { code: -32000, message: "nope", data: { kind: "conflict" } } })}\n`);
    return;
  }
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, result: { method: request.method, params: request.params } })}\n`);
});
