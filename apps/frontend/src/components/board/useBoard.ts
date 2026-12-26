'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage, get, post } from '@/lib/api';
import { useSocket, useSocketEvent } from '@/lib/socket';
import type { Board, Member, NewTask, Status, Task } from '@/lib/types';
import { toast } from '@/components/ui/Toaster';

interface Contents {
  board: Board;
  members: Member[];
  tasks: Task[];
}

export type TaskChanges = Partial<
  Pick<Task, 'title' | 'description' | 'priority' | 'status' | 'order' | 'assigneeId' | 'dueDate'>
>;

const merge = (tasks: Task[], next: Task) =>
  tasks.some((t) => t._id === next._id)
    ? tasks.map((t) => (t._id === next._id ? next : t))
    : [...tasks, next];

/**
 * One board's data. Our own changes are shown immediately and undone if the server
 * refuses them; other people's changes arrive over the socket.
 */
export const useBoard = (boardId: string | null) => {
  const [contents, setContents] = useState<Contents | null>(null);
  const [error, setError] = useState('');
  const [present, setPresent] = useState<Member[]>([]);
  const [moving, setMoving] = useState<Record<string, string>>({});
  const { socket, connected } = useSocket();
  const wanted = useRef(boardId);

  const load = useCallback(async () => {
    wanted.current = boardId;
    if (!boardId) return;
    try {
      const data = await get<Contents>(`/boards/${boardId}`);
      // Ignore a reply that arrives after the user has switched boards.
      if (wanted.current === boardId) {
        setContents(data);
        setError('');
      }
    } catch (cause) {
      if (wanted.current === boardId) setError(errorMessage(cause));
    }
  }, [boardId]);

  // Reload after every reconnect, to pick up anything missed while offline.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request resolves
    void load();
  }, [load, connected]);

  useEffect(() => {
    if (!socket || !boardId || !connected) return;
    socket.emit('board:join', { boardId });
    return () => {
      socket.emit('board:leave');
      setPresent([]);
      setMoving({});
    };
  }, [socket, boardId, connected]);

  const patchTasks = useCallback(
    (update: (tasks: Task[]) => Task[]) =>
      setContents((c) => c && { ...c, tasks: update(c.tasks) }),
    []
  );

  // Our role changed, or the board was deleted: fetch what we are still allowed to see.
  useSocketEvent<{ boardId: string }>(socket, 'board:access_changed', (data) => {
    if (data.boardId !== boardId) return;
    void load();
    socket?.emit('board:join', { boardId });
  });
  useSocketEvent<{ boardId: string }>(socket, 'board:removed', (data) => {
    if (data.boardId === boardId) {
      setContents(null);
      setError('This board was deleted.');
    }
  });

  useSocketEvent<Task>(socket, 'task:upsert', (task) => {
    if (task.boardId === boardId) patchTasks((tasks) => merge(tasks, task));
  });
  useSocketEvent<{ taskId: string }>(socket, 'task:removed', ({ taskId }) =>
    patchTasks((tasks) => tasks.filter((t) => t._id !== taskId))
  );
  useSocketEvent<{ boardId: string; people: Member[] }>(socket, 'board:presence', (data) => {
    if (data.boardId !== boardId) return;
    setPresent(data.people);
    // Someone new may have joined with an invite link, so refresh the member list.
    if (data.people.some((p) => !contents?.members.some((m) => m.userId === p.userId))) void load();
  });
  useSocketEvent<{ taskId: string | null; userId: string; name: string }>(socket, 'task:dragging', (data) =>
    setMoving((current) => {
      const next = Object.fromEntries(Object.entries(current).filter(([, name]) => name !== data.name));
      if (data.taskId) next[data.taskId] = data.name;
      return next;
    })
  );

  const create = async (task: NewTask) => {
    if (!boardId) return;
    try {
      const created = await post<Task>(`/boards/${boardId}/tasks`, task);
      patchTasks((tasks) => merge(tasks, created));
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  };

  const update = async (taskId: string, changes: TaskChanges) => {
    const before = contents?.tasks.find((t) => t._id === taskId);
    if (!before) return;
    patchTasks((tasks) => merge(tasks, { ...before, ...changes }));

    try {
      const response = await api.patch<{ data: Task; meta: { renumbered: Task[] } }>(`/tasks/${taskId}`, changes);
      const { data, meta } = response.data;
      patchTasks((tasks) => [data, ...meta.renumbered].reduce(merge, tasks));
    } catch (cause) {
      patchTasks((tasks) => merge(tasks, before));
      toast.error(errorMessage(cause));
    }
  };

  const remove = async (taskId: string) => {
    const before = contents?.tasks.find((t) => t._id === taskId);
    patchTasks((tasks) => tasks.filter((t) => t._id !== taskId));
    try {
      await api.delete(`/tasks/${taskId}`);
    } catch (cause) {
      if (before) patchTasks((tasks) => merge(tasks, before));
      toast.error(errorMessage(cause));
    }
  };

  const announceDrag = (taskId: string | null) => socket?.emit('task:dragging', { taskId });

  const current = contents?.board.id === boardId ? contents : null;

  return { contents: current, error, present, moving, connected, load, create, update, remove, announceDrag };
};

/** The position a card should take between its new neighbours. */
export const orderBetween = (before?: Task, after?: Task) => {
  if (before && after) return (before.order + after.order) / 2;
  if (before) return before.order + 1;
  if (after) return after.order - 1;
  return 0;
};

export const column = (tasks: Task[], status: Status) =>
  tasks.filter((t) => t.status === status).sort((a, b) => a.order - b.order);
