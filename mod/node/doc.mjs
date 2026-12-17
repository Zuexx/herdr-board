import { CoreError } from "./core-client.mjs";

/** @import { CoreClient } from "./core-client.mjs" */
/** @import { DocApi } from "./deps.js" */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** @param {string} method @param {unknown} result */
const badShape = (method, result) =>
  new CoreError("bad_response", `${method} 回的格式不對：${JSON.stringify(result)}。hc 的 API 可能改了，對照 \`hc schema\`。`);

/** @param {CoreClient} client @returns {DocApi} */
export const coreDoc = (client) => ({
  get: async (name) => {
    const result = await client.call("doc.get", { name });
    if (!isObject(result) || typeof result.version !== "number" || !("value" in result)) throw badShape("doc.get", result);
    return { value: result.value, version: result.version };
  },
  set: async (name, value, version) => {
    const result = await client.call("doc.set", { name, value, version });
    if (!isObject(result) || typeof result.version !== "number") throw badShape("doc.set", result);
    return { version: result.version };
  },
});

/** @param {CoreClient} client @returns {() => Promise<unknown[]>} */
export const coreTerminals = (client) => async () => {
  const result = await client.call("terminal.list", { all: true });
  if (!isObject(result) || !Array.isArray(result.terminals)) throw badShape("terminal.list", result);
  return result.terminals;
};
