export const keycloakAuthorizationParams = { scope: 'openid' } as const;

export function isFinanceAuthConfigured(): boolean {
  return Boolean(
    process.env.AUTH_SECRET &&
    process.env.AUTH_KEYCLOAK_ID &&
    process.env.AUTH_KEYCLOAK_SECRET &&
    process.env.AUTH_KEYCLOAK_ISSUER,
  );
}

export function isIdentityAdminAuthConfigured(): boolean {
  return Boolean(
    process.env.AUTH_SECRET &&
    process.env.AUTH_KEYCLOAK_ISSUER &&
    process.env.AUTH_KEYCLOAK_ADMIN_ID &&
    process.env.AUTH_KEYCLOAK_ADMIN_SECRET,
  );
}

export function isIdentityDirectoryApiConfigured(): boolean {
  return Boolean(
    isIdentityAdminAuthConfigured() &&
    process.env.KEYCLOAK_ADMIN_API_CLIENT_ID &&
    process.env.KEYCLOAK_ADMIN_API_CLIENT_SECRET &&
    process.env.KEYCLOAK_ADMIN_API_URL,
  );
}
