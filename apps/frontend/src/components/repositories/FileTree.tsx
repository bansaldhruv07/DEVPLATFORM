'use client';

import { memo, useMemo, useState } from 'react';
import { ChevronRight, File, Folder, Search } from 'lucide-react';
import { cx } from '@/lib/format';
import type { TreeEntry } from '@/lib/types';
import { inputClass } from '@/components/ui';

interface Node {
  name: string;
  path: string;
  children?: Node[];
}

const MAX_MATCHES = 100;

/** Turn GitHub's flat list of paths into folders, listed before files. */
const toTree = (entries: TreeEntry[]): Node[] => {
  const root: Node = { name: '', path: '', children: [] };
  const folders = new Map<string, Node>([['', root]]);

  const folder = (path: string): Node => {
    const existing = folders.get(path);
    if (existing) return existing;
    const slash = path.lastIndexOf('/');
    const node: Node = { name: path.slice(slash + 1), path, children: [] };
    folders.set(path, node);
    folder(path.slice(0, Math.max(slash, 0))).children!.push(node);
    return node;
  };

  for (const entry of entries) {
    if (entry.type === 'tree') {
      folder(entry.path);
    } else {
      const slash = entry.path.lastIndexOf('/');
      folder(entry.path.slice(0, Math.max(slash, 0))).children!.push({
        name: entry.path.slice(slash + 1),
        path: entry.path,
      });
    }
  }

  const sort = (node: Node) => {
    node.children?.sort(
      (a, b) => Number(!a.children) - Number(!b.children) || a.name.localeCompare(b.name)
    );
    node.children?.forEach(sort);
  };
  sort(root);
  return root.children!;
};

const rowClass = (active: boolean) =>
  cx(
    'flex w-full items-center gap-1.5 rounded-sm py-1 pr-2 text-left font-mono text-xs',
    active ? 'bg-cobalt-soft text-ink' : 'text-ink-2 hover:bg-sunken hover:text-ink'
  );

interface Props {
  entries: TreeEntry[];
  selected: string | null;
  onSelect: (path: string) => void;
}

export const FileTree = memo(function FileTree({ entries, selected, onSelect }: Props) {
  const tree = useMemo(() => toTree(entries), [entries]);
  const [filter, setFilter] = useState('');
  // Folders leading to the selected file start open.
  const [open, setOpen] = useState<Set<string>>(
    () => new Set((selected ?? '').split('/').map((_, i, parts) => parts.slice(0, i).join('/')))
  );

  const matches = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return null;
    return entries
      .filter((e) => e.type === 'blob' && words.every((w) => e.path.toLowerCase().includes(w)))
      .slice(0, MAX_MATCHES);
  }, [entries, filter]);

  const toggle = (path: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const render = (nodes: Node[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      const indent = { paddingLeft: `${depth * 0.875 + 0.375}rem` };
      if (!node.children) {
        return (
          <li key={node.path}>
            <button onClick={() => onSelect(node.path)} className={rowClass(node.path === selected)} style={indent} aria-current={node.path === selected}>
              <File className="ml-3.5 size-3.5 shrink-0 text-ink-3" aria-hidden />
              <span className="truncate">{node.name}</span>
            </button>
          </li>
        );
      }
      const expanded = open.has(node.path);
      return (
        <li key={node.path}>
          <button onClick={() => toggle(node.path)} className={rowClass(false)} style={indent} aria-expanded={expanded}>
            <ChevronRight className={cx('size-3.5 shrink-0 transition-transform', expanded && 'rotate-90')} aria-hidden />
            <Folder className="size-3.5 shrink-0 text-cobalt" aria-hidden />
            <span className="truncate">{node.name}</span>
          </button>
          {expanded && <ul>{render(node.children, depth + 1)}</ul>}
        </li>
      );
    });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative border-b border-rule p-2">
        <Search className="absolute left-4.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Find a file"
          aria-label="Find a file"
          className={`${inputClass} h-8 !pl-8 font-mono text-xs`}
        />
      </div>
      <ul className="min-h-0 flex-1 overflow-auto p-1.5">
        {matches
          ? matches.map((entry) => (
              <li key={entry.path}>
                <button onClick={() => onSelect(entry.path)} className={cx(rowClass(entry.path === selected), 'pl-2')} title={entry.path}>
                  <File className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                  <span className="truncate">{entry.path}</span>
                </button>
              </li>
            ))
          : render(tree, 0)}
        {matches?.length === 0 && <li className="p-3 text-xs text-ink-3">No file matches.</li>}
      </ul>
    </div>
  );
});
