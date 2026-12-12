'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { DashboardIcon } from '@/components/dashboard-icon';
import { useCanManageFinance } from '@/components/auth-controls';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useToast } from '@/components/toast-provider';
import { categoryTypes, type CategoryRecord, type CategoryType } from './types';

const categoryIcons = [
  'home',
  'basket',
  'coffee',
  'car',
  'bolt',
  'heart',
  'shield',
  'bag',
  'repeat',
  'receipt',
  'briefcase',
  'chart',
  'sparkle',
  'plus',
  'dots',
];
const categoryColors = ['green', 'blue', 'purple', 'gray', 'orange', 'yellow', 'red', 'pink'];

type PendingCategoryAction =
  | { kind: 'archive'; category: CategoryRecord }
  | { kind: 'edit'; category: CategoryRecord; payload: Record<string, FormDataEntryValue> };

export function CategoryManagement() {
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<CategoryRecord | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingCategoryAction | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadCategories = useCallback(async () => {
    try {
      const response = await fetch(`/api/categories${showArchived ? '?includeArchived=true' : ''}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not load categories.');
      setCategories(body.categories as CategoryRecord[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load categories.');
    } finally {
      setIsLoading(false);
    }
  }, [showArchived]);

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
        setEditing(null);
        setShowForm(false);
      } else {
        const { category } = pendingAction;
        const response = await fetch(`/api/categories/${category.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ archived: !category.archived }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not update category.');
        const message = category.archived
          ? `${category.name} was restored.`
          : `${category.name} was archived.`;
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
              setEditing(null);
              setShowForm((open) => !open);
              setError('');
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
          <form
            key={editing?.id ?? 'new-category'}
            className="finance-form category-form"
            onSubmit={saveCategory}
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
              <span>Icon</span>
              <select name="icon" defaultValue={editing?.icon ?? 'dots'}>
                {categoryIcons.map((icon) => (
                  <option value={icon} key={icon}>
                    {icon.charAt(0).toUpperCase() + icon.slice(1).replace('-', ' ')}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Color</span>
              <select name="color" defaultValue={editing?.color ?? 'green'}>
                {categoryColors.map((color) => (
                  <option value={color} key={color}>
                    {color.charAt(0).toUpperCase() + color.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-actions">
              <span>Built-in categories can be renamed or archived.</span>
              <button className="primary-button" type="submit">
                {editing ? 'Save changes' : 'Create category'}{' '}
                <DashboardIcon name="arrow-up" size={15} />
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="category-overview">
        <div className="section-title-row">
          <div>
            <h2>
              All categories <span className="count-pill">{activeCategories.length}</span>
            </h2>
            <p>Keep income and spending easy to understand.</p>
          </div>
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
        </div>
        {isLoading ? (
          <div className="empty-state panel">
            <span className="loading-orbit" />
            <strong>Loading your categories</strong>
            <p>Getting your finance workspace ready...</p>
          </div>
        ) : categories.length === 0 ? (
          <div className="empty-state panel">
            <span className="empty-icon">
              <DashboardIcon name="receipt" size={22} />
            </span>
            <strong>No categories yet</strong>
            <p>Create a category when you&apos;re ready to organize your finances.</p>
          </div>
        ) : (
          <div className="category-groups">
            <CategoryGroup
              title="Income"
              description="Money coming in"
              type="income"
              categories={incomeCategories}
              canManage={canManage}
              onEdit={startEdit}
              onArchive={(category) => setPendingAction({ kind: 'archive', category })}
            />
            <CategoryGroup
              title="Expenses"
              description="Money going out"
              type="expense"
              categories={expenseCategories}
              canManage={canManage}
              onEdit={startEdit}
              onArchive={(category) => setPendingAction({ kind: 'archive', category })}
            />
          </div>
        )}
      </section>

      <ConfirmDialog
        open={pendingAction !== null}
        title={
          pendingAction?.kind === 'edit'
            ? 'Save category changes?'
            : pendingAction?.category.archived
              ? 'Restore category?'
              : 'Archive category?'
        }
        description={
          pendingAction?.kind === 'edit'
            ? `Update "${pendingAction.category.name}" across your workspace?`
            : pendingAction?.category.archived
              ? `Restore "${pendingAction.category.name}" so it can be selected in new transactions again?`
              : `Archive "${pendingAction?.category.name}"? Past transactions stay untouched.`
        }
        confirmLabel={
          pendingAction?.kind === 'edit'
            ? 'Save changes'
            : pendingAction?.category.archived
              ? 'Restore category'
              : 'Archive category'
        }
        tone={pendingAction?.kind === 'edit' ? 'primary' : 'warning'}
        busy={isSubmitting}
        onConfirm={() => void executePendingAction()}
        onCancel={() => setPendingAction(null)}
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
  onEdit,
  onArchive,
}: {
  title: string;
  description: string;
  type: CategoryType;
  categories: CategoryRecord[];
  canManage: boolean;
  onEdit: (category: CategoryRecord) => void;
  onArchive: (category: CategoryRecord) => void;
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
            </span>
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
                onClick={() => onArchive(category)}
              >
                <DashboardIcon name={category.archived ? 'check' : 'more'} size={16} />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function CategoryIcon({ name }: { name: string }) {
  const allowed = categoryIcons.includes(name) ? name : 'dots';
  if (
    allowed === 'home' ||
    allowed === 'basket' ||
    allowed === 'coffee' ||
    allowed === 'car' ||
    allowed === 'bolt' ||
    allowed === 'heart' ||
    allowed === 'shield' ||
    allowed === 'bag' ||
    allowed === 'repeat' ||
    allowed === 'receipt' ||
    allowed === 'briefcase' ||
    allowed === 'chart' ||
    allowed === 'sparkle' ||
    allowed === 'plus' ||
    allowed === 'dots'
  ) {
    return <DashboardIcon name={allowed} size={17} />;
  }
  return <DashboardIcon name="dots" size={17} />;
}
