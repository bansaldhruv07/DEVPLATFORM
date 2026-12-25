import Link from 'next/link';
import { buttonClass } from '@/components/ui/styles';

export default function NotFound() {
  return (
    <main className="grid-paper grid min-h-dvh place-items-center px-4 text-center">
      <div>
        <p className="label !text-signal-text">Error 404</p>
        <h1 className="display mt-3 text-4xl">This page is not on the drawing</h1>
        <p className="mt-3 text-ink-2">The link may be old, or the address mistyped.</p>
        <Link href="/" className={`${buttonClass('primary', 'lg')} mt-7`}>
          Go to the start page
        </Link>
      </div>
    </main>
  );
}
