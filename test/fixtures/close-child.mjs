import { join } from "node:path";
import { connectCore } from "../../mod/node/core-client.mjs";

const fake = join(import.meta.dirname, "fake-hc.mjs");
const client = connectCore({ command: process.execPath, args: [fake, "linger"], closeGraceMs: 200 });
await client.call("doc.get", { name: "x" });
client.close();
