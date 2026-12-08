import NextAuth from 'next-auth';
import Keycloak from 'next-auth/providers/keycloak';
import { authSessionMaxAgeSeconds, isAuthSessionExpired } from './auth-claims';
import { keycloakAuthorizationParams } from './auth-config';
import {
  hasIdentityAdminRole,
  canSignInToFinance,
  isFinanceRole,
  keycloakSubjectFromAccount,
  rolesFromKeycloakProfile,
} from './features/finance/roles';

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Keycloak({
      clientId: process.env.AUTH_KEYCLOAK_ID ?? 'fintrack-web',
      clientSecret: process.env.AUTH_KEYCLOAK_SECRET ?? '',
      issuer: process.env.AUTH_KEYCLOAK_ISSUER ?? 'http://localhost:8080/realms/fintrack',
      authorization: { params: keycloakAuthorizationParams },
    }),
    Keycloak({
      id: 'keycloak-admin',
      name: 'FinTrack Identity Admin',
      clientId: process.env.AUTH_KEYCLOAK_ADMIN_ID ?? 'fintrack-identity-admin',
      clientSecret: process.env.AUTH_KEYCLOAK_ADMIN_SECRET ?? '',
      issuer: process.env.AUTH_KEYCLOAK_ISSUER ?? 'http://localhost:8080/realms/fintrack',
      authorization: { params: keycloakAuthorizationParams },
    }),
  ],
  secret: process.env.AUTH_SECRET,
  trustHost: process.env.AUTH_TRUST_HOST === 'true' || process.env.NODE_ENV !== 'production',
  session: {
    strategy: 'jwt',
    maxAge: authSessionMaxAgeSeconds,
  },
  callbacks: {
    signIn({ account, profile }) {
      if (account?.provider === 'keycloak') return canSignInToFinance(profile);
      if (account?.provider === 'keycloak-admin') return hasIdentityAdminRole(profile);
      return false;
    },
    jwt({ token, account, profile }) {
      const keycloakSubject = keycloakSubjectFromAccount(account);
      if (keycloakSubject) {
        token.keycloakSubject = keycloakSubject;
        token.authenticatedAt = Math.floor(Date.now() / 1000);
        token.sessionIssuedAt = Date.now();
        token.authArea = account?.provider === 'keycloak-admin' ? 'identity-admin' : 'finance';
      }
      if (isAuthSessionExpired(token.authenticatedAt)) return null;
      if (profile) {
        token.roles = token.authArea === 'identity-admin' ? [] : rolesFromKeycloakProfile(profile);
        token.identityAdmin = token.authArea === 'identity-admin' && hasIdentityAdminRole(profile);
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        if (typeof token.keycloakSubject === 'string') {
          session.user.id = token.keycloakSubject;
        }
        session.user.roles = Array.isArray(token.roles) ? token.roles.filter(isFinanceRole) : [];
        session.user.identityAdmin =
          token.identityAdmin === true && token.authArea === 'identity-admin';
        if (typeof token.sessionIssuedAt === 'number') {
          session.user.sessionIssuedAt = token.sessionIssuedAt;
        }
      }
      return session;
    },
  },
});
