import NextAuth from 'next-auth';
import Keycloak from 'next-auth/providers/keycloak';
import { isFinanceRole, rolesFromKeycloakProfile } from './features/finance/roles';

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Keycloak({
      clientId: process.env.AUTH_KEYCLOAK_ID ?? 'fintrack-web',
      clientSecret: process.env.AUTH_KEYCLOAK_SECRET ?? '',
      issuer: process.env.AUTH_KEYCLOAK_ISSUER ?? 'http://localhost:8080/realms/fintrack',
    }),
  ],
  secret: process.env.AUTH_SECRET,
  trustHost: process.env.AUTH_TRUST_HOST === 'true' || process.env.NODE_ENV !== 'production',
  session: {
    strategy: 'jwt',
    maxAge: 8 * 60 * 60,
  },
  callbacks: {
    signIn({ account, profile }) {
      return account?.provider !== 'keycloak' || rolesFromKeycloakProfile(profile).length > 0;
    },
    jwt({ token, profile }) {
      if (profile) token.roles = rolesFromKeycloakProfile(profile);
      return token;
    },
    session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
        session.user.roles = Array.isArray(token.roles) ? token.roles.filter(isFinanceRole) : [];
      }
      return session;
    },
  },
});
