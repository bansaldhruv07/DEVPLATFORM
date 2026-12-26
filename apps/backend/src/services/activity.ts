/**
 * The activity feed. It is worked out from records the app already keeps, so it can
 * never disagree with them: deleting a review or leaving a board removes its entries.
 */
import { ActivityEvent, EventType } from '../models/ActivityEvent';
import { Analysis } from '../models/Analysis';
import { Board } from '../models/Board';
import { JobRun } from '../models/JobRun';
import { Repository } from '../models/Repository';
import { Review } from '../models/Review';
import { Task } from '../models/Task';
import { User } from '../models/User';

export type ActivityType =
  | EventType
  | 'repository' | 'indexed' | 'index_failed' | 'analysis' | 'review' | 'task_created' | 'task_completed';

export interface Activity {
  id: string;
  type: ActivityType;
  title: string;
  detail?: string;
  link: string;
  at: Date;
}

const STATUS_NAMES: Record<string, string> = { todo: 'To do', 'in-progress': 'In progress', review: 'Review' };

/** `projectId` narrows the feed to one project; the caller checks membership. */
export const recentActivity = async (userId: string, limit = 20, projectId?: string): Promise<Activity[]> => {
  const boards = await Board.find({ memberIds: userId, ...(projectId ? { _id: projectId } : {}) }).select('name');
  const boardNames = new Map(boards.map((b) => [b.id as string, b.name]));
  const onMyBoards = { boardId: { $in: boards.map((b) => b._id) } };

  // Repositories, analyses and reviews belong to a person, not to a project.
  const mine = projectId ? { userId, _id: null } : { userId };

  const [repositories, jobs, analyses, reviews, created, completed, events] = await Promise.all([
    Repository.find(mine).select('owner repo createdAt').sort({ createdAt: -1 }).limit(limit),
    JobRun.find({ ...mine, status: { $in: ['succeeded', 'failed'] } })
      .select('indexId repository status result error finishedAt')
      .sort({ finishedAt: -1 })
      .limit(limit),
    Analysis.find(mine).select('title repository createdAt').sort({ createdAt: -1 }).limit(limit),
    Review.find(mine).select('title findings.severity createdAt').sort({ createdAt: -1 }).limit(limit),
    Task.find(onMyBoards).select('title boardId createdBy createdAt').sort({ createdAt: -1 }).limit(limit),
    Task.find({ ...onMyBoards, status: 'done', completedAt: { $ne: null } })
      .select('title boardId completedAt')
      .sort({ completedAt: -1 })
      .limit(limit),
    ActivityEvent.find(onMyBoards).sort({ createdAt: -1 }).limit(limit),
  ]);

  // Teammates are named; your own actions read as "You".
  const actors = [...created.map((t) => String(t.createdBy)), ...events.map((e) => String(e.actorId))];
  const others = [...new Set(actors.filter((id) => id !== userId))];
  const names = new Map(
    (await User.find({ _id: { $in: others } }).select('name')).map((u) => [u.id as string, u.name])
  );
  const boardLink = (boardId: unknown) => `/dashboard/kanban?board=${String(boardId)}`;
  const actor = (id: unknown) => (String(id) === userId ? 'You' : (names.get(String(id)) ?? 'Someone'));
  const describe = (event: (typeof events)[number]) => {
    const who = actor(event.actorId);
    switch (event.type) {
      case 'project_created':
        return `${who} created the project “${event.subject}”`;
      case 'project_updated':
        return `${who} edited the project “${event.subject}”`;
      case 'repository_linked':
        return `${who} linked ${event.subject}`;
      case 'member_joined':
        return `${who} joined`;
      case 'member_left':
        return `${who} left`;
      default: {
        const cut = event.subject!.lastIndexOf('|');
        const to = STATUS_NAMES[event.subject!.slice(cut + 1)] ?? 'another column';
        return `${who} moved “${event.subject!.slice(0, cut)}” to ${to}`;
      }
    }
  };
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

  const items: Activity[] = [
    ...repositories.map((r) => ({
      id: `repository:${r.id}`,
      type: 'repository' as const,
      title: `Connected ${r.owner}/${r.repo}`,
      link: `/dashboard/repositories/${r.id}`,
      at: r.get('createdAt') as Date,
    })),
    ...jobs.map((j) => ({
      id: `job:${j.id}`,
      type: j.status === 'failed' ? ('index_failed' as const) : ('indexed' as const),
      title: j.status === 'failed' ? `Indexing ${j.repository} failed` : `Indexed ${j.repository}`,
      detail: j.status === 'failed' ? (j.error ?? undefined) : plural(j.result?.files ?? 0, 'file'),
      link: j.status === 'failed' ? '/dashboard/jobs' : `/dashboard/ask?repo=${String(j.indexId)}`,
      at: j.finishedAt as Date,
    })),
    ...analyses.map((a) => ({
      id: `analysis:${a.id}`,
      type: 'analysis' as const,
      title: a.title,
      detail: a.repository,
      link: `/dashboard/analyses?open=${a.id}`,
      at: a.get('createdAt') as Date,
    })),
    ...reviews.map((r) => ({
      id: `review:${r.id}`,
      type: 'review' as const,
      title: `Reviewed ${r.title}`,
      detail: plural(r.findings.length, 'finding'),
      link: `/dashboard/review?open=${r.id}`,
      at: r.get('createdAt') as Date,
    })),
    ...created.map((t) => ({
      id: `task:${t.id}`,
      type: 'task_created' as const,
      title: `${actor(t.createdBy)} added “${t.title}”`,
      detail: boardNames.get(String(t.boardId)),
      link: boardLink(t.boardId),
      at: t.get('createdAt') as Date,
    })),
    ...events.map((e) => ({
      id: `event:${e.id}`,
      type: e.type as EventType,
      title: describe(e),
      detail: boardNames.get(String(e.boardId)),
      link: `/dashboard/projects/${String(e.boardId)}`,
      at: e.get('createdAt') as Date,
    })),
    ...completed.map((t) => ({
      id: `done:${t.id}`,
      type: 'task_completed' as const,
      title: `Completed “${t.title}”`,
      detail: boardNames.get(String(t.boardId)),
      link: boardLink(t.boardId),
      at: t.completedAt as Date,
    })),
  ];

  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
};
