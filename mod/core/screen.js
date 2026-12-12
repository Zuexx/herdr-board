const maxLength = 200;
const rule = /^─{3,}/;
const said = /^● /;
const toolCall = /^● [\w.:-]+\(/;
const menuFirst = /^\s*❯\s*1\.\s/;

/** @param {string} line */
const cap = (line) => (line.length > maxLength ? line.slice(0, maxLength) : line);

/** @param {string[]} lines @param {number} end */
const lastFilled = (lines, end) => {
  for (let i = end - 1; i >= 0; i -= 1) {
    const line = lines[i]?.trim() ?? "";
    if (line !== "") return line;
  }
  return null;
};

/** @param {string[]} lines @param {number} start */
const paragraph = (lines, start) => {
  const parts = [(lines[start] ?? "").replace(said, "").trim()];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line.trim() === "" || !/^\s/.test(line)) break;
    parts.push(line.trim());
  }
  return parts.join(" ");
};

/** @param {string} text @returns {string | null} */
export const lastLine = (text) => {
  const lines = text.split(/\r?\n/).map((line) => line.trimEnd());
  const menu = lines.findIndex((line) => menuFirst.test(line));
  if (menu >= 0) {
    const question = lastFilled(lines, menu);
    return question === null ? null : cap(question);
  }
  let end = lines.length;
  for (let i = lines.length - 1; i > 0; i -= 1) {
    if ((lines[i] ?? "").startsWith("❯") && rule.test(lines[i - 1] ?? "")) {
      end = i - 1;
      break;
    }
  }
  for (let i = end - 1; i >= 0; i -= 1) {
    const line = lines[i] ?? "";
    if (said.test(line) && !toolCall.test(line)) return cap(paragraph(lines, i));
  }
  const fallback = lastFilled(lines, end);
  return fallback === null ? null : cap(fallback);
};
