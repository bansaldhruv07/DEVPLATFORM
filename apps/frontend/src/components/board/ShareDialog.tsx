'use client';

import { useState } from 'react';
import { Copy, X } from 'lucide-react';
import { api, errorMessage, post } from '@/lib/api';
import { initials, shortDate } from '@/lib/format';
import type { Board, Member } from '@/lib/types';
import { Badge, Button, Dialog, inputClass } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';

interface Props {
  open: boolean;
  onClose: () => void;
  board: Board;
  members: Member[];
  myId: string;
  /** Refresh the board after a change. */
  onChanged: () => void;
  /** The board is no longer available to this user. */
  onGone: () => void;
}

const inviteLink = (code: string) => `${window.location.origin}/dashboard/kanban?invite=${code}`;

export function ShareDialog({ open, onClose, board, members, myId, onChanged, onGone }: Props) {
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [name, setName] = useState(board.name);
  const [confirming, setConfirming] = useState(false);
  const owner = board.isOwner;

  const run = async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action();
      if (done) toast.success(done);
      onChanged();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(inviteLink(code));
      toast.success('Invite link copied.');
    } catch {
      toast.error('Could not copy. Select the link and copy it yourself.');
    }
  };

  const createLink = () =>
    run(async () => {
      const updated = await post<Board>(`/boards/${board.id}/invite`, { role });
      await copy(updated.invite!.code);
    });

  return (
    <Dialog open={open} onClose={onClose} title={owner ? 'Share board' : 'Board members'} side>
      <div className="space-y-7">
        {owner && (
          <section aria-label="Invite link">
            <h3 className="label mb-2">Invite link</h3>
            {board.invite ? (
              <>
                <div className="flex gap-2">
                  <input readOnly value={inviteLink(board.invite.code)} aria-label="Invite link" onFocus={(e) => e.target.select()} className={`${inputClass} h-9 font-mono text-[0.6875rem]`} />
                  <Button size="sm" className="!h-9" onClick={() => copy(board.invite!.code)}>
                    <Copy className="size-3.5" aria-hidden /> Copy
                  </Button>
                </div>
                <p className="mt-1.5 text-xs text-ink-3">
                  Adds people as {board.invite.role}s until {shortDate(board.invite.expiresAt)}.{' '}
                  <button onClick={() => run(() => api.delete(`/boards/${board.id}/invite`), 'The link no longer works.')} className="font-semibold text-bad underline underline-offset-2">
                    Turn off
                  </button>
                </p>
              </>
            ) : (
              <p className="text-xs text-ink-3">No link is active.</p>
            )}
            <div className="mt-3 flex gap-2">
              <select value={role} onChange={(e) => setRole(e.target.value as 'editor' | 'viewer')} aria-label="Role for new link" className={`${inputClass} h-9 !w-40 text-[0.8125rem]`}>
                <option value="editor">Can edit</option>
                <option value="viewer">Can view</option>
              </select>
              <Button size="sm" variant="primary" className="!h-9" onClick={createLink}>
                {board.invite ? 'Make a new link' : 'Create link'}
              </Button>
            </div>
          </section>
        )}

        <section aria-label="Members">
          <h3 className="label mb-2">{members.length} {members.length === 1 ? 'member' : 'members'}</h3>
          <ul className="divide-y divide-rule rounded-md border border-rule">
            {members.map((member) => (
              <li key={member.userId} className="flex items-center gap-3 px-3 py-2.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-cobalt-soft font-mono text-[0.625rem] font-semibold text-cobalt">
                  {initials(member.name)}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">
                  {member.name}
                  {member.userId === myId && <span className="text-ink-3"> (you)</span>}
                </span>
                {owner && member.role !== 'owner' ? (
                  <>
                    <select
                      value={member.role}
                      aria-label={`Role of ${member.name}`}
                      onChange={(e) => run(() => api.patch(`/boards/${board.id}/members/${member.userId}`, { role: e.target.value }), 'Role updated.')}
                      className={`${inputClass} h-8 !w-28 text-xs`}
                    >
                      <option value="editor">Can edit</option>
                      <option value="viewer">Can view</option>
                    </select>
                    <button
                      onClick={() => run(() => api.delete(`/boards/${board.id}/members/${member.userId}`), `${member.name} was removed.`)}
                      aria-label={`Remove ${member.name}`}
                      className="rounded-sm p-1 text-ink-3 hover:text-bad"
                    >
                      <X className="size-4" />
                    </button>
                  </>
                ) : (
                  <Badge tone={member.role === 'owner' ? 'cobalt' : 'neutral'}>{member.role}</Badge>
                )}
              </li>
            ))}
          </ul>
        </section>

        {owner ? (
          <section aria-label="Board settings" className="space-y-3 border-t border-rule pt-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) void run(() => api.patch(`/boards/${board.id}`, { name: name.trim() }), 'Board renamed.');
              }}
              className="flex gap-2"
            >
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Board name" className={`${inputClass} h-9`} />
              <Button type="submit" size="sm" className="!h-9" disabled={!name.trim() || name.trim() === board.name}>Rename</Button>
            </form>
            <Button
              variant="danger"
              size="sm"
              onBlur={() => setConfirming(false)}
              onClick={async () => {
                if (!confirming) return setConfirming(true);
                try {
                  await api.delete(`/boards/${board.id}`);
                  toast.success('Board deleted.');
                  onGone();
                } catch (error) {
                  toast.error(errorMessage(error));
                }
              }}
            >
              {confirming ? 'Delete board and its tasks?' : 'Delete board'}
            </Button>
          </section>
        ) : (
          <Button
            variant="danger"
            size="sm"
            onClick={async () => {
              try {
                await api.delete(`/boards/${board.id}/members/${myId}`);
                toast.success(`You left “${board.name}”.`);
                onGone();
              } catch (error) {
                toast.error(errorMessage(error));
              }
            }}
          >
            Leave board
          </Button>
        )}
      </div>
    </Dialog>
  );
}
