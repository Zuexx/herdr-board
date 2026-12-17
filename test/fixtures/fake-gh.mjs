import { readFileSync } from "node:fs";
import { join } from "node:path";

const mode = process.env.FAKE_GH_MODE ?? "open";
const args = process.argv.slice(2);
if (mode === "auth") {
  process.stderr.write("To get started with GitHub CLI, please run:  gh auth login\n");
  process.exit(4);
}
if (mode === "fail") {
  process.stderr.write("no git remotes found\n");
  process.exit(1);
}
if (args[0] !== "pr" || args[1] !== "list" || args[3] !== "feat/x") {
  process.stderr.write(`unexpected args ${JSON.stringify(args)}\n`);
  process.exit(2);
}
const fixtures = JSON.parse(readFileSync(join(import.meta.dirname, "gh-pr-list.json"), "utf8"));
process.stdout.write(JSON.stringify(fixtures.open_ci_failed));
