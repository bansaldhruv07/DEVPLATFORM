'use client';

import { TriangleAlert } from 'lucide-react';
import { Button, EmptyState } from '@/components/ui';

/** Keeps the navigation usable when one screen fails to render. */
export default function ScreenError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <EmptyState
      icon={<TriangleAlert />}
      title="This screen hit a problem"
      action={<Button variant="primary" onClick={() => retry()}>Try again</Button>}
    >
      The rest of the app still works. If it keeps happening, reload the page.
    </EmptyState>
  );
}
