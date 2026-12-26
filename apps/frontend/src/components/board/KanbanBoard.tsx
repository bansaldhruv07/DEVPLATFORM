'use client';

import { useState } from 'react';
import {
  closestCorners, DndContext, DragEndEvent, DragOverEvent, DragOverlay, KeyboardCoordinateGetter,
  KeyboardSensor, MouseSensor, TouchSensor, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus } from 'lucide-react';
import { cx } from '@/lib/format';
import { Member, Status, STATUS_LABEL, STATUSES, Task } from '@/lib/types';
import { TaskCard } from './TaskCard';
import { column, orderBetween, TaskChanges } from './useBoard';

/**
 * Left and right jump a whole column. The default behaviour treats the card's own
 * column as "to the left" of it, which makes moving left impossible.
 */
const keyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const step = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0;
  if (!step) return sortableKeyboardCoordinates(event, args);

  event.preventDefault();
  const { collisionRect, droppableRects } = args.context;
  if (!collisionRect) return;

  const columns = STATUSES.flatMap((status) => droppableRects.get(status) ?? []);
  const centre = collisionRect.left + collisionRect.width / 2;
  const current = columns.findIndex((rect) => centre >= rect.left && centre <= rect.right);
  const next = columns[current + step];
  if (current === -1 || !next) return;

  return { x: next.left + (next.width - collisionRect.width) / 2, y: next.top + 6 };
};

interface Props {
  tasks: Task[];
  members: Member[];
  moving: Record<string, string>;
  onOpen: (taskId: string) => void;
  onUpdate: (taskId: string, changes: TaskChanges) => void;
  onCreate: (title: string, status: Status) => void;
  onDragChange: (taskId: string | null) => void;
  /** Viewers can open cards but not move or add them. */
  readOnly?: boolean;
  /** Cards are filtered or sorted, so their places are not the board's and cannot be dragged. */
  locked?: boolean;
  compare?: (a: Task, b: Task) => number;
}

function SortableCard({ task, assignee, movedBy, onOpen, readOnly }: { task: Task; assignee?: Member; movedBy?: string; onOpen: () => void; readOnly?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task._id, disabled: readOnly });

  return (
    <li>
      <TaskCard
        ref={setNodeRef}
        // A viewer cannot drag, so the card is an ordinary button, not a disabled draggable.
        {...(readOnly ? { role: 'button', tabIndex: 0 } : { ...attributes, ...listeners })}
        task={task}
        assignee={assignee}
        movedBy={movedBy}
        onClick={onOpen}
        // Enter opens the card; Space picks it up for keyboard dragging.
        onKeyDown={(e) => {
          if ((e.key === 'Enter' && !isDragging) || (readOnly && e.key === ' ')) {
            e.preventDefault();
            onOpen();
          } else listeners?.onKeyDown?.(e);
        }}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        className={isDragging ? '!border-dashed !border-cobalt opacity-40' : readOnly ? '!cursor-pointer' : undefined}
      />
    </li>
  );
}

function QuickAdd({ status, onCreate }: { status: Status; onCreate: (title: string) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="flex w-full items-center gap-1.5 rounded-md px-2 py-2 text-xs font-semibold text-ink-3 hover:bg-surface hover:text-ink">
        <Plus className="size-3.5" aria-hidden /> Add task
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) onCreate(title.trim());
        setTitle('');
      }}
    >
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => !title.trim() && setOpen(false)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
        maxLength={200}
        placeholder="Title, then Enter"
        aria-label={`New task in ${STATUS_LABEL[status]}`}
        className="w-full rounded-md border border-cobalt bg-raised px-3 py-2.5 text-sm outline-none ring-3 ring-cobalt-soft"
      />
    </form>
  );
}

function Column({ status, children, count, footer }: { status: Status; count: number; children: React.ReactNode; footer: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });

  return (
    <section aria-label={STATUS_LABEL[status]} className="flex w-[17.5rem] shrink-0 flex-col xl:w-auto xl:min-w-0 xl:flex-1">
      <header className="mb-2 flex items-center justify-between border-b-2 border-ink pb-1.5">
        <h2 className="label !text-ink">{STATUS_LABEL[status]}</h2>
        <span className="font-mono text-xs text-ink-3">{String(count).padStart(2, '0')}</span>
      </header>
      <div ref={setNodeRef} className={cx('flex min-h-[24rem] flex-1 flex-col gap-2 rounded-md p-1.5 transition-colors', isOver ? 'bg-cobalt-soft' : 'hatch')}>
        {children}
        {footer}
      </div>
    </section>
  );
}

export function KanbanBoard({ tasks, members, moving, onOpen, onUpdate, onCreate, onDragChange, readOnly, locked, compare }: Props) {
  /** While dragging, a local copy shows where the card would land. */
  const [draft, setDraft] = useState<Task[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const shown = draft ?? tasks;
  const active = shown.find((t) => t._id === activeId);
  const memberOf = (task: Task) => members.find((m) => m.userId === task.assigneeId);

  const sensors = useSensors(
    // A small movement threshold keeps ordinary clicks working.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: keyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    })
  );

  const statusOf = (id: string, list: Task[]) =>
    (STATUSES as readonly string[]).includes(id) ? (id as Status) : list.find((t) => t._id === id)?.status;

  const finish = () => {
    setDraft(null);
    setActiveId(null);
    onDragChange(null);
  };

  const dragOver = ({ active: dragged, over }: DragOverEvent) => {
    if (!over) return;
    const id = String(dragged.id);
    const list = draft ?? tasks;
    const target = statusOf(String(over.id), list);
    const card = list.find((t) => t._id === id);
    if (!card || !target || card.status === target) return;

    // Move the card into the other column, at the position being hovered.
    const others = column(list, target);
    const index = others.findIndex((t) => t._id === over.id);
    const at = index === -1 ? others.length : index;
    const order = orderBetween(others[at - 1], others[at]);
    setDraft(list.map((t) => (t._id === id ? { ...t, status: target, order } : t)));
  };

  const dragEnd = ({ active: dragged, over }: DragEndEvent) => {
    const id = String(dragged.id);
    const original = tasks.find((t) => t._id === id);
    const list = draft ?? tasks;
    const card = list.find((t) => t._id === id);
    finish();
    if (!over || !original || !card) return;

    let { order } = card;
    const cards = column(list, card.status);
    const from = cards.findIndex((t) => t._id === id);
    const to = cards.findIndex((t) => t._id === over.id);

    if (to !== -1 && to !== from) {
      const reordered = arrayMove(cards, from, to);
      order = orderBetween(reordered[to - 1], reordered[to + 1]);
    }

    if (card.status !== original.status || order !== original.order) {
      onUpdate(id, { status: card.status, order });
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={({ active: dragged }) => {
        setActiveId(String(dragged.id));
        onDragChange(String(dragged.id));
      }}
      onDragOver={dragOver}
      onDragEnd={dragEnd}
      onDragCancel={finish}
    >
      <div className="flex gap-4 overflow-x-auto pb-4">
        {STATUSES.map((status) => {
          const cards = compare ? column(shown, status).sort(compare) : column(shown, status);
          return (
            <Column key={status} status={status} count={cards.length} footer={readOnly ? null : <QuickAdd status={status} onCreate={(title) => onCreate(title, status)} />}>
              <SortableContext items={cards.map((t) => t._id)} strategy={verticalListSortingStrategy}>
                {cards.length > 0 && (
                  <ul className="space-y-2">
                    {cards.map((task) => (
                      <SortableCard key={task._id} task={task} assignee={memberOf(task)} movedBy={moving[task._id]} onOpen={() => onOpen(task._id)} readOnly={readOnly || locked} />
                    ))}
                  </ul>
                )}
              </SortableContext>
            </Column>
          );
        })}
      </div>

      <DragOverlay>{active && <TaskCard task={active} assignee={memberOf(active)} lifted />}</DragOverlay>
    </DndContext>
  );
}
