import type { DefaultSession } from 'next-auth';
import type { FinanceRole } from '@/features/finance/roles';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      roles: FinanceRole[];
    } & DefaultSession['user'];
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    roles?: FinanceRole[];
  }
}
