export interface User {
  id: string;
  name: string;
  email: string;
  isDemo: boolean;
}

// ── Repository intelligence ────────────────────────────────────────────────
export type IndexStatus = 'queued' | 'fetching' | 'embedding' | 'ready' | 'failed';

export interface RepoIndex {
  id: string;
  owner: string;
  repo: string;
  branch?: string;
  commitSha?: string;
  description: string;
  status: IndexStatus;
  progress: number;
  /** Which attempt is running, or ran last. */
  attempts: number;
  waiting: boolean;
  mode: 'hybrid' | 'keyword';
  fileCount: number;
  chunkCount: number;
  /** Files that had not changed since the previous index. */
  reusedFiles: number;
  embeddedCount: number;
  skippedFiles: number;
  error?: string;
  updatedAt: string;
}

export interface Source {
  id: number;
  path: string;
  language: string;
  startLine: number;
  endLine: number;
  content: string;
  url: string;
  keywordRank: number | null;
  vectorRank: number | null;
  similarity: number | null;
  score: number;
}

export interface Retrieval {
  strategy: 'vector' | 'hybrid' | 'keyword';
  searched: number;
  timings: { embedMs: number; searchMs: number };
  sources: Source[];
}

export interface AiRun {
  model?: string;
  usage?: { inputTokens: number; outputTokens: number };
  latencyMs?: number;
}

// ── Code review ────────────────────────────────────────────────────────────
export type Severity = 'critical' | 'major' | 'minor' | 'nit';
export type Verdict = 'approve' | 'comment' | 'request_changes';

export interface Finding {
  file: string;
  line: number;
  severity: Severity;
  category: string;
  title: string;
  explanation: string;
  suggestion: string;
}

export interface DiffLine {
  type: 'add' | 'del' | 'context' | 'hunk';
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface DiffFile {
  path: string;
  lines: DiffLine[];
  additions: number;
  deletions: number;
}

export interface Review {
  id: string;
  title: string;
  sourceUrl?: string;
  verdict: Verdict;
  summary: string;
  findings: Finding[];
  files: DiffFile[];
  stats: {
    files: number;
    additions: number;
    deletions: number;
    skipped: string[];
    discarded: number;
    latencyMs: number;
    tokens: number;
  };
  model?: string;
  createdAt: string;
}

export interface ReviewSummary {
  id: string;
  title: string;
  verdict: Verdict;
  createdAt: string;
  findingCount: number;
}

// ── Boards ─────────────────────────────────────────────────────────────────
export const STATUSES = ['todo', 'in-progress', 'review', 'done'] as const;
export type Status = (typeof STATUSES)[number];
export type Priority = 'low' | 'medium' | 'high';
export type Origin = 'manual' | 'planner' | 'review';

export const STATUS_LABEL: Record<Status, string> = {
  todo: 'To do',
  'in-progress': 'In progress',
  review: 'Review',
  done: 'Done',
};

export interface Task {
  _id: string;
  boardId: string;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  order: number;
  assigneeId: string | null;
  /** YYYY-MM-DD */
  dueDate?: string | null;
  origin: Origin;
  estimateHours?: number;
  files: string[];
  createdAt: string;
}

export interface NewTask {
  title: string;
  description?: string;
  priority?: Priority;
  status?: Status;
  estimateHours?: number;
  files?: string[];
}

export type BoardRole = 'owner' | 'editor' | 'viewer';

export interface LinkedRepository {
  owner: string;
  repo: string;
}

export interface Board {
  id: string;
  name: string;
  description: string;
  repositories: LinkedRepository[];
  createdAt: string;
  /** Only present in the list of boards. */
  tasks?: { total: number; done: number };
  role: BoardRole;
  memberCount: number;
  isOwner: boolean;
  /** Present for the owner while an invite link is active. */
  invite: { code: string; role: 'editor' | 'viewer'; expiresAt: string } | null;
}

export interface Member {
  userId: string;
  name: string;
  role: BoardRole;
}

// ── Repository health ──────────────────────────────────────────────────────
export interface HealthReport {
  repository: {
    fullName: string;
    name: string;
    description: string | null;
    url: string;
    stars: number;
    forks: number;
    openIssues: number;
    watchers: number;
    language: string | null;
    license: string | null;
    createdAt: string;
    lastPush: string;
  };
  health: {
    overall: number;
    grade: string;
    breakdown: Record<'popularity' | 'maintenance' | 'community' | 'documentation', number>;
    insights: Array<{ tone: 'good' | 'warn' | 'bad'; text: string }>;
  };
  languages: Array<{ name: string; share: number }>;
  activity: Array<{ week: number; commits: number }>;
  metrics: { contributors: number; weeklyCommits: number | null; daysSinceLastPush: number };
}

// ── Insights ───────────────────────────────────────────────────────────────
export interface Insights {
  days: number;
  workspace: { boards: number; repositories: number; reviews: number };
  tasks: {
    total: number;
    completionRate: number;
    medianCycleHours: number | null;
    byStatus: Array<{ key: Status; count: number }>;
    byPriority: Array<{ key: Priority; count: number }>;
    byOrigin: Array<{ key: Origin; count: number }>;
    daily: Array<{ date: string; created: number; completed: number }>;
    recent: Array<{ id: string; title: string; status: Status; updatedAt: string }>;
  };
  ai: {
    calls: number;
    errorRate: number;
    inputTokens: number;
    outputTokens: number;
    p50Ms: number | null;
    p95Ms: number | null;
    dailyLimit: number;
    daily: Array<{ date: string; calls: number; tokens: number }>;
    byFeature: Array<{ feature: string; calls: number; tokens: number; averageMs: number | null; failures: number }>;
  };
}

// ── Connected repositories ─────────────────────────────────────────────────
export interface ConnectedRepository {
  id: string;
  owner: string;
  repo: string;
  description: string;
  language: string | null;
  stars: number;
  isPrivate: boolean;
  defaultBranch: string;
  headSha: string;
  pushedAt?: string;
  syncedAt: string;
  index: { id: string; status: IndexStatus; outdated: boolean } | null;
}

export interface BranchInfo {
  name: string;
  sha: string;
}

export interface CommitInfo {
  sha: string;
  url: string;
  message: string;
  author: string;
  date: string | null;
}

export interface TreeEntry {
  path: string;
  type: 'blob' | 'tree';
  size: number;
}

export interface TreeListing {
  sha: string;
  entries: TreeEntry[];
  truncated: boolean;
}

export interface FileContent {
  path: string;
  sha: string;
  language: string;
  binary: boolean;
  truncated: boolean;
  content: string;
  url: string;
}

// ── Analyses ───────────────────────────────────────────────────────────────
export interface AnalysisSummary {
  id: string;
  repository: string;
  kind: 'readme' | 'architecture' | 'api' | 'issue';
  title: string;
  createdAt: string;
}

export interface Analysis extends AnalysisSummary {
  commitSha?: string;
  content: string;
  issue?: {
    likelyCause: string;
    confidence: 'low' | 'medium' | 'high';
    files: Array<{ path: string; reason: string }>;
    steps: string[];
    risks: string[];
    url?: string;
  };
  sources: Array<{ path: string; startLine: number; endLine: number }>;
  model?: string;
}

// ── Background jobs and notifications ──────────────────────────────────────
export type JobStatus = 'queued' | 'running' | 'retrying' | 'succeeded' | 'failed' | 'cancelled';

export interface JobRun {
  /** In a list: this is the newest run of its repository. */
  latest?: boolean;
  id: string;
  indexId: string;
  repository: string;
  trigger: 'manual' | 'retry';
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  error?: string;
  result?: { files?: number; chunks?: number; reusedFiles?: number };
  createdAt: string;
  /** Only returned when one job is opened. */
  log?: Array<{ at: string; level: 'info' | 'warn' | 'error'; message: string }>;
}

export interface JobList {
  jobs: JobRun[];
  stats: { total: number; succeeded: number; failed: number; active: number; medianMs: number | null };
}

export interface AppNotification {
  id: string;
  tone: 'good' | 'bad' | 'info';
  title: string;
  body?: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

export interface Activity {
  id: string;
  type:
    | 'repository' | 'indexed' | 'index_failed' | 'analysis' | 'review' | 'task_created' | 'task_completed'
    | 'project_created' | 'project_updated' | 'repository_linked' | 'member_joined' | 'member_left' | 'task_moved';
  title: string;
  detail?: string;
  link: string;
  at: string;
}

export interface ChangedFile {
  path: string;
  status: string;
  additions: number;
  deletions: number;
  /** Null for binary and very large files. */
  patch: string | null;
}

export interface CommitDetail extends CommitInfo {
  additions: number;
  deletions: number;
  files: ChangedFile[];
  truncated: boolean;
}

export interface PullSummary {
  number: number;
  title: string;
  url: string;
  state: 'open' | 'closed' | 'merged';
  draft: boolean;
  author: string;
  createdAt: string | null;
  from: string | null;
  into: string | null;
}

export interface PullDetail extends PullSummary {
  body: string;
  commits: number;
  additions: number;
  deletions: number;
  changedFiles: number;
  files: ChangedFile[];
  truncated: boolean;
}

export interface AccountRepositories {
  connected: boolean;
  repositories: Array<{ fullName: string; description: string; isPrivate: boolean; language: string | null }>;
  truncated?: boolean;
}

export interface ConversationSummary {
  id: string;
  indexId: string;
  repository: string;
  title: string;
  createdAt: string;
}

export interface Conversation {
  id: string;
  indexId: string;
  repository: string;
  title: string;
  exchanges: Array<{
    question: string;
    answer: string;
    retrieval?: Retrieval;
    model?: string;
    latencyMs?: number;
    stopped: boolean;
  }>;
}

export const SEARCH_LABEL = {
  projects: 'Projects',
  tasks: 'Tasks',
  repositories: 'Repositories',
  conversations: 'Conversations',
  analyses: 'Analyses',
  reviews: 'Reviews',
};
export type SearchType = keyof typeof SEARCH_LABEL;

export interface SearchItem {
  id: string;
  title: string;
  detail: string;
  href: string;
}

export interface SearchGroup {
  type: SearchType;
  items: SearchItem[];
  more: boolean;
}

export interface SearchReply {
  groups: SearchGroup[];
}

export interface MyTask {
  id: string;
  title: string;
  status: Status;
  priority: Priority;
  dueDate: string | null;
  boardId: string;
  boardName: string;
}
