'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from './confirm-dialog';
import { DashboardIcon } from './dashboard-icon';

const DRAFT_PREFIX = 'fintrack:draft:';

export function readFormDraft<T>(formKey: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${DRAFT_PREFIX}${formKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export function writeFormDraft<T>(formKey: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${DRAFT_PREFIX}${formKey}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function clearFormDraft(formKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${DRAFT_PREFIX}${formKey}`);
  } catch {
    // Ignore storage errors.
  }
}

export function hasStoredFormDraft(formKey: string): boolean {
  return readFormDraft<Record<string, unknown>>(formKey) !== null;
}

type SerializedFormValues = Record<string, string | boolean>;

function serializeForm(form: HTMLFormElement): {
  values: SerializedFormValues;
  hasContent: boolean;
} {
  const values: SerializedFormValues = {};
  let hasContent = false;
  const elements = Array.from(form.elements);
  for (const el of elements) {
    if (!(
      el instanceof HTMLInputElement ||
      el instanceof HTMLSelectElement ||
      el instanceof HTMLTextAreaElement
    )) {
      continue;
    }
    if (!el.name || el.disabled) continue;
    if (
      el instanceof HTMLInputElement &&
      (el.type === 'file' || el.type === 'submit' || el.type === 'button')
    ) {
      continue;
    }
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      values[el.name] = el.checked;
      if (el.checked !== el.defaultChecked) hasContent = true;
    } else if (el instanceof HTMLInputElement && el.type === 'radio') {
      if (el.checked) {
        values[el.name] = el.value;
        if (!el.defaultChecked) hasContent = true;
      }
    } else {
      values[el.name] = el.value;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        if (el.type !== 'hidden' && el.value.trim() && el.value !== el.defaultValue) {
          hasContent = true;
        }
      } else if (el instanceof HTMLSelectElement) {
        const defaultOpt = Array.from(el.options).find((o) => o.defaultSelected);
        if (defaultOpt && el.value !== defaultOpt.value) {
          hasContent = true;
        }
      }
    }
  }
  return { values, hasContent };
}

function applySerializedForm(form: HTMLFormElement, values: SerializedFormValues): boolean {
  let restoredAny = false;
  const elements = Array.from(form.elements);
  for (const el of elements) {
    if (!(
      el instanceof HTMLInputElement ||
      el instanceof HTMLSelectElement ||
      el instanceof HTMLTextAreaElement
    )) {
      continue;
    }
    if (!el.name || !(el.name in values)) continue;
    const stored = values[el.name];
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      if (typeof stored === 'boolean') {
        el.checked = stored;
        restoredAny = true;
      }
    } else if (el instanceof HTMLInputElement && el.type === 'radio') {
      if (typeof stored === 'string' && el.value === stored) {
        el.checked = true;
        restoredAny = true;
      }
    } else if (typeof stored === 'string' && el.type !== 'file') {
      el.value = stored;
      if (stored.trim()) restoredAny = true;
    }
  }
  return restoredAny;
}

export function useUncontrolledFormDraft(formKey: string, isOpen: boolean, enabled = true) {
  const formElRef = useRef<HTMLFormElement | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [hasDraft, setHasDraft] = useState(() => (enabled ? hasStoredFormDraft(formKey) : false));
  const [draftRestored, setDraftRestored] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pendingCloseRef = useRef<(() => void) | null>(null);

  const attachForm = useCallback((node: HTMLFormElement | null) => {
    formElRef.current = node;
  }, []);

  useEffect(() => {
    if (!isOpen || !enabled) return;
    const saved = readFormDraft<SerializedFormValues>(formKey);
    const form = formElRef.current;
    if (saved && form) {
      const restored = applySerializedForm(form, saved);
      if (restored) {
        setIsDirty(true);
        setHasDraft(true);
        setDraftRestored(true);
        return;
      }
    }
    setIsDirty(false);
    setDraftRestored(false);
    setHasDraft(hasStoredFormDraft(formKey));
  }, [formKey, isOpen, enabled]);

  const handleFormChange = useCallback(() => {
    const form = formElRef.current;
    if (!form) return;
    const { values, hasContent } = serializeForm(form);
    setIsDirty(hasContent);
    if (!enabled) return;
    if (hasContent) {
      writeFormDraft(formKey, values);
      setHasDraft(true);
    } else {
      clearFormDraft(formKey);
      setHasDraft(false);
      setDraftRestored(false);
    }
  }, [enabled, formKey]);

  const clearDraft = useCallback(
    (resetDom = true) => {
      if (resetDom) {
        formElRef.current?.reset();
      }
      if (enabled) {
        clearFormDraft(formKey);
      }
      setIsDirty(false);
      setHasDraft(false);
      setDraftRestored(false);
    },
    [enabled, formKey],
  );

  const requestClose = useCallback(
    (onClose: () => void) => {
      if (isDirty) {
        pendingCloseRef.current = onClose;
        setConfirmOpen(true);
      } else {
        onClose();
      }
    },
    [isDirty],
  );

  const confirmDiscard = useCallback(() => {
    clearDraft(true);
    setConfirmOpen(false);
    const cb = pendingCloseRef.current;
    pendingCloseRef.current = null;
    cb?.();
  }, [clearDraft]);

  const cancelDiscard = useCallback(() => {
    setConfirmOpen(false);
    pendingCloseRef.current = null;
  }, []);

  return {
    attachForm,
    isDirty,
    hasDraft,
    draftRestored,
    confirmOpen,
    handleFormChange,
    clearDraft,
    requestClose,
    confirmDiscard,
    cancelDiscard,
  };
}

export function FormDraftBanner({
  visible,
  restored,
  onClear,
}: {
  visible: boolean;
  restored?: boolean;
  onClear: () => void;
}) {
  if (!visible) return null;
  return (
    <div className="form-draft-banner" role="status">
      <span className="form-draft-banner-text">
        <DashboardIcon name="file" size={14} />
        <span>
          {restored
            ? 'Saved draft restored. Clear it if you want to start fresh.'
            : 'Draft auto-saved locally (1 draft per form).'}
        </span>
      </span>
      <button type="button" className="form-draft-clear-btn" onClick={onClear}>
        Clear draft
      </button>
    </div>
  );
}

export function FormDiscardDialog({
  open,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title="Discard unsaved changes?"
      description="You have filled-in details in this form. Discard them and clear the saved draft, or keep editing?"
      confirmLabel="Discard & close"
      cancelLabel="Keep editing"
      tone="danger"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
