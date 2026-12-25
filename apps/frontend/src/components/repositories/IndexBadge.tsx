import type { ConnectedRepository } from '@/lib/types';
import { Badge } from '@/components/ui';

export function IndexBadge({ index }: { index: ConnectedRepository['index'] }) {
  if (!index) return null;
  if (index.outdated) return <Badge tone="warn">index out of date</Badge>;
  if (index.status === 'ready') return <Badge tone="good">searchable</Badge>;
  if (index.status === 'failed') return <Badge tone="bad">index failed</Badge>;
  return <Badge tone="signal">indexing</Badge>;
}
