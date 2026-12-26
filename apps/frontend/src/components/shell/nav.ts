import {
  ChartColumn, Code2, Cog, FileSearch, FolderGit2, FolderKanban, GitPullRequest, HeartPulse, LayoutGrid, ListChecks, MessagesSquare, Settings, SquareKanban,
} from 'lucide-react';

/** `key` is the second keystroke of the "G then …" shortcut. */
export const NAV = [
  {
    section: 'Workspace',
    items: [
      { href: '/dashboard', label: 'Overview', icon: LayoutGrid, key: 'o', keywords: 'home start' },
      { href: '/dashboard/projects', label: 'Projects', icon: FolderKanban, key: 'm', keywords: 'workspace team members project' },
      { href: '/dashboard/repositories', label: 'Repositories', icon: FolderGit2, key: 'c', keywords: 'code files branches commits github connect' },
      { href: '/dashboard/ask', label: 'Ask codebase', icon: MessagesSquare, key: 'a', keywords: 'chat search rag question repository' },
      { href: '/dashboard/analyses', label: 'Analyses', icon: FileSearch, key: 'n', keywords: 'documentation readme architecture issue bug' },
      { href: '/dashboard/review', label: 'PR review', icon: GitPullRequest, key: 'r', keywords: 'pull request diff code review' },
      { href: '/dashboard/planner', label: 'Planner', icon: ListChecks, key: 'p', keywords: 'plan tasks goal sprint' },
      { href: '/dashboard/kanban', label: 'Board', icon: SquareKanban, key: 'b', keywords: 'kanban tasks team' },
    ],
  },
  {
    section: 'Tools',
    items: [
      { href: '/dashboard/repos', label: 'Repo health', icon: HeartPulse, key: 'h', keywords: 'score analyze github' },
      { href: '/dashboard/explain', label: 'Explain & debug', icon: Code2, key: 'e', keywords: 'code error fix' },
      { href: '/dashboard/jobs', label: 'Jobs', icon: Cog, key: 'j', keywords: 'background queue worker indexing retry log history' },
      { href: '/dashboard/analytics', label: 'Insights', icon: ChartColumn, key: 'i', keywords: 'analytics usage tokens latency metrics' },
      { href: '/dashboard/settings', label: 'Settings', icon: Settings, key: 's', keywords: 'account profile password theme sessions devices' },
    ],
  },
] as const;

export const PAGES = NAV.flatMap((group) => [...group.items]);
