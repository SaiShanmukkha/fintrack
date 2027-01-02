'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { DashboardIcon } from '@/components/dashboard-icon';
import { useCanManageFinance } from '@/components/auth-controls';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
  FormDiscardDialog,
  FormDraftBanner,
  useUncontrolledFormDraft,
} from '@/components/form-draft-guard';
import { useToast } from '@/components/toast-provider';
import type { MerchantRecord } from './types';

type PendingMerchantAction =
  | { kind: 'archive'; merchant: MerchantRecord }
  | { kind: 'recycle'; merchant: MerchantRecord }
  | { kind: 'restore-bin'; merchant: MerchantRecord }
  | { kind: 'permanent-delete'; merchant: MerchantRecord };

export function MerchantManagement() {
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [merchants, setMerchants] = useState<MerchantRecord[]>([]);
  const [recycledCount, setRecycledCount] = useState(0);
  const [view, setView] = useState<'active' | 'recycle-bin'>('active');
  const [showArchived, setShowArchived] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<MerchantRecord | null>(null);
  const merchantDraft = useUncontrolledFormDraft('merchant', showForm, editing === null);
  const [pendingAction, setPendingAction] = useState<PendingMerchantAction | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadMerchants = useCallback(async () => {
    if (hasLoaded) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const url =
        view === 'recycle-bin'
          ? '/api/merchants?recycled=true'
          : `/api/merchants${showArchived ? '?includeArchived=true' : ''}`;
      const response = await fetch(url, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not load merchants.');
      const list = body.merchants as MerchantRecord[];
      setMerchants(list);
      if (view === 'recycle-bin') {
        setRecycledCount(list.length);
      } else if (typeof body.recycledCount === 'number') {
        setRecycledCount(body.recycledCount);
      }
      setError('');
      setHasLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load merchants.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [hasLoaded, showArchived, view]);

  useEffect(() => {
    // Load owner-scoped merchants after mount or view toggle.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMerchants();
  }, [loadMerchants]);

  async function saveMerchant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const name = String(form.get('name') ?? '').trim();
    try {
      const response = await fetch(editing ? `/api/merchants/${editing.id}` : '/api/merchants', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save merchant.');
      const message = editing
        ? `${body.merchant.name} was updated.`
        : `${body.merchant.name} was added.`;
      setSuccess(message);
      toast.success(message);
      merchantDraft.clearDraft(true);
      setEditing(null);
      setShowForm(false);
      formElement.reset();
      setView('active');
      await loadMerchants();
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Could not save merchant.';
      setError(message);
      toast.error(message);
    }
  }

  async function executePendingAction() {
    if (!pendingAction) return;
    setError('');
    setSuccess('');
    setIsSubmitting(true);
    const { merchant } = pendingAction;
    try {
      if (pendingAction.kind === 'permanent-delete') {
        const response = await fetch(`/api/merchants/${merchant.id}`, { method: 'DELETE' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not permanently delete merchant.');
        const message = `${merchant.name} was permanently deleted.`;
        setSuccess(message);
        toast.success(message);
      } else {
        const payload =
          pendingAction.kind === 'archive'
            ? { archived: !merchant.archived }
            : pendingAction.kind === 'recycle'
              ? { recycled: true }
              : { recycled: false };
        const response = await fetch(`/api/merchants/${merchant.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not update merchant.');
        const message =
          pendingAction.kind === 'archive'
            ? merchant.archived
              ? `${merchant.name} was restored.`
              : `${merchant.name} was archived.`
            : pendingAction.kind === 'recycle'
              ? `${merchant.name} was moved to the recycle bin.`
              : `${merchant.name} was restored from the recycle bin.`;
        setSuccess(message);
        toast.success(message);
      }
      setPendingAction(null);
      await loadMerchants();
    } catch (updateError) {
      const message =
        updateError instanceof Error ? updateError.message : 'Could not update merchant.';
      setError(message);
      toast.error(message);
      setPendingAction(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  function startEdit(merchant: MerchantRecord) {
    setEditing(merchant);
    setShowForm(true);
    setError('');
    window.setTimeout(() => document.getElementById('merchant-name')?.focus(), 0);
  }

  const activeCount = merchants.filter((m) => !m.archived).length;

  return (
    <div className="management-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">WHERE YOU SHOP</p>
          <h1>Merchants</h1>
          <p className="heading-subtitle">
            Track stores and vendors like Walmart, Target, or Amazon. Merchants with active
            transactions can be archived, while unused merchants go to the recycle bin before
            permanent deletion.
          </p>
        </div>
        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              if (showForm && !editing) {
                merchantDraft.requestClose(() => {
                  setEditing(null);
                  setShowForm(false);
                  setError('');
                });
              } else {
                setEditing(null);
                setShowForm(true);
                setError('');
              }
            }}
          >
            <DashboardIcon name="plus" size={18} />
            {showForm && !editing ? 'Close form' : 'Add merchant'}
          </button>
        )}
      </div>

      <div className="management-note">
        <span className="sample-dot" /> Merchants are normalized automatically to prevent
        duplicates, with &ldquo;Other&rdquo; always available.
      </div>

      {error && (
        <p className="form-alert error-alert" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="form-alert success-alert" role="status">
          {success}
        </p>
      )}

      {showForm && canManage && (
        <section className="panel entry-panel" aria-labelledby="merchant-form-title">
          <div className="panel-heading">
            <div>
              <h2 id="merchant-form-title">
                {editing ? `Edit ${editing.name}` : 'Add a merchant'}
              </h2>
              <p>Use consistent store names to keep purchase history clean.</p>
            </div>
          </div>
          {!editing && (
            <FormDraftBanner
              visible={merchantDraft.hasDraft || merchantDraft.isDirty}
              restored={merchantDraft.draftRestored}
              onClear={() => merchantDraft.clearDraft(true)}
            />
          )}
          <form
            ref={(el) => merchantDraft.attachForm(el)}
            className="finance-form"
            onSubmit={saveMerchant}
            onInput={merchantDraft.handleFormChange}
            onChange={merchantDraft.handleFormChange}
            key={editing?.id ?? 'new'}
          >
            <label className="form-field">
              <span>
                Merchant name <b>*</b>
              </span>
              <input
                id="merchant-name"
                name="name"
                required
                maxLength={80}
                defaultValue={editing?.name ?? ''}
                placeholder="e.g. Walmart, Target, Costco, Amazon"
                autoComplete="off"
              />
            </label>
            <div className="form-actions">
              <span>
                {editing
                  ? 'Renaming updates how this merchant appears on past purchases.'
                  : 'New merchants appear immediately in purchase autosuggest.'}
              </span>
              <div className="form-actions-buttons">
                <button
                  className="filter-button"
                  type="button"
                  onClick={() =>
                    merchantDraft.requestClose(() => {
                      setEditing(null);
                      setShowForm(false);
                      setError('');
                    })
                  }
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit">
                  {editing ? 'Save changes' : 'Save merchant'}{' '}
                  <DashboardIcon name="arrow-up" size={15} />
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      <section className="account-overview">
        <div className="section-title-row account-overview-bar">
          <div>
            <h2>
              {view === 'recycle-bin' ? 'Recycle bin' : 'Saved merchants'}{' '}
              <span className="count-pill">
                {view === 'recycle-bin' ? merchants.length : activeCount}
              </span>
            </h2>
            <p>
              {view === 'recycle-bin'
                ? 'Unused merchants stay here until you restore or permanently delete them.'
                : 'Manage stores across your purchase history.'}
            </p>
          </div>
          <div className="account-view-controls">
            <div className="segmented-tabs" role="tablist" aria-label="Merchant views">
              <button
                type="button"
                role="tab"
                aria-selected={view === 'active'}
                className={`segmented-tab ${view === 'active' ? 'is-active' : ''}`}
                onClick={() => setView('active')}
              >
                Merchants
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'recycle-bin'}
                className={`segmented-tab ${view === 'recycle-bin' ? 'is-active' : ''}`}
                onClick={() => setView('recycle-bin')}
              >
                <DashboardIcon name="trash" size={13} />
                Recycle bin
                {recycledCount > 0 && <span className="segmented-count">{recycledCount}</span>}
              </button>
            </div>
            {view === 'active' && (
              <label className="archived-toggle">
                <span className="archived-toggle-label">Show archived</span>
                <span className="settings-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={showArchived}
                    onChange={(event) => setShowArchived(event.target.checked)}
                  />
                  <span className="settings-switch-track" aria-hidden="true" />
                </span>
              </label>
            )}
          </div>
        </div>

        {isLoading && !hasLoaded ? (
          <div className="empty-state panel">
            <span className="loading-orbit" />
            <strong>Loading your merchants</strong>
            <p>Getting your store list ready...</p>
          </div>
        ) : merchants.length === 0 ? (
          <div className="empty-state panel">
            <span className="empty-icon">
              <DashboardIcon name={view === 'recycle-bin' ? 'trash' : 'bag'} size={22} />
            </span>
            <strong>
              {view === 'recycle-bin' ? 'Your recycle bin is empty' : 'No merchants yet'}
            </strong>
            <p>
              {view === 'recycle-bin'
                ? 'Unused merchants moved to the recycle bin appear here.'
                : 'Add stores here or type a new store name when logging a purchase.'}
            </p>
          </div>
        ) : (
          <div className={`entity-list ${isRefreshing ? 'is-refreshing' : ''}`}>
            {merchants.map((merchant) => {
              const hasTransactions = merchant.transactionCount > 0;
              return (
                <article
                  className={`entity-row ${merchant.archived ? 'is-archived' : ''}`}
                  key={merchant.id}
                >
                  <div className="entity-main">
                    <span className="account-type-icon bank-tone">
                      <DashboardIcon name="bag" size={18} />
                    </span>
                    <div>
                      <div className="entity-title-row">
                        <strong>{merchant.name}</strong>
                        {merchant.isDefault && <span className="status-pill">Built-in</span>}
                        {merchant.archived && <span className="status-pill muted">Archived</span>}
                      </div>
                      <p className="entity-meta">
                        {merchant.transactionCount}{' '}
                        {merchant.transactionCount === 1 ? 'transaction' : 'transactions'}
                        {hasTransactions && (
                          <>
                            {' · '}
                            <Link
                              href={`/transactions?merchantId=${merchant.id}`}
                              className="inline-link"
                            >
                              View purchases
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  {canManage && !merchant.isDefault && (
                    <div className="entity-actions">
                      {view === 'recycle-bin' ? (
                        <>
                          <button
                            className="account-footer-btn"
                            type="button"
                            onClick={() => setPendingAction({ kind: 'restore-bin', merchant })}
                          >
                            <DashboardIcon name="restore" size={12} />
                            Restore
                          </button>
                          <button
                            className="account-footer-btn is-danger"
                            type="button"
                            disabled={hasTransactions}
                            title={
                              hasTransactions
                                ? 'Merchants with transactions cannot be permanently deleted.'
                                : 'Permanently delete this merchant'
                            }
                            onClick={() => setPendingAction({ kind: 'permanent-delete', merchant })}
                          >
                            <DashboardIcon name="trash" size={12} />
                            Delete permanently
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="account-footer-btn"
                            type="button"
                            onClick={() => startEdit(merchant)}
                          >
                            Rename
                          </button>
                          <button
                            className="account-footer-btn"
                            type="button"
                            onClick={() => setPendingAction({ kind: 'archive', merchant })}
                          >
                            {merchant.archived ? 'Restore' : 'Archive'}
                          </button>
                          <button
                            className="account-footer-btn is-danger"
                            type="button"
                            disabled={hasTransactions}
                            title={
                              hasTransactions
                                ? 'Has active transactions — archive instead of deleting.'
                                : 'Move to recycle bin'
                            }
                            onClick={() => setPendingAction({ kind: 'recycle', merchant })}
                          >
                            <DashboardIcon name="trash" size={12} />
                            Recycle bin
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={pendingAction !== null}
        title={
          pendingAction?.kind === 'permanent-delete'
            ? `Permanently delete ${pendingAction.merchant.name}?`
            : pendingAction?.kind === 'recycle'
              ? `Move ${pendingAction.merchant.name} to recycle bin?`
              : pendingAction?.kind === 'restore-bin'
                ? `Restore ${pendingAction.merchant.name}?`
                : pendingAction?.merchant.archived
                  ? `Restore ${pendingAction.merchant.name}?`
                  : `Archive ${pendingAction?.merchant.name ?? 'merchant'}?`
        }
        description={
          pendingAction?.kind === 'permanent-delete'
            ? 'This permanently removes the merchant and cannot be undone.'
            : pendingAction?.kind === 'recycle'
              ? 'You can restore this merchant from the recycle bin or permanently delete it later.'
              : pendingAction?.kind === 'restore-bin'
                ? 'This merchant will return to your active merchant list.'
                : pendingAction?.merchant.archived
                  ? 'This merchant will become selectable for new purchases again.'
                  : 'Existing transactions keep this merchant, but it will be hidden from new purchase suggestions.'
        }
        confirmLabel={
          pendingAction?.kind === 'permanent-delete'
            ? 'Delete permanently'
            : pendingAction?.kind === 'recycle'
              ? 'Move to recycle bin'
              : pendingAction?.kind === 'restore-bin' || pendingAction?.merchant.archived
                ? 'Restore'
                : 'Archive'
        }
        tone={
          pendingAction?.kind === 'permanent-delete'
            ? 'danger'
            : pendingAction?.kind === 'recycle'
              ? 'warning'
              : 'primary'
        }
        busy={isSubmitting}
        onConfirm={() => void executePendingAction()}
        onCancel={() => setPendingAction(null)}
      />
      <FormDiscardDialog
        open={merchantDraft.confirmOpen}
        onConfirm={merchantDraft.confirmDiscard}
        onCancel={merchantDraft.cancelDiscard}
      />
    </div>
  );
}
