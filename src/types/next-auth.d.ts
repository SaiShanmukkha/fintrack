import type { DefaultSession } from 'next-auth';
import type { FinanceRole } from '@/features/finance/roles';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      roles: FinanceRole[];
      identityAdmin: boolean;
      sessionIssuedAt?: number;
    } & DefaultSession['user'];
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    roles?: FinanceRole[];
    identityAdmin?: boolean;
    authArea?: 'finance' | 'identity-admin';
    sessionIssuedAt?: number;
  }
}
