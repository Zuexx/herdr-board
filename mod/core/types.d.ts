export type CardState = "inbox" | "ready";
export type CardKind = "feat" | "fix";

export interface Claim {
  by: string;
  at: number;
  terminal: string | null;
}

export interface Card {
  id: string;
  title: string;
  repo: string;
  task: string;
  agent: string;
  branch: string | null;
  kind: CardKind;
  order: number;
  created_at: number;
  created_by: string;
  state: CardState;
  claim: Claim | null;
  done_at: number | null;
}

export interface Board {
  schema: 1;
  cards: Card[];
}

export interface NewCard {
  title: string;
  repo: string;
  task?: string;
  agent?: string;
  kind?: CardKind;
  ready?: boolean;
}

export type CardPatch = Partial<Pick<Card, "title" | "repo" | "task" | "agent" | "kind">>;

export type Column = "inbox" | "ready" | "running" | "needs_human" | "review" | "done";
export type Flag = "blocked" | "done" | "ci_failed" | "idle" | "lease_expired" | "terminal_missing";

export type AgentStatus = "working" | "blocked" | "done" | "idle";

export interface PullRequest {
  state: "open" | "merged" | "closed";
  checks: "pass" | "fail" | "pending" | "none";
  review: "approved" | "changes" | "none";
  url: string;
  merged_at: number | null;
}

export interface CardTerminal {
  terminal: string;
  tab: string | null;
  status: AgentStatus | null;
  since: number | null;
  alive: boolean;
  finished_at: number | null;
  last_line: string | null;
}

export interface Placement {
  column: Column;
  flag: Flag | null;
}

export interface CardView extends Card, Placement {
  terminals: CardTerminal[];
  pr: PullRequest | null | "unknown";
}

export interface BoardView {
  cards: CardView[];
  warnings: string[];
  backup_dir: string;
}
