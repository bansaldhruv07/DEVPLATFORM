'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { FolderKanban, Plus, Search, Users } from 'lucide-react';
import { errorMessage, post } from '@/lib/api';
import { shortDate } from '@/lib/format';
import { useResource } from '@/lib/hooks';
import type { Board } from '@/lib/types';
import { Badge, Button, Dialog, EmptyState, ErrorNote, Field, PageHeader, Segmented, Skeleton, inputClass } from '@/components/ui';

type Filter = 'all' | 'owned' | 'shared';
type Sort = 'newest' | 'name';

export default function ProjectsPage() {
  const router = useRouter();
  const { data, error, loading, reload } = useResource<Board[]>('/boards');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('newest');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (data ?? [])
    .filter((p) => filter === 'all' || (filter === 'owned') === p.isOwner)
    .filter((p) => words.every((w) => `${p.name} ${p.description}`.toLowerCase().includes(w)))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : b.createdAt.localeCompare(a.createdAt)));

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setProblem('');
    try {
      const created = await post<Board>('/boards', { name, description });
      router.push(`/dashboard/projects/${created.id}`);
    } catch (cause) {
      setProblem(errorMessage(cause));
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Delivery"
        title="Projects"
        actions={
          <Button size="sm" variant="primary" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" aria-hidden /> New project
          </Button>
        }
      >
        Each project has its own board, members and linked repositories.
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects" className={`${inputClass} h-9 !pl-9`} />
        </div>
        <Segmented
          label="Which projects"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'owned', label: 'Mine' },
            { value: 'shared', label: 'Shared with me' },
          ]}
        />
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort projects" className={`${inputClass} h-9 !w-auto`}>
          <option value="newest">Newest first</option>
          <option value="name">By name</option>
        </select>
      </div>

      {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}
      {loading && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"><Skeleton className="h-36" /><Skeleton className="h-36" /></div>}
      {data && shown.length === 0 && (
        <EmptyState icon={<FolderKanban />} title="No project matches">
          Change the search or the filter.
        </EmptyState>
      )}

      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((project, i) => {
          const total = project.tasks?.total ?? 0;
          const done = project.tasks?.done ?? 0;
          return (
            <motion.li key={project.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }}>
              <Link href={`/dashboard/projects/${project.id}`} className="panel flex h-full flex-col p-4 transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:border-ink hover:shadow-[4px_4px_0_var(--ink)]">
                <span className="flex items-start justify-between gap-3">
                  <h2 className="display min-w-0 truncate text-lg">{project.name}</h2>
                  <Badge tone={project.isOwner ? 'cobalt' : 'neutral'}>{project.role}</Badge>
                </span>
                <span className="mt-1 line-clamp-2 min-h-10 text-sm text-ink-2">{project.description || 'No description.'}</span>
                <span className="mt-3 block h-1.5 overflow-hidden rounded-xs bg-sunken" aria-hidden>
                  <span className="block h-full bg-signal" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-x-3 font-mono text-[0.6875rem] text-ink-3">
                  <span>{total ? `${done} of ${total} tasks done` : 'no tasks yet'}</span>
                  <span className="inline-flex items-center gap-1"><Users className="size-3" aria-hidden />{project.memberCount}</span>
                  <span className="ml-auto">{shortDate(project.createdAt)}</span>
                </span>
              </Link>
            </motion.li>
          );
        })}
      </ul>

      <Dialog open={creating} onClose={() => setCreating(false)} title="New project">
        <form onSubmit={create} className="space-y-4">
          {problem && <ErrorNote>{problem}</ErrorNote>}
          <Field label="Name">
            {(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={`${inputClass} h-10`} />}
          </Field>
          <Field label="Description" hint="Optional">
            {(p) => <textarea {...p} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} className={`${inputClass} resize-y py-2`} />}
          </Field>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" busy={busy} disabled={!name.trim()}>Create project</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
