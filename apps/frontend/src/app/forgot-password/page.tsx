import type { Metadata } from 'next';
import { ForgotPassword } from '@/components/marketing/Recovery';

export const metadata: Metadata = { title: 'Forgot password' };

export default function Page() {
  return <ForgotPassword />;
}
