import {
  ChartColumn, Code2, GitPullRequest, HeartPulse, LayoutGrid, ListChecks, MessagesSquare, SquareKanban,
} from 'lucide-react';

export const NAV = [
  {
    section: 'Workspace',
    items: [
      { href: '/dashboard', label: 'Overview', icon: LayoutGrid, keywords: 'home start' },
      { href: '/dashboard/ask', label: 'Ask codebase', icon: MessagesSquare, keywords: 'chat search rag question repository' },
      { href: '/dashboard/review', label: 'PR review', icon: GitPullRequest, keywords: 'pull request diff code review' },
      { href: '/dashboard/planner', label: 'Planner', icon: ListChecks, keywords: 'plan tasks goal sprint' },
      { href: '/dashboard/kanban', label: 'Board', icon: SquareKanban, keywords: 'kanban tasks team' },
    ],
  },
  {
    section: 'Tools',
    items: [
      { href: '/dashboard/repos', label: 'Repo health', icon: HeartPulse, keywords: 'score analyze github' },
      { href: '/dashboard/explain', label: 'Explain & debug', icon: Code2, keywords: 'code error fix' },
      { href: '/dashboard/analytics', label: 'Insights', icon: ChartColumn, keywords: 'analytics usage tokens latency metrics' },
    ],
  },
] as const;

export const PAGES = NAV.flatMap((group) => [...group.items]);
