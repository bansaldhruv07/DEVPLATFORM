'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui';
import { PAGES } from './nav';

const SEQUENCE_MS = 1200;

/** True when a key press belongs to whatever the person is typing into. */
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex gap-1">
      {keys.map((key) => (
        <kbd key={key} className="min-w-6 rounded-xs border border-rule-strong bg-sunken px-1.5 py-0.5 text-center font-mono text-[0.6875rem]">
          {key}
        </kbd>
      ))}
    </span>
  );
}

/** "G then a letter" jumps between screens; "?" lists the shortcuts. */
export function Shortcuts() {
  const router = useRouter();
  const [help, setHelp] = useState(false);

  useEffect(() => {
    let waitingSince = 0;

    const onKey = (event: KeyboardEvent) => {
      // Modified keys belong to the browser; an open dialog handles its own keys.
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (event.key === '?') {
        event.preventDefault();
        setHelp(true);
      } else if (Date.now() - waitingSince < SEQUENCE_MS) {
        const page = PAGES.find((p) => p.key === event.key.toLowerCase());
        waitingSince = 0;
        if (page) {
          event.preventDefault();
          router.push(page.href);
        }
      } else if (event.key.toLowerCase() === 'g') {
        waitingSince = Date.now();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  return (
    <Dialog open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts">
      <ul className="divide-y divide-rule text-sm">
        <li className="flex justify-between py-2"><span>Search and jump</span><Keys keys={['Ctrl', 'K']} /></li>
        {PAGES.map((page) => (
          <li key={page.href} className="flex justify-between py-2">
            <span>Go to {page.label}</span>
            <Keys keys={['G', page.key.toUpperCase()]} />
          </li>
        ))}
        <li className="flex justify-between py-2"><span>Show this list</span><Keys keys={['?']} /></li>
      </ul>
    </Dialog>
  );
}
