'use client';

import { useEffect, useState } from 'react';
import { signIn, signOut, useSession } from 'next-auth/react';
import { DashboardIcon } from './dashboard-icon';
import { ConfirmDialog } from './confirm-dialog';
import { useToast } from './toast-provider';
import { ThemeToggle } from './theme-toggle';
import { BrandMark } from './brand-mark';

type User = {
  id: string;
  username: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  enabled: boolean;
  financeRole?: 'fintrack-admin' | 'fintrack-viewer';
  identityAdministrator: boolean;
};

type UserPage = { users: User[]; first: number; pageSize: number; hasNextPage: boolean };
const emptyForm = {
  username: '',
  email: '',
  firstName: '',
  lastName: '',
  temporaryPassword: '',
  financeRole: 'fintrack-viewer' as const,
};

export function IdentityAdmin({
  configured,
  directoryApiConfigured,
}: {
  configured: boolean;
  directoryApiConfigured: boolean;
}) {
  const { data: session } = useSession();
  const toast = useToast();
  const authorized = session?.user.identityAdmin === true;
  const [users, setUsers] = useState<User[]>([]);
  const [first, setFirst] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updatingUser, setUpdatingUser] = useState(false);
  const [pendingUserAction, setPendingUserAction] = useState<
    | { kind: 'toggle'; user: User; nextEnabled: boolean }
    | { kind: 'role'; user: User; nextRole: 'fintrack-admin' | 'fintrack-viewer' }
    | null
  >(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (!authorized || !directoryApiConfigured) return;
    let active = true;
    async function loadUsers() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/admin/users?first=${first}`, { cache: 'no-store' });
        const body = (await response.json()) as UserPage & { error?: string };
        if (!response.ok) throw new Error(body.error ?? 'Could not load users.');
        if (active) {
          setUsers(body.users);
          setHasNextPage(body.hasNextPage);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load users.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadUsers();
    return () => {
      active = false;
    };
  }, [authorized, directoryApiConfigured, first]);

  async function updateUser(
    id: string,
    changes: { enabled: boolean } | { financeRole: 'fintrack-admin' | 'fintrack-viewer' },
  ) {
    setError('');
    const response = await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(changes),
    });
    const body = (await response.json()) as { error?: string };
    if (!response.ok) throw new Error(body.error ?? 'Could not update user.');
    setUsers((current) => current.map((user) => (user.id === id ? { ...user, ...changes } : user)));
  }

  async function confirmUserAction() {
    if (!pendingUserAction) return;
    setUpdatingUser(true);
    try {
      if (pendingUserAction.kind === 'toggle') {
        await updateUser(pendingUserAction.user.id, { enabled: pendingUserAction.nextEnabled });
        toast.success({
          title: pendingUserAction.nextEnabled ? 'User enabled' : 'User disabled',
          description: `${pendingUserAction.user.username} is now ${pendingUserAction.nextEnabled ? 'active' : 'disabled'}.`,
        });
      } else {
        await updateUser(pendingUserAction.user.id, { financeRole: pendingUserAction.nextRole });
        toast.success({
          title: 'Role updated',
          description: `${pendingUserAction.user.username} now has ${pendingUserAction.nextRole === 'fintrack-admin' ? 'Finance admin' : 'View only'} access.`,
        });
      }
      setPendingUserAction(null);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not update user.';
      setError(message);
      toast.error({ title: 'Update failed', description: message });
    } finally {
      setUpdatingUser(false);
    }
  }

  async function createUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(form),
      });
      const body = (await response.json()) as { user?: { username: string }; error?: string };
      if (!response.ok) throw new Error(body.error ?? 'Could not create user.');
      setForm(emptyForm);
      const message = `Created ${body.user?.username ?? 'user'}. They must change the temporary password at sign-in.`;
      setNotice(message);
      toast.success({ title: 'User created', description: message });
      if (first === 0) {
        const refresh = await fetch('/api/admin/users?first=0', { cache: 'no-store' });
        const page = (await refresh.json()) as UserPage;
        if (refresh.ok) {
          setUsers(page.users);
          setHasNextPage(page.hasNextPage);
        }
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not create user.';
      setError(message);
      toast.error({ title: 'Could not create user', description: message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="identity-admin-page">
      <header className="identity-admin-header">
        <div className="public-brand">
          <BrandMark />
          <span>FinTrack Identity</span>
        </div>
        <ThemeToggle />
      </header>
      {!configured ? (
        <section className="identity-admin-card">
          <span className="public-feature-icon">
            <DashboardIcon name="settings" />
          </span>
          <h1>Identity administration is not configured</h1>
          <p>Configure the separate identity-admin OIDC client before using this console.</p>
        </section>
      ) : !authorized ? (
        <section className="identity-admin-card">
          <span className="public-feature-icon">
            <DashboardIcon name="shield" />
          </span>
          <p className="public-kicker">Separate administrator sign-in</p>
          <h1>Manage access to FinTrack</h1>
          <p>This identity-only client grants no access to financial accounts or records.</p>
          <button
            className="public-cta"
            type="button"
            onClick={() =>
              void signIn('keycloak-admin', { redirectTo: '/admin' }, { prompt: 'login' })
            }
          >
            Sign in to identity admin
          </button>
        </section>
      ) : (
        <section className="identity-admin-card identity-admin-card-wide">
          <div className="identity-admin-title-row">
            <div>
              <span className="public-kicker">
                <DashboardIcon name="shield" size={15} /> Identity administrator
              </span>
              <h1>Users</h1>
            </div>
            <button
              className="auth-button"
              type="button"
              onClick={() => void signOut({ redirectTo: '/admin' })}
            >
              Sign out
            </button>
          </div>
          <p>
            Signed in as {session.user.name ?? 'identity administrator'}. This session has no
            finance roles and cannot open finance pages or APIs.
          </p>
          {!directoryApiConfigured ? (
            <div className="admin-setup-notice" role="status">
              User management is disabled until a server-only Keycloak Admin API client with the
              documented least-privilege roles is configured.
            </div>
          ) : (
            <>
              {error && (
                <div className="form-alert form-alert-error" role="alert">
                  {error}
                </div>
              )}
              {notice && (
                <div className="form-alert form-alert-success" role="status">
                  {notice}
                </div>
              )}
              <form className="identity-user-form" onSubmit={createUser}>
                <h2>Add a user</h2>
                <div className="identity-user-form-grid">
                  <label>
                    Username
                    <input
                      required
                      minLength={3}
                      maxLength={60}
                      pattern="[A-Za-z0-9._-]+"
                      autoComplete="off"
                      value={form.username}
                      onChange={(event) => setForm({ ...form, username: event.target.value })}
                    />
                  </label>
                  <label>
                    Email
                    <input
                      required
                      type="email"
                      maxLength={254}
                      autoComplete="email"
                      value={form.email}
                      onChange={(event) => setForm({ ...form, email: event.target.value })}
                    />
                  </label>
                  <label>
                    First name
                    <input
                      required
                      maxLength={80}
                      autoComplete="given-name"
                      value={form.firstName}
                      onChange={(event) => setForm({ ...form, firstName: event.target.value })}
                    />
                  </label>
                  <label>
                    Last name
                    <input
                      required
                      maxLength={80}
                      autoComplete="family-name"
                      value={form.lastName}
                      onChange={(event) => setForm({ ...form, lastName: event.target.value })}
                    />
                  </label>
                  <label>
                    Temporary password
                    <input
                      required
                      type="password"
                      minLength={16}
                      maxLength={128}
                      autoComplete="new-password"
                      value={form.temporaryPassword}
                      onChange={(event) =>
                        setForm({ ...form, temporaryPassword: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    Finance access
                    <select
                      value={form.financeRole}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          financeRole: event.target.value as typeof form.financeRole,
                        })
                      }
                    >
                      <option value="fintrack-viewer">View only</option>
                      <option value="fintrack-admin">Finance admin</option>
                    </select>
                  </label>
                </div>
                <button className="primary-button" type="submit" disabled={saving}>
                  {saving ? 'Creating…' : 'Create user'}
                </button>
              </form>
              <div className="identity-users-heading">
                <h2>User access</h2>
                <span>Page {Math.floor(first / 25) + 1}</span>
              </div>
              {loading ? (
                <div className="skeleton identity-users-skeleton" aria-label="Loading users" />
              ) : (
                <div className="identity-users-table-wrap">
                  <table className="identity-users-table">
                    <thead>
                      <tr>
                        <th>User</th>
                        <th>Status</th>
                        <th>Access</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((user) => (
                        <tr key={user.id}>
                          <td>
                            <strong>
                              {[user.firstName, user.lastName].filter(Boolean).join(' ') ||
                                user.username}
                            </strong>
                            <small>{user.email ?? user.username}</small>
                          </td>
                          <td>
                            <span
                              className={`identity-status ${user.enabled ? 'identity-status-enabled' : ''}`}
                            >
                              {user.enabled ? 'Active' : 'Disabled'}
                            </span>
                          </td>
                          <td>
                            {user.identityAdministrator ? (
                              <span>Identity admin</span>
                            ) : (
                              <select
                                aria-label={`Finance role for ${user.username}`}
                                disabled={user.id === session.user.id}
                                value={user.financeRole ?? 'fintrack-viewer'}
                                onChange={(event) => {
                                  const nextRole = event.target.value as
                                    'fintrack-admin' | 'fintrack-viewer';
                                  if (nextRole !== (user.financeRole ?? 'fintrack-viewer')) {
                                    setPendingUserAction({ kind: 'role', user, nextRole });
                                  }
                                }}
                              >
                                <option value="fintrack-viewer">View only</option>
                                <option value="fintrack-admin">Finance admin</option>
                              </select>
                            )}
                          </td>
                          <td>
                            <button
                              className="auth-button"
                              type="button"
                              disabled={user.identityAdministrator || user.id === session.user.id}
                              onClick={() =>
                                setPendingUserAction({
                                  kind: 'toggle',
                                  user,
                                  nextEnabled: !user.enabled,
                                })
                              }
                            >
                              {user.enabled ? 'Disable' : 'Enable'}
                            </button>
                          </td>
                        </tr>
                      ))}
                      {!users.length && !loading && (
                        <tr>
                          <td colSpan={4}>No users found on this page.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="identity-pagination">
                <button
                  className="auth-button"
                  type="button"
                  disabled={first === 0 || loading}
                  onClick={() => setFirst(Math.max(0, first - 25))}
                >
                  Previous
                </button>
                <button
                  className="auth-button"
                  type="button"
                  disabled={!hasNextPage || loading}
                  onClick={() => setFirst(first + 25)}
                >
                  Next
                </button>
              </div>
              <div className="admin-setup-notice" role="note">
                Shared finance workspaces are not implemented yet. Keycloak identity groups do not
                grant access to financial records.
              </div>
            </>
          )}
        </section>
      )}

      <ConfirmDialog
        open={pendingUserAction !== null}
        title={
          pendingUserAction?.kind === 'toggle'
            ? pendingUserAction.nextEnabled
              ? `Enable ${pendingUserAction.user.username}?`
              : `Disable ${pendingUserAction.user.username}?`
            : `Change finance access for ${pendingUserAction?.user.username ?? 'user'}?`
        }
        description={
          pendingUserAction?.kind === 'toggle'
            ? pendingUserAction.nextEnabled
              ? 'This user will be able to sign in again immediately.'
              : 'This user will no longer be able to sign in to FinTrack.'
            : `Switch this user to ${pendingUserAction?.kind === 'role' && pendingUserAction.nextRole === 'fintrack-admin' ? 'Finance admin' : 'View only'} access?`
        }
        confirmLabel={
          pendingUserAction?.kind === 'toggle'
            ? pendingUserAction.nextEnabled
              ? 'Enable user'
              : 'Disable user'
            : 'Update role'
        }
        tone={
          pendingUserAction?.kind === 'toggle' && !pendingUserAction.nextEnabled
            ? 'danger'
            : 'warning'
        }
        busy={updatingUser}
        onCancel={() => setPendingUserAction(null)}
        onConfirm={() => void confirmUserAction()}
      />
    </main>
  );
}
