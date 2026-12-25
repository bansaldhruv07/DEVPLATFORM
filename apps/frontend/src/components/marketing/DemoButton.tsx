'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { auth, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui';
import { toast } from '@/components/ui/Toaster';

/** Creates a throwaway account with sample data and opens the workspace. */
export function DemoButton({
  size = 'lg',
  variant = 'primary',
  next = '/dashboard',
  className,
}: {
  size?: 'md' | 'lg';
  variant?: 'primary' | 'secondary';
  next?: string;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <Button
      size={size}
      variant={variant}
      busy={busy}
      className={className}
      onClick={async () => {
        setBusy(true);
        try {
          await auth.demo();
          router.push(next);
        } catch (error) {
          toast.error(errorMessage(error));
          setBusy(false);
        }
      }}
    >
      Try the live demo
      {!busy && <ArrowRight className="size-4" aria-hidden />}
    </Button>
  );
}
