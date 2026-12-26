'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Users } from 'lucide-react';
import { errorMessage, post } from '@/lib/api';
import { cx, initials } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import type { Board } from '@/lib/types';
import { BoardFilters, filterTasks, isArranged, NO_FILTERS, sorter } from '@/components/board/BoardFilters';
import { BoardPicker } from '@/components/board/BoardPicker';
import { KanbanBoard } from '@/components/board/KanbanBoard';
import { ShareDialog } from '@/components/board/ShareDialog';
import { TaskEditor } from '@/components/board/TaskEditor';
import { useBoard } from '@/components/board/useBoard';
import { Button, Dialog, ErrorNote, Field, PageHeader, Skeleton, inputClass } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';
import { useAuth } from '@/store/auth';

const param = (name: string) =>
  typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name);

export default function BoardPage() {
  // Reading the query string needs a Suspense boundary for static rendering.
  return (
    <Suspense>
      <BoardScreen />
    </Suspense>
  );
}

function BoardScreen() {
  const query = useSearchParams();
  const requested = query.get('board');
  const linkedTask = query.get('task');
  const me = useAuth((s) => s.user)!;
  const boards = useResource<Board[]>('/boards');
  const [chosen, setChosen] = useState<string | null>(requested);
  // Choosing a board from the command palette changes only the query string.
  const [seen, setSeen] = useState(requested);
  if (requested !== seen) {
    setSeen(requested);
    if (requested) setChosen(requested);
  }
  const [sharing, setSharing] = useState(false);
  const [openTask, setOpenTask] = useState<string | null>(linkedTask);
  // A link to a task, from a notification or a search, may arrive while the board is open.
  const [seenTask, setSeenTask] = useState(linkedTask);
  if (linkedTask !== seenTask) {
    setSeenTask(linkedTask);
    if (linkedTask) setOpenTask(linkedTask);
  }
  const [filters, setFilters] = useState(NO_FILTERS);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const joined = useRef(false);

  // The invite link is handled before a default board is picked.
  const [joining, setJoining] = useState(() => Boolean(param('invite')));
  const boardId = joining ? null : (boards.data?.find((b) => b.id === chosen)?.id ?? boards.data?.[0]?.id ?? null);
  const board = useBoard(boardId);
  const { reload } = boards;

  useEffect(() => {
    const code = param('invite');
    if (!code || joined.current) return;
    joined.current = true;

    post<Board>('/boards/join', { code })
      .then((result) => {
        setChosen(result.id);
        reload();
        toast.success(`You joined “${result.name}”.`);
      })
      .catch((error) => toast.error(errorMessage(error)))
      .finally(() => {
        window.history.replaceState(null, '', '/dashboard/kanban');
        setJoining(false);
      });
  }, [reload]);

  const canEdit = board.contents !== null && board.contents.board.role !== 'viewer';

  const createBoard = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      const created = await post<Board>('/boards', { name });
      setCreating(false);
      setName('');
      reload();
      setChosen(created.id);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const task = board.contents?.tasks.find((t) => t._id === openTask);
  const problem = boards.error || board.error;

  return (
    <>
      <PageHeader
        eyebrow="Delivery"
        title={board.contents?.board.name ?? 'Board'}
        actions={
          <>
            <BoardPicker boards={boards.data} value={boardId} onChange={setChosen} />
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="size-3.5" aria-hidden /> New board
            </Button>
            {board.contents && (
              <Button size="sm" variant={board.contents.board.isOwner ? 'primary' : 'secondary'} onClick={() => setSharing(true)}>
                <Users className="size-3.5" aria-hidden /> {board.contents.board.isOwner ? 'Share' : 'Members'}
              </Button>
            )}
          </>
        }
      >
        {board.contents && !canEdit
          ? 'You can view this board. Ask its owner for permission to change it.'
          : 'Drag cards, or focus one and press Space to move it with the arrow keys. Enter opens it.'}
      </PageHeader>

      <div className="mb-4 flex min-h-8 flex-wrap items-center gap-4" aria-live="polite">
        <span className="label flex items-center gap-2">
          <span className={cx('size-2 rounded-full', board.connected ? 'bg-good' : 'bg-bad')} aria-hidden />
          {board.connected ? 'Live' : 'Reconnecting'}
        </span>
        <ul className="flex items-center gap-1.5" aria-label="People viewing this board">
          <AnimatePresence>
            {board.present.map((person) => (
              <motion.li
                key={person.userId}
                layout
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                title={person.userId === me.id ? `${person.name} (you)` : person.name}
                className={cx(
                  'grid size-8 place-items-center rounded-md border-2 font-mono text-[0.6875rem] font-semibold',
                  person.userId === me.id ? 'border-cobalt bg-cobalt text-cobalt-ink' : 'border-signal bg-signal-soft text-signal-text'
                )}
              >
                {initials(person.name)}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        {board.contents && (
          <span className="text-xs text-ink-3">
            {board.contents.members.length} {board.contents.members.length === 1 ? 'member' : 'members'}
          </span>
        )}
      </div>

      {problem && (
        <div className="mb-4">
          <ErrorNote onRetry={() => { boards.reload(); void board.load(); }}>{problem}</ErrorNote>
        </div>
      )}

      {board.contents && board.contents.tasks.length > 0 && (
        <BoardFilters
          value={filters}
          onChange={setFilters}
          members={board.contents.members}
          shown={filterTasks(board.contents.tasks, filters).length}
          total={board.contents.tasks.length}
        />
      )}

      {board.contents ? (
        <KanbanBoard
          tasks={filterTasks(board.contents.tasks, filters)}
          locked={isArranged(filters)}
          compare={sorter[filters.sort]}
          members={board.contents.members}
          moving={board.moving}
          onOpen={setOpenTask}
          onUpdate={board.update}
          onCreate={(title, status) => board.create({ title, status })}
          onDragChange={board.announceDrag}
          readOnly={!canEdit}
        />
      ) : (
        !problem && (
          <div className="flex gap-4 overflow-hidden" role="status" aria-label="Loading board">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="w-[17.5rem] shrink-0 space-y-2 xl:flex-1">
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-24" />
                <Skeleton className="h-20" />
              </div>
            ))}
          </div>
        )
      )}

      <Dialog open={Boolean(task)} onClose={() => setOpenTask(null)} title="Task" side>
        {task && !canEdit && (
          <div className="space-y-3">
            <h3 className="display text-lg">{task.title}</h3>
            <p className="whitespace-pre-wrap text-sm text-ink-2">{task.description || 'No description.'}</p>
          </div>
        )}
        {task && canEdit && (
          <TaskEditor
            key={task._id}
            task={task}
            members={board.contents!.members}
            onSave={(changes) => {
              if (Object.keys(changes).length) void board.update(task._id, changes);
              setOpenTask(null);
            }}
            onDelete={() => {
              void board.remove(task._id);
              setOpenTask(null);
            }}
          />
        )}
      </Dialog>

      {board.contents && (
        <ShareDialog
          key={board.contents.board.id}
          open={sharing}
          onClose={() => setSharing(false)}
          board={board.contents.board}
          members={board.contents.members}
          myId={me.id}
          onChanged={() => {
            void board.load();
            boards.reload();
          }}
          onGone={() => {
            setSharing(false);
            setChosen(null);
            boards.reload();
          }}
        />
      )}

      <Dialog open={creating} onClose={() => setCreating(false)} title="New board">
        <form onSubmit={createBoard} className="space-y-4">
          <Field label="Name">
            {(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={`${inputClass} h-10`} />}
          </Field>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={!name.trim()}>Create board</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
