import Link from 'next/link';

/** A bracketed citation mark: the product's idea in one glyph. */
export function Mark({ className = 'size-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} aria-hidden>
      <rect width="28" height="28" rx="5" className="fill-cobalt" />
      <path d="M10.5 7.5H7.5v13h3M17.5 7.5h3v13h-3" fill="none" strokeWidth="2" className="stroke-cobalt-ink" />
      <rect x="11.75" y="11.75" width="4.5" height="4.5" className="fill-signal" />
    </svg>
  );
}

export function Logo({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2.5">
      <Mark />
      <span className="display text-[1.0625rem]">DevPlatform</span>
    </Link>
  );
}
