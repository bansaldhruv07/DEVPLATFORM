'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowUpRight, FolderGit2, SquareKanban, Trash2, Users, X } from 'lucide-react';
import { api, errorMessage, post } from '@/lib/api';
import { initials } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import { Board, ConnectedRepository, Member, Status, STATUS_LABEL, STATUSES, Task } from '@/lib/types';
import { ShareDialog } from '@/components/board/ShareDialog';
import { ActivityFeed } from '@/components/dashboard/ActivityFeed';
import { Badge, Button, buttonClass, ErrorNote, Field, PageHeader, Skeleton, inputClass } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';
import { useAuth } from '@/store/auth';

interface Contents {
  board: Board;
  members: Member[];
  tasks: Task[];
}

function Repositories({ board, onChanged }: { board: Board; onChanged: () => void }) {
  const mine = useResource<ConnectedRepository[]>('/repositories');
  const [chosen, setChosen] = useState('');
  const canEdit = board.role !== 'viewer';
  const linked = new Set(board.repositories.map((r) => `${r.owner}/${r.repo}`));
  const available = mine.data?.filter((r) => !r.isPrivate && !linked.has(`${r.owner}/${r.repo}`)) ?? [];

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setChosen('');
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <section aria-labelledby="linked-heading" className="panel p-5">
      <h2 id="linked-heading" className="display text-lg">Repositories</h2>
      {board.repositories.length === 0 && <p className="mt-2 text-sm text-ink-2">None linked yet.</p>}
      <ul className="mt-2">
        {board.repositories.map(({ owner, repo }) => {
          const connected = mine.data?.find((r) => r.owner === owner && r.repo === repo);
          const style = 'flex min-w-0 flex-1 items-center gap-2 font-mono text-xs hover:text-cobalt';
          const name = (
            <>
              <FolderGit2 className="size-3.5 shrink-0 text-ink-3" aria-hidden />
              <span className="truncate">{owner}/{repo}</span>
            </>
          );
          return (
            <li key={`${owner}/${repo}`} className="flex items-center gap-2 border-b border-rule py-2.5 last:border-0">
              {connected ? (
                <Link href={`/dashboard/repositories/${connected.id}`} className={style}>{name}</Link>
              ) : (
                <a href={`https://github.com/${owner}/${repo}`} target="_blank" rel="noopener noreferrer" className={style}>
                  {name}
                  <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
                </a>
              )}
              {canEdit && (
                <button onClick={() => run(() => api.delete(`/boards/${board.id}/repositories/${owner}/${repo}`))} aria-label={`Unlink ${owner}/${repo}`} className="rounded-sm p-1 text-ink-3 hover:text-bad">
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {canEdit &&
        (available.length ? (
          <div className="mt-3 flex gap-2">
            <select value={chosen} onChange={(e) => setChosen(e.target.value)} aria-label="Repository to link" className={`${inputClass} h-9 min-w-0 font-mono text-xs`}>
              <option value="">Choose one of yours</option>
              {available.map((r) => <option key={r.id} value={r.id}>{r.owner}/{r.repo}</option>)}
            </select>
            <Button size="sm" disabled={!chosen} onClick={() => run(() => post(`/boards/${board.id}/repositories`, { repositoryId: chosen }))}>Link</Button>
          </div>
        ) : (
          mine.data && (
            <p className="mt-3 text-xs text-ink-3">
              <Link href="/dashboard/repositories" className="font-semibold text-cobalt underline underline-offset-2">Connect a public repository</Link> to link it here.
            </p>
          )
        ))}
    </section>
  );
}

function ProjectSettings({ board, onSaved, onDeleted }: { board: Board; onSaved: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(board.name);
  const [description, setDescription] = useState(board.description);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const changed = name.trim() !== board.name || description.trim() !== board.description;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !changed) return;
    setBusy(true);
    try {
      await api.patch(`/boards/${board.id}`, { name, description });
      toast.success('Project saved.');
      onSaved();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/boards/${board.id}`);
      toast.success('Project deleted.');
      onDeleted();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <section aria-labelledby="settings-heading" className="panel p-5">
      <h2 id="settings-heading" className="display text-lg">Project settings</h2>
      <form onSubmit={save} className="mt-3 space-y-4">
        <Field label="Name">
          {(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={`${inputClass} h-10`} />}
        </Field>
        <Field label="Description">
          {(p) => <textarea {...p} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} className={`${inputClass} resize-y py-2`} />}
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="submit" busy={busy} disabled={!name.trim() || !changed}>Save changes</Button>
          <Button variant="danger" size="sm" onClick={() => (confirming ? remove() : setConfirming(true))} onBlur={() => setConfirming(false)}>
            <Trash2 className="size-3.5" aria-hidden /> {confirming ? 'Delete project and its tasks?' : 'Delete project'}
          </Button>
        </div>
      </form>
    </section>
  );
}

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const me = useAuth((s) => s.user)!;
  const { data, error, reload } = useResource<Contents>(`/boards/${id}`);
  const [sharing, setSharing] = useState(false);
  const [version, setVersion] = useState(0);

  if (error) return <ErrorNote onRetry={reload}>{error}</ErrorNote>;
  if (!data) return <Skeleton className="h-96" />;
  const { board, members, tasks } = data;
  const count = (status: Status) => tasks.filter((t) => t.status === status).length;
  // Also reloads the activity list, which the change has just added to.
  const changed = () => {
    reload();
    setVersion((v) => v + 1);
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Projects', href: '/dashboard/projects' }]}
        title={board.name}
        actions={
          <>
            <Badge tone={board.isOwner ? 'cobalt' : 'neutral'}>{board.role}</Badge>
            <Button size="sm" onClick={() => setSharing(true)}>
              <Users className="size-3.5" aria-hidden /> {board.isOwner ? 'Share' : 'Members'}
            </Button>
            <Link href={`/dashboard/kanban?board=${board.id}`} className={buttonClass('primary', 'sm')}>
              <SquareKanban className="size-3.5" aria-hidden /> Open board
            </Link>
          </>
        }
      >
        {board.description}
      </PageHeader>

      <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {STATUSES.map((status) => (
          <div key={status} className="panel p-4">
            <dt className="label">{STATUS_LABEL[status]}</dt>
            <dd className="display mt-1 text-2xl">{count(status)}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <ActivityFeed key={version} projectId={board.id} className="lg:col-span-2" />
        <div className="space-y-4">
          <section aria-labelledby="members-heading" className="panel p-5">
            <h2 id="members-heading" className="display text-lg">Members</h2>
            <ul className="mt-2">
              {members.map((member) => (
                <li key={member.userId} className="flex items-center gap-3 border-b border-rule py-2.5 last:border-0">
                  <span aria-hidden className="grid size-7 place-items-center rounded-sm bg-cobalt-soft font-mono text-[0.625rem] font-bold text-cobalt">{initials(member.name)}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{member.name}{member.userId === me.id && ' (you)'}</span>
                  <span className="font-mono text-[0.6875rem] text-ink-3">{member.role}</span>
                </li>
              ))}
            </ul>
          </section>
          <Repositories board={board} onChanged={changed} />
          {board.isOwner && <ProjectSettings key={`${board.name}|${board.description}`} board={board} onSaved={changed} onDeleted={() => router.replace('/dashboard/projects')} />}
        </div>
      </div>

      <ShareDialog
        open={sharing}
        onClose={() => setSharing(false)}
        board={board}
        members={members}
        myId={me.id}
        onChanged={changed}
        onGone={() => router.replace('/dashboard/projects')}
      />
    </>
  );
}
