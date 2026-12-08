import 'server-only';

import { isIdentityDirectoryApiConfigured } from '@/auth-config';
import { AuthenticationNotConfiguredError } from '@/features/finance/authorization';
import { revokeIdentitySessions } from './session-revocation';

type KeycloakUser = {
  id: string;
  username: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  enabled: boolean;
  serviceAccountClientId?: string;
  financeRole?: 'fintrack-admin' | 'fintrack-viewer';
  identityAdministrator: boolean;
};

type AdminToken = { accessToken: string; expiresAt: number };
const runtimeGlobal = globalThis as typeof globalThis & {
  fintrackKeycloakAdminToken?: AdminToken;
  fintrackKeycloakAdminTokenRequest?: Promise<AdminToken>;
};
const realm = process.env.KEYCLOAK_REALM ?? 'fintrack';

export class IdentityDirectoryUnavailableError extends AuthenticationNotConfiguredError {
  constructor() {
    super();
    this.message = 'Identity directory administration is not configured.';
    this.name = 'IdentityDirectoryUnavailableError';
  }
}

async function accessToken() {
  if (!isIdentityDirectoryApiConfigured()) throw new IdentityDirectoryUnavailableError();
  const cached = runtimeGlobal.fintrackKeycloakAdminToken;
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.accessToken;
  if (runtimeGlobal.fintrackKeycloakAdminTokenRequest) {
    return (await runtimeGlobal.fintrackKeycloakAdminTokenRequest).accessToken;
  }

  runtimeGlobal.fintrackKeycloakAdminTokenRequest = (async () => {
    const baseUrl = process.env.KEYCLOAK_ADMIN_API_URL!.replace(/\/$/, '');
    const response = await fetch(`${baseUrl}/realms/${realm}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: process.env.KEYCLOAK_ADMIN_API_CLIENT_ID!,
        client_secret: process.env.KEYCLOAK_ADMIN_API_CLIENT_SECRET!,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      throw new Error(`Identity provider token request failed (${response.status}).`);
    const body = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== 'string' || typeof body.expires_in !== 'number') {
      throw new Error('Identity provider returned an invalid service token.');
    }
    const token = {
      accessToken: body.access_token,
      expiresAt: Date.now() + body.expires_in * 1000,
    };
    runtimeGlobal.fintrackKeycloakAdminToken = token;
    return token;
  })();
  try {
    return (await runtimeGlobal.fintrackKeycloakAdminTokenRequest).accessToken;
  } finally {
    runtimeGlobal.fintrackKeycloakAdminTokenRequest = undefined;
  }
}

async function adminRequest(path: string, init?: RequestInit) {
  const baseUrl = process.env.KEYCLOAK_ADMIN_API_URL!.replace(/\/$/, '');
  const response = await fetch(`${baseUrl}/admin/realms/${realm}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${await accessToken()}`,
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok)
    throw new Error(`Identity provider administration request failed (${response.status}).`);
  return response;
}

export async function identityUserExists(username: string, email: string) {
  const [userMatch, emailMatch] = await Promise.all([
    adminRequest(`/users?username=${encodeURIComponent(username)}&exact=true`),
    adminRequest(`/users?email=${encodeURIComponent(email)}&exact=true`),
  ]);
  const [users, emails] = (await Promise.all([userMatch.json(), emailMatch.json()])) as [
    unknown[],
    unknown[],
  ];
  return users.length > 0 || emails.length > 0;
}

async function ensureTargetIsNotIdentityAdministrator(id: string) {
  const userResponse = await adminRequest(`/users/${encodeURIComponent(id)}`);
  const user = (await userResponse.json()) as { serviceAccountClientId?: string };
  if (user.serviceAccountClientId) {
    throw new Error('Service account users cannot be changed from this console.');
  }
  const response = await adminRequest(`/users/${encodeURIComponent(id)}/role-mappings/realm`);
  const roles = (await response.json()) as Array<{ name?: string }>;
  if (roles.some(({ name }) => name === 'fintrack-user-admin')) {
    throw new Error('Identity administrator accounts cannot be changed from this console.');
  }
}

export async function listIdentityUsers(first = 0) {
  const pageSize = 25;
  const response = await adminRequest(
    `/users?first=${first}&max=${pageSize}&briefRepresentation=false`,
  );
  const users = (await response.json()) as KeycloakUser[];
  const mapped: KeycloakUser[] = [];
  for (let offset = 0; offset < users.length; offset += 8) {
    const batch = users.slice(offset, offset + 8);
    const results = await Promise.all(
      batch.map(async (user) => {
        const rolesResponse = await adminRequest(
          `/users/${encodeURIComponent(user.id)}/role-mappings/realm`,
        );
        const roles = (await rolesResponse.json()) as Array<{ name?: string }>;
        const financeRole = roles.some(({ name }) => name === 'fintrack-admin')
          ? 'fintrack-admin'
          : roles.some(({ name }) => name === 'fintrack-viewer')
            ? 'fintrack-viewer'
            : undefined;
        return {
          id: user.id,
          username: user.username,
          ...(user.email ? { email: user.email } : {}),
          ...(user.firstName ? { firstName: user.firstName } : {}),
          ...(user.lastName ? { lastName: user.lastName } : {}),
          enabled: user.enabled,
          ...(user.serviceAccountClientId
            ? { serviceAccountClientId: user.serviceAccountClientId }
            : {}),
          ...(financeRole ? { financeRole } : {}),
          identityAdministrator: roles.some(({ name }) => name === 'fintrack-user-admin'),
        } satisfies KeycloakUser;
      }),
    );
    mapped.push(...results.filter((user) => !user.serviceAccountClientId));
  }
  return { users: mapped, first, pageSize, hasNextPage: users.length === pageSize };
}

export async function createIdentityUser(input: {
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  temporaryPassword: string;
  financeRole: 'fintrack-admin' | 'fintrack-viewer';
}) {
  const createResponse = await adminRequest('/users', {
    method: 'POST',
    body: JSON.stringify({
      username: input.username,
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      enabled: true,
      emailVerified: false,
    }),
  });
  const location = createResponse.headers.get('location');
  const id = location?.split('/').filter(Boolean).at(-1);
  if (!id) throw new Error('Identity provider created the user without returning an identifier.');

  try {
    await adminRequest(`/users/${encodeURIComponent(id)}/reset-password`, {
      method: 'PUT',
      body: JSON.stringify({ type: 'password', value: input.temporaryPassword, temporary: true }),
    });
    const role = await adminRequest(`/roles/${encodeURIComponent(input.financeRole)}`);
    await adminRequest(`/users/${encodeURIComponent(id)}/role-mappings/realm`, {
      method: 'POST',
      body: JSON.stringify([await role.json()]),
    });
  } catch (error) {
    try {
      await adminRequest(`/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // An incomplete user has no application role and cannot sign into FinTrack.
    }
    throw error;
  }
  return { id, username: input.username };
}

export async function setIdentityUserEnabled(id: string, enabled: boolean) {
  await ensureTargetIsNotIdentityAdministrator(id);
  await revokeIdentitySessions(id);
  await adminRequest(`/users/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });
}

export async function setIdentityUserFinanceRole(
  id: string,
  financeRole: 'fintrack-admin' | 'fintrack-viewer',
) {
  await ensureTargetIsNotIdentityAdministrator(id);
  await revokeIdentitySessions(id);
  const userId = encodeURIComponent(id);
  const mappingsResponse = await adminRequest(`/users/${userId}/role-mappings/realm`);
  const mappings = (await mappingsResponse.json()) as Array<{ name?: string }>;
  const financeRoleNames = new Set(['fintrack-admin', 'fintrack-viewer']);
  const previousFinanceRoles = mappings.filter(
    (role) => role.name && financeRoleNames.has(role.name),
  );
  if (previousFinanceRoles.length > 0) {
    await adminRequest(`/users/${userId}/role-mappings/realm`, {
      method: 'DELETE',
      body: JSON.stringify(previousFinanceRoles),
    });
  }
  const role = await adminRequest(`/roles/${encodeURIComponent(financeRole)}`);
  await adminRequest(`/users/${userId}/role-mappings/realm`, {
    method: 'POST',
    body: JSON.stringify([await role.json()]),
  });
}
