import { CoreError } from "../mod/node/core-client.mjs";

/** @import { Board, Card, PullRequest } from "../mod/core/types.js" */
/** @import { Deps, NewTab, SpaceRef, Worktree } from "../mod/node/deps.js" */

export const now = 50_000_000;

/** @param {Partial<Card>} fields @returns {Card} */
export const card = (fields) => ({
  id: "c7f",
  title: "修 lint",
  repo: "D:\\repo",
  task: "把 lint 修好",
  agent: "claude",
  branch: null,
  kind: "feat",
  order: 0,
  created_at: 0,
  created_by: "user",
  state: "ready",
  claim: null,
  done_at: null,
  ...fields,
});

/** @param {Card[]} cards @returns {Board} */
export const board = (cards) => ({ schema: 1, cards });

export const fakeDoc = () => {
  /** @type {Map<string, { value: unknown, version: number }>} */
  const docs = new Map();
  let conflicts = 0;
  /** @type {((name: string) => void) | null} */
  let beforeSet = null;
  /** @type {(() => void) | null} */
  let afterGet = null;
  let sets = 0;
  const api = {
    /** @param {string} name */
    get: async (name) => {
      const read = structuredClone(docs.get(name) ?? { value: null, version: 0 });
      const hook = afterGet;
      afterGet = null;
      hook?.();
      return read;
    },
    /** @param {string} name @param {unknown} value @param {number} version */
    set: async (name, value, version) => {
      sets++;
      beforeSet?.(name);
      if (conflicts > 0) {
        conflicts--;
        throw new CoreError("conflict", "fake conflict");
      }
      const current = docs.get(name) ?? { value: null, version: 0 };
      if (current.version !== version) throw new CoreError("conflict", `at ${current.version}, not ${version}`);
      docs.set(name, { value: structuredClone(value), version: version + 1 });
      return { version: version + 1 };
    },
  };
  return {
    api,
    /** @param {string} name @param {unknown} value */
    put: (name, value) => docs.set(name, { value: structuredClone(value), version: (docs.get(name)?.version ?? 0) + 1 }),
    /** @param {string} name */
    value: (name) => docs.get(name)?.value ?? null,
    /** @param {number} count */
    conflictTimes: (count) => {
      conflicts = count;
    },
    /** @param {(name: string) => void} hook */
    beforeSet: (hook) => {
      beforeSet = hook;
    },
    /** @param {() => void} hook */
    afterFirstGet: (hook) => {
      afterGet = hook;
    },
    sets: () => sets,
  };
};

/** @param {{ terminals?: unknown[], spaces?: SpaceRef[], failOn?: string | null }} [options] */
export const fakeApp = (options = {}) => {
  /** @type {unknown[]} */
  const terminals = [...(options.terminals ?? [])];
  /** @type {SpaceRef[]} */
  const spaces = [...(options.spaces ?? [])];
  /** @type {string[][]} */
  const calls = [];
  let fail = options.failOn ?? null;
  let next = 1;
  /** @param {string} step */
  const maybeFail = (step) => {
    if (fail === step) {
      fail = null;
      throw new Error(`fake ${step} failed`);
    }
  };
  /** @type {Deps["app"]} */
  const api = {
    terminals: async () => {
      calls.push(["terminals"]);
      return structuredClone(terminals);
    },
    spaces: async () => {
      calls.push(["spaces"]);
      return structuredClone(spaces);
    },
    newSpace: async (folder) => {
      calls.push(["newSpace", folder]);
      maybeFail("newSpace");
      const id = `sp${next++}`;
      spaces.push({ id, folder });
      return id;
    },
    newTab: async (/** @type {NewTab} */ tab) => {
      calls.push(["newTab", JSON.stringify(tab)]);
      maybeFail("newTab");
      const id = next++;
      terminals.push({ address: `t${id}`, state: "live", status: null, labels: { "herdr.tab": `tb${id}`, "herdr.space": tab.space } });
      return { tab: `tb${id}`, terminal: `t${id}` };
    },
    label: async (terminal, labels) => {
      calls.push(["label", terminal, JSON.stringify(labels)]);
      maybeFail("label");
      const found = /** @type {{ address: string, labels: Record<string, string> } | undefined} */ (
        terminals.find((raw) => /** @type {{ address: string }} */ (raw).address === terminal)
      );
      if (found) Object.assign(found.labels, labels);
    },
    settleTab: async (tab) => {
      calls.push(["settleTab", tab]);
    },
  };
  return {
    api,
    calls,
    terminals,
    /** @param {string} step */
    failOn: (step) => {
      fail = step;
    },
  };
};

/** @param {{ worktrees?: Worktree[], branches?: string[], failOn?: string | null }} [options] */
export const fakeGit = (options = {}) => {
  /** @type {Worktree[]} */
  const worktrees = [...(options.worktrees ?? [])];
  const branches = new Set(options.branches ?? []);
  /** @type {string[][]} */
  const calls = [];
  let fail = options.failOn ?? null;
  /** @type {Deps["git"]} */
  const api = {
    toplevel: async (cwd) => cwd.replace(/[\\/]sub$/, ""),
    worktrees: async () => structuredClone(worktrees),
    branchExists: async (_repo, branch) => branches.has(branch),
    defaultBase: async () => "origin/main",
    prune: async (repo) => {
      calls.push(["prune", repo]);
      for (let index = worktrees.length - 1; index >= 0; index--) if (worktrees[index]?.prunable) worktrees.splice(index, 1);
    },
    addWorktree: async (repo, path, branch, base) => {
      calls.push(["addWorktree", repo, path, branch, String(base)]);
      if (fail === "addWorktree") {
        fail = null;
        throw new Error("fake addWorktree failed");
      }
      branches.add(branch);
      worktrees.push({ path, branch });
    },
  };
  return {
    api,
    calls,
    /** @param {string} step */
    failOn: (step) => {
      fail = step;
    },
  };
};

/** @param {Partial<Deps> & { prs?: Record<string, PullRequest | null> }} [overrides] */
export const fakeDeps = (overrides = {}) => {
  /** @type {Record<string, unknown>[]} */
  const events = [];
  /** @type {Board[]} */
  const backups = [];
  const { prs = {}, ...rest } = overrides;
  /** @type {Deps} */
  const deps = {
    doc: fakeDoc().api,
    app: fakeApp().api,
    git: fakeGit().api,
    platform: { findPullRequest: async ({ branch }) => prs[branch] ?? null },
    programs: {
      keys: async () => ["claude"],
      argv: async (agent) => {
        if (agent === "claude") return ["cswitch", "run", "--"];
        throw new Error(`unknown agent ${agent}`);
      },
    },
    store: {
      backupDir: "D:\\data\\backup",
      event: async (record) => {
        events.push(record);
      },
      backup: async (value) => {
        backups.push(structuredClone(value));
      },
    },
    now: () => now,
    random: () => 0.5,
    actor: "user",
    cwd: "D:\\repo",
    names: { board: "herdr-board", archive: "herdr-board-archive" },
    ...rest,
  };
  return { deps, events, backups };
};
