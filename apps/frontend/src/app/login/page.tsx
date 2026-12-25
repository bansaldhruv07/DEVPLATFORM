import type { Metadata } from 'next';
import { AuthPage } from '@/components/marketing/AuthPage';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return <AuthPage mode="login" />;
}
