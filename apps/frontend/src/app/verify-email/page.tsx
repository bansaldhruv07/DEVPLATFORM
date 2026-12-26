import type { Metadata } from 'next';
import { VerifyEmail } from '@/components/marketing/Recovery';

export const metadata: Metadata = { title: 'Confirm email' };

export default function Page() {
  return <VerifyEmail />;
}
