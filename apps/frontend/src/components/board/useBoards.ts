'use client';

import { useState } from 'react';
import { errorMessage, post } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import type { Board, NewTask, Origin, Task } from '@/lib/types';
import { toast } from '@/components/ui/Toaster';

/** The boards a user can send tasks to, and the action of sending them. */
export const useBoards = () => {
  const { data: all, error, reload } = useResource<Board[]>('/boards');
  // Tasks can only be sent to boards the user is allowed to change.
  const boards = all?.filter((b) => b.role !== 'viewer');
  const [chosen, setBoardId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const boardId = chosen ?? boards?.[0]?.id ?? null;

  const addTasks = async (origin: Origin, tasks: NewTask[]) => {
    if (!boardId || tasks.length === 0) return false;
    setAdding(true);
    try {
      await post<Task[]>(`/boards/${boardId}/tasks/bulk`, { origin, tasks });
      toast.success(`Added ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'} to the board.`, {
        href: `/dashboard/kanban?board=${boardId}`,
        label: 'View board',
      });
      return true;
    } catch (cause) {
      toast.error(errorMessage(cause));
      return false;
    } finally {
      setAdding(false);
    }
  };

  return { boards, boardId, setBoardId, addTasks, adding, error, reload };
};
