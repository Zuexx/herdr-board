import type { Board, PullRequest } from "../core/types.js";

export interface DocApi {
  get(name: string): Promise<{ value: unknown; version: number }>;
  set(name: string, value: unknown, version: number): Promise<{ version: number }>;
}

export interface SpaceRef {
  id: string;
  folder: string | null;
}

export interface NewTab {
  name: string;
  space: string;
  folder: string;
  argv: string[];
  task: string;
  focus: boolean;
}

export interface AppApi {
  terminals(): Promise<unknown[]>;
  spaces(): Promise<SpaceRef[]>;
  newSpace(folder: string): Promise<string>;
  newTab(tab: NewTab): Promise<{ tab: string; terminal: string }>;
  label(terminal: string, labels: Record<string, string>): Promise<void>;
  settleTab(tab: string): Promise<void>;
}

export interface Worktree {
  path: string;
  branch: string | null;
  prunable?: true;
}

export interface GitApi {
  toplevel(cwd: string): Promise<string>;
  worktrees(repo: string): Promise<Worktree[]>;
  branchExists(repo: string, branch: string): Promise<boolean>;
  defaultBase(repo: string): Promise<string>;
  prune(repo: string): Promise<void>;
  addWorktree(repo: string, path: string, branch: string, base: string | null): Promise<void>;
}

export interface Platform {
  findPullRequest(query: { repo: string; branch: string }): Promise<PullRequest | null>;
}

export interface Programs {
  keys(): Promise<string[]>;
  argv(agent: string): Promise<string[]>;
}

export interface StoreEvent {
  kind: string;
  at: number;
  [field: string]: unknown;
}

export interface Store {
  backupDir: string;
  event(record: StoreEvent): Promise<void>;
  backup(board: Board): Promise<void>;
}

export interface Deps {
  doc: DocApi;
  app: AppApi;
  git: GitApi;
  platform: Platform;
  programs: Programs;
  store: Store;
  now(): number;
  random(): number;
  actor: string;
  cwd: string;
  names: { board: string; archive: string };
}
