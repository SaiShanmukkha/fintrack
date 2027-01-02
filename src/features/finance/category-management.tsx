'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { DashboardIcon, type IconName } from '@/components/dashboard-icon';
import { useCanManageFinance } from '@/components/auth-controls';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
  FormDiscardDialog,
  FormDraftBanner,
  useUncontrolledFormDraft,
} from '@/components/form-draft-guard';
import { useToast } from '@/components/toast-provider';
import {
  categoryIconNames,
  categoryIconOptions,
  categoryTypes,
  type CategoryIconName,
  type CategoryRecord,
  type CategoryType,
} from './types';

const categoryIconSet = new Set<string>(categoryIconNames);
const categoryColors = ['green', 'blue', 'purple', 'gray', 'orange', 'yellow', 'red', 'pink'];

type PendingCategoryAction =
  | { kind: 'archive'; category: CategoryRecord }
  | { kind: 'recycle'; category: CategoryRecord }
  | { kind: 'restore-bin'; category: CategoryRecord }
  | { kind: 'permanent-delete'; category: CategoryRecord }
  | { kind: 'edit'; category: CategoryRecord; payload: Record<string, FormDataEntryValue> };

export function CategoryManagement() {
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [recycledCount, setRecycledCount] = useState(0);
  const [view, setView] = useState<'active' | 'recycle-bin'>('active');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<CategoryRecord | null>(null);
  const [selectedIcon, setSelectedIcon] = useState<CategoryIconName>('dots');
  const [selectedColor, setSelectedColor] = useState('green');
  const categoryDraft = useUncontrolledFormDraft('category', showForm, editing === null);
  const [pendingAction, setPendingAction] = useState<PendingCategoryAction | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadCategories = useCallback(async () => {
    if (hasLoaded) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const url =
        view === 'recycle-bin'
          ? '/api/categories?recycled=true'
          : `/api/categories${showArchived ? '?includeArchived=true' : ''}`;
      const response = await fetch(url, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not load categories.');
      const list = body.categories as CategoryRecord[];
      setCategories(list);
      if (view === 'recycle-bin') {
        setRecycledCount(list.length);
      } else if (typeof body.recycledCount === 'number') {
        setRecycledCount(body.recycledCount);
      }
      setError('');
      setHasLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load categories.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [hasLoaded, showArchived, view]);

  useEffect(() => {
    // The loader updates state only after its asynchronous MongoDB-backed request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadCategories();
  }, [loadCategories]);

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = Object.fromEntries(form.entries());

    if (editing) {
      setPendingAction({ kind: 'edit', category: editing, payload });
      return;
    }

    try {
      const response = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save category.');
      const message = `${body.category.name} was added.`;
      setSuccess(message);
      toast.success(message);
      categoryDraft.clearDraft(true);
      setShowForm(false);
      formElement.reset();
      await loadCategories();
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Could not save category.';
      setError(message);
      toast.error(message);
    }
  }

  async function executePendingAction() {
    if (!pendingAction) return;
    setError('');
    setSuccess('');
    setIsSubmitting(true);
    try {
      if (pendingAction.kind === 'edit') {
        const response = await fetch(`/api/categories/${pendingAction.category.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pendingAction.payload),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not update category.');
        const message = 'Category updated.';
        setSuccess(message);
        toast.success(message);
        categoryDraft.clearDraft(true);
        setEditing(null);
        setShowForm(false);
      } else if (pendingAction.kind === 'permanent-delete') {
        const { category } = pendingAction;
        const response = await fetch(`/api/categories/${category.id}`, { method: 'DELETE' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not permanently delete category.');
        const message = `${category.name} was permanently deleted.`;
        setSuccess(message);
        toast.success(message);
      } else {
        const { category } = pendingAction;
        const payload =
          pendingAction.kind === 'archive'
            ? { archived: !category.archived }
            : pendingAction.kind === 'recycle'
              ? { recycled: true }
              : { recycled: false };
        const response = await fetch(`/api/categories/${category.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not update category.');
        const message =
          pendingAction.kind === 'archive'
            ? category.archived
              ? `${category.name} was restored.`
              : `${category.name} was archived.`
            : pendingAction.kind === 'recycle'
              ? `${category.name} was moved to the recycle bin.`
              : `${category.name} was restored from the recycle bin.`;
        setSuccess(message);
        toast.success(message);
      }
      setPendingAction(null);
      await loadCategories();
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Could not update category.';
      setError(message);
      toast.error(message);
      setPendingAction(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  function startEdit(category: CategoryRecord) {
    setEditing(category);
    setSelectedIcon(
      categoryIconSet.has(category.icon) ? (category.icon as CategoryIconName) : 'dots',
    );
    setSelectedColor(categoryColors.includes(category.color) ? category.color : 'green');
    setShowForm(true);
    setError('');
    window.setTimeout(() => document.getElementById('category-name')?.focus(), 0);
  }

  const activeCategories = categories.filter((category) => !category.archived);
  const incomeCategories = categories.filter((category) => category.type === 'income');
  const expenseCategories = categories.filter((category) => category.type === 'expense');

  return (
    <div className="management-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">MAKE IT YOURS</p>
          <h1>Categories</h1>
          <p className="heading-subtitle">
            Give every dollar a place with categories that fit your life.
          </p>
        </div>
        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              if (showForm && !editing) {
                categoryDraft.requestClose(() => {
                  setEditing(null);
                  setShowForm(false);
                  setError('');
                });
              } else {
                setEditing(null);
                setSelectedIcon('dots');
                setSelectedColor('green');
                setShowForm(true);
                setError('');
              }
            }}
          >
            <DashboardIcon name="plus" size={18} />
            {showForm && !editing ? 'Close form' : 'Add category'}
          </button>
        )}
      </div>

      <div className="management-note">
        <span className="sample-dot" /> {categories.filter((category) => category.isDefault).length}{' '}
        helpful defaults are ready for your profile.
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

      {canManage && showForm && (
        <section
          className="panel entry-panel category-entry-panel"
          aria-labelledby="category-form-title"
        >
          <div className="panel-heading">
            <div>
              <h2 id="category-form-title">{editing ? 'Edit category' : 'Create a category'}</h2>
              <p>Choose a clear name and an icon that makes it easy to spot.</p>
            </div>
            <span className="form-step">
              {editing ? 'EDIT' : '01'} <i>/</i> 02
            </span>
          </div>
          {!editing && (
            <FormDraftBanner
              visible={categoryDraft.hasDraft || categoryDraft.isDirty}
              restored={categoryDraft.draftRestored}
              onClear={() => {
                categoryDraft.clearDraft(true);
                setSelectedIcon('dots');
                setSelectedColor('green');
              }}
            />
          )}
          <form
            ref={(el) => categoryDraft.attachForm(el)}
            key={editing?.id ?? 'new-category'}
            className="finance-form category-form"
            onSubmit={saveCategory}
            onInput={categoryDraft.handleFormChange}
            onChange={categoryDraft.handleFormChange}
          >
            <label className="form-field">
              <span>
                Category name <b>*</b>
              </span>
              <input
                id="category-name"
                name="name"
                required
                maxLength={48}
                defaultValue={editing?.name ?? ''}
                placeholder="e.g. Childcare"
                autoComplete="off"
              />
            </label>
            <label className="form-field">
              <span>
                Type <b>*</b>
              </span>
              <select name="type" required defaultValue={editing?.type ?? 'expense'}>
                {categoryTypes.map((type) => (
                  <option value={type} key={type}>
                    {type === 'income' ? 'Income' : 'Expense'}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Color</span>
              <select
                name="color"
                value={selectedColor}
                onChange={(event) => setSelectedColor(event.target.value)}
              >
                {categoryColors.map((color) => (
                  <option value={color} key={color}>
                    {color.charAt(0).toUpperCase() + color.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-field category-icon-field">
              <span className="category-icon-field-head">
                <span>Icon</span>
                <span className="category-icon-selected-preview">
                  <span className={`managed-category-icon ${selectedColor}`}>
                    <DashboardIcon name={selectedIcon} size={14} />
                  </span>
                  <small>
                    {categoryIconOptions.find((opt) => opt.value === selectedIcon)?.label ??
                      'Other'}
                  </small>
                </span>
              </span>
              <input type="hidden" name="icon" value={selectedIcon} />
              <div className="category-icon-picker" role="radiogroup" aria-label="Category icon">
                {categoryIconOptions.map((option) => {
                  const isSelected = selectedIcon === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      aria-label={option.label}
                      title={option.label}
                      className={`category-icon-option ${isSelected ? `is-selected ${selectedColor}` : ''}`}
                      onClick={() => setSelectedIcon(option.value)}
                    >
                      <DashboardIcon name={option.value} size={16} />
                      <span>{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="form-actions">
              <span>Built-in categories can be renamed or archived.</span>
              <div className="form-actions-buttons">
                <button
                  className="filter-button"
                  type="button"
                  onClick={() =>
                    categoryDraft.requestClose(() => {
                      setEditing(null);
                      setShowForm(false);
                      setError('');
                    })
                  }
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit">
                  {editing ? 'Save changes' : 'Create category'}{' '}
                  <DashboardIcon name="arrow-up" size={15} />
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      <section className="category-overview">
        <div className="section-title-row">
          <div>
            <h2>
              {view === 'recycle-bin' ? 'Recycle bin' : 'All categories'}{' '}
              <span className="count-pill">
                {view === 'recycle-bin' ? categories.length : activeCategories.length}
              </span>
            </h2>
            <p>
              {view === 'recycle-bin'
                ? 'Unused custom categories can be restored or permanently deleted.'
                : 'Keep income and spending easy to understand.'}
            </p>
          </div>
          <div className="account-view-controls">
            <div className="segmented-tabs" role="tablist" aria-label="Category views">
              <button
                type="button"
                role="tab"
                aria-selected={view === 'active'}
                className={`segmented-tab ${view === 'active' ? 'is-active' : ''}`}
                onClick={() => setView('active')}
              >
                Categories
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
            <strong>Loading your categories</strong>
            <p>Getting your finance workspace ready...</p>
          </div>
        ) : categories.length === 0 ? (
          <div className="empty-state panel">
            <span className="empty-icon">
              <DashboardIcon name={view === 'recycle-bin' ? 'trash' : 'receipt'} size={22} />
            </span>
            <strong>
              {view === 'recycle-bin' ? 'Your recycle bin is empty' : 'No categories yet'}
            </strong>
            <p>
              {view === 'recycle-bin'
                ? 'Unused custom categories moved to the recycle bin appear here.'
                : "Create a category when you're ready to organize your finances."}
            </p>
          </div>
        ) : (
          <div className={`category-groups ${isRefreshing ? 'is-refreshing' : ''}`}>
            <CategoryGroup
              title="Income"
              description="Money coming in"
              type="income"
              categories={incomeCategories}
              canManage={canManage}
              isRecycleBin={view === 'recycle-bin'}
              onEdit={startEdit}
              onArchive={(category) => setPendingAction({ kind: 'archive', category })}
              onRecycle={(category) => setPendingAction({ kind: 'recycle', category })}
              onRestoreBin={(category) => setPendingAction({ kind: 'restore-bin', category })}
              onPermanentDelete={(category) =>
                setPendingAction({ kind: 'permanent-delete', category })
              }
            />
            <CategoryGroup
              title="Expenses"
              description="Money going out"
              type="expense"
              categories={expenseCategories}
              canManage={canManage}
              isRecycleBin={view === 'recycle-bin'}
              onEdit={startEdit}
              onArchive={(category) => setPendingAction({ kind: 'archive', category })}
              onRecycle={(category) => setPendingAction({ kind: 'recycle', category })}
              onRestoreBin={(category) => setPendingAction({ kind: 'restore-bin', category })}
              onPermanentDelete={(category) =>
                setPendingAction({ kind: 'permanent-delete', category })
              }
            />
          </div>
        )}
      </section>

      <ConfirmDialog
        open={pendingAction !== null}
        title={
          pendingAction?.kind === 'edit'
            ? 'Save category changes?'
            : pendingAction?.kind === 'permanent-delete'
              ? 'Permanently delete category?'
              : pendingAction?.kind === 'recycle'
                ? 'Move category to recycle bin?'
                : pendingAction?.kind === 'restore-bin'
                  ? 'Restore from recycle bin?'
                  : pendingAction?.category.archived
                    ? 'Restore category?'
                    : 'Archive category?'
        }
        description={
          pendingAction?.kind === 'edit'
            ? `Update "${pendingAction.category.name}" across your workspace?`
            : pendingAction?.kind === 'permanent-delete'
              ? `Permanently delete "${pendingAction.category.name}"? This cannot be undone.`
              : pendingAction?.kind === 'recycle'
                ? `Send "${pendingAction.category.name}" to the recycle bin? You can restore or permanently delete it later.`
                : pendingAction?.kind === 'restore-bin'
                  ? `Restore "${pendingAction.category.name}" back to your active categories?`
                  : pendingAction?.category.archived
                    ? `Restore "${pendingAction.category.name}" so it can be selected in new transactions again?`
                    : `Archive "${pendingAction?.category.name}"? Past transactions stay untouched.`
        }
        confirmLabel={
          pendingAction?.kind === 'edit'
            ? 'Save changes'
            : pendingAction?.kind === 'permanent-delete'
              ? 'Delete permanently'
              : pendingAction?.kind === 'recycle'
                ? 'Move to recycle bin'
                : pendingAction?.kind === 'restore-bin'
                  ? 'Restore category'
                  : pendingAction?.category.archived
                    ? 'Restore category'
                    : 'Archive category'
        }
        tone={
          pendingAction?.kind === 'permanent-delete'
            ? 'danger'
            : pendingAction?.kind === 'edit' || pendingAction?.kind === 'restore-bin'
              ? 'primary'
              : 'warning'
        }
        busy={isSubmitting}
        onConfirm={() => void executePendingAction()}
        onCancel={() => setPendingAction(null)}
      />
      <FormDiscardDialog
        open={categoryDraft.confirmOpen}
        onConfirm={categoryDraft.confirmDiscard}
        onCancel={categoryDraft.cancelDiscard}
      />
    </div>
  );
}

function CategoryGroup({
  title,
  description,
  type,
  categories,
  canManage,
  isRecycleBin,
  onEdit,
  onArchive,
  onRecycle,
  onRestoreBin,
  onPermanentDelete,
}: {
  title: string;
  description: string;
  type: CategoryType;
  categories: CategoryRecord[];
  canManage: boolean;
  isRecycleBin: boolean;
  onEdit: (category: CategoryRecord) => void;
  onArchive: (category: CategoryRecord) => void;
  onRecycle: (category: CategoryRecord) => void;
  onRestoreBin: (category: CategoryRecord) => void;
  onPermanentDelete: (category: CategoryRecord) => void;
}) {
  return (
    <section className="panel category-group" aria-label={`${title} categories`}>
      <div className="category-group-heading">
        <span className={`category-group-icon ${type}`}>
          <DashboardIcon name={type === 'income' ? 'arrow-down' : 'arrow-up'} size={17} />
        </span>
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <span className="count-pill">
          {categories.filter((category) => !category.archived).length}
        </span>
      </div>
      <div className="managed-category-list">
        {categories.map((category) => (
          <div
            className={`managed-category-row ${category.archived ? 'is-archived' : ''}`}
            key={category.id}
          >
            <span className={`managed-category-icon ${category.color}`}>
              <CategoryIcon name={category.icon} />
            </span>
            <span className="managed-category-name">
              <strong>{category.name}</strong>
              {category.isDefault && (
                <small className="category-tag category-tag-default">Default</small>
              )}
              {category.archived && (
                <small className="category-tag category-tag-archived">Archived</small>
              )}
              {category.transactionCount > 0 && (
                <small className="category-tag">
                  {category.transactionCount}{' '}
                  {category.transactionCount === 1 ? 'entry' : 'entries'}
                </small>
              )}
            </span>
            {canManage && isRecycleBin ? (
              <>
                <button
                  className="category-action"
                  type="button"
                  aria-label={`Restore ${category.name}`}
                  title="Restore from recycle bin"
                  onClick={() => onRestoreBin(category)}
                >
                  <DashboardIcon name="restore" size={15} />
                </button>
                <button
                  className="category-action archive-action"
                  type="button"
                  disabled={category.isDefault || category.transactionCount > 0}
                  aria-label={`Permanently delete ${category.name}`}
                  title={
                    category.transactionCount > 0
                      ? 'Categories with transactions cannot be permanently deleted'
                      : 'Permanently delete category'
                  }
                  onClick={() => onPermanentDelete(category)}
                >
                  <DashboardIcon name="trash" size={15} />
                </button>
              </>
            ) : (
              <>
                {canManage && (
                  <button
                    className="category-action"
                    type="button"
                    aria-label={`Edit ${category.name}`}
                    onClick={() => onEdit(category)}
                  >
                    <DashboardIcon name="settings" size={15} />
                  </button>
                )}
                {canManage && (
                  <button
                    className="category-action archive-action"
                    type="button"
                    aria-label={
                      category.archived ? `Restore ${category.name}` : `Archive ${category.name}`
                    }
                    title={category.archived ? 'Restore category' : 'Archive category'}
                    onClick={() => onArchive(category)}
                  >
                    <DashboardIcon name={category.archived ? 'check' : 'more'} size={16} />
                  </button>
                )}
                {canManage && !category.isDefault && (
                  <button
                    className="category-action archive-action"
                    type="button"
                    disabled={category.transactionCount > 0}
                    aria-label={`Move ${category.name} to recycle bin`}
                    title={
                      category.transactionCount > 0
                        ? 'Has associated transactions — archive instead of deleting'
                        : 'Move to recycle bin'
                    }
                    onClick={() => onRecycle(category)}
                  >
                    <DashboardIcon name="trash" size={15} />
                  </button>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function CategoryIcon({ name }: { name: string }) {
  const iconName: IconName = categoryIconSet.has(name) ? (name as IconName) : 'dots';
  return <DashboardIcon name={iconName} size={17} />;
}
