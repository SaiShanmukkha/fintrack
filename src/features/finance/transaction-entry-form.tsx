'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { DashboardIcon } from '@/components/dashboard-icon';
import { DateTimePicker } from '@/components/date-time-picker';
import {
  clearFormDraft,
  FormDiscardDialog,
  FormDraftBanner,
  readFormDraft,
  writeFormDraft,
} from '@/components/form-draft-guard';
import { AutosuggestInput } from '@/components/autosuggest-input';
import { MarkdownNotesEditor } from '@/components/markdown-notes-editor';
import { useToast } from '@/components/toast-provider';
import { formatMoney } from '@/lib/format-money';
import {
  paymentMethodLabels,
  paymentMethods,
  transactionFlags,
  type AccountRecord,
  type CategoryRecord,
  type IncomeDeductionInput,
  type IncomeDeductionKind,
  type IncomeDeductionPayer,
  type ManualTransactionType,
  type PaycheckTemplateRecord,
  type PaymentMethod,
  type SuggestionsPayload,
  type TransactionFlag,
  type TransactionRecord,
  type TransactionSplitInput,
} from './types';

const flagLabels: Record<TransactionFlag, string> = {
  flagged: 'Flagged',
  'needs-review': 'Needs review',
  reconciled: 'Cleared',
  'tax-deductible': 'Tax deductible',
  reimbursable: 'Reimbursable',
  disputed: 'Disputed',
};

const emptySuggestions: SuggestionsPayload = {
  institutions: [],
  merchants: [],
  deductions: [],
  descriptions: [],
  tags: [],
};

type DeductionDraft = IncomeDeductionInput & { id: string };
type SplitDraft = TransactionSplitInput & { id: string };

type StoredTransactionDraft = {
  type?: ManualTransactionType;
  amountInput?: string;
  descriptionInput?: string;
  merchantName?: string;
  notes?: string;
  flagInput?: TransactionFlag | '';
  paymentMethodInput?: PaymentMethod | '';
  tagsInput?: string;
  grossAmount?: string;
  transactionDate?: string;
  transactionTime?: string;
};

function localDateString(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function localTimeString(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function moneyInputValue(minorUnits: number, currency: string): string {
  const fractionDigits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  return (minorUnits / 10 ** fractionDigits).toFixed(fractionDigits);
}

export type TransactionEntryFormProps = {
  accounts?: AccountRecord[];
  categories?: CategoryRecord[];
  suggestions?: SuggestionsPayload;
  paycheckTemplates?: PaycheckTemplateRecord[];
  receiptStorageConfigured?: boolean;
  defaultAccountId?: string;
  defaultDate?: string;
  refundTarget?: TransactionRecord | null;
  draftKey?: string;
  isModal?: boolean;
  onSaved: (message: string) => void | Promise<void>;
  onCancel: () => void;
  onTemplatesChange?: (templates: PaycheckTemplateRecord[]) => void;
};

export function TransactionEntryForm({
  accounts: providedAccounts,
  categories: providedCategories,
  suggestions: providedSuggestions,
  paycheckTemplates: providedTemplates,
  receiptStorageConfigured: providedReceiptStorage,
  defaultAccountId = '',
  defaultDate,
  refundTarget = null,
  draftKey = 'transaction',
  isModal = false,
  onSaved,
  onCancel,
  onTemplatesChange,
}: TransactionEntryFormProps) {
  const toast = useToast();
  const isRefunding = refundTarget !== null;

  const [fetchedAccounts, setFetchedAccounts] = useState<AccountRecord[]>([]);
  const [fetchedCategories, setFetchedCategories] = useState<CategoryRecord[]>([]);
  const [fetchedSuggestions, setFetchedSuggestions] =
    useState<SuggestionsPayload>(emptySuggestions);
  const [fetchedTemplates, setFetchedTemplates] = useState<PaycheckTemplateRecord[]>([]);
  const [fetchedReceiptStorage, setFetchedReceiptStorage] = useState(false);
  const [isFetchingOptions, setIsFetchingOptions] = useState(
    !(providedAccounts && providedCategories),
  );
  const isLoadingOptions = !(providedAccounts && providedCategories) && isFetchingOptions;

  const accounts = providedAccounts ?? fetchedAccounts;
  const categories = providedCategories ?? fetchedCategories;
  const suggestions = providedSuggestions ?? fetchedSuggestions;
  const paycheckTemplates = providedTemplates ?? fetchedTemplates;
  const receiptStorageConfigured = providedReceiptStorage ?? fetchedReceiptStorage;

  const activeAccounts = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);

  const initialDraft = useMemo(
    () => (isRefunding ? null : readFormDraft<StoredTransactionDraft>(draftKey)),
    [draftKey, isRefunding],
  );

  const [type, setType] = useState<ManualTransactionType>(() =>
    isRefunding ? 'expense' : (initialDraft?.type ?? 'expense'),
  );
  const [sourceAccountId, setSourceAccountId] = useState(() => defaultAccountId);
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [merchantName, setMerchantName] = useState(() =>
    isRefunding ? '' : (initialDraft?.merchantName ?? ''),
  );
  const [refundMode, setRefundMode] = useState<'existing' | 'new-gift-card'>('existing');
  const [cardPaymentMode, setCardPaymentMode] = useState<'account' | 'cash'>('account');
  const [giftCardName, setGiftCardName] = useState(() =>
    refundTarget?.merchantName ? `${refundTarget.merchantName} Gift Card` : '',
  );
  const [giftCardInstitution, setGiftCardInstitution] = useState(
    () => refundTarget?.merchantName ?? '',
  );
  const [showIncomeBreakdown, setShowIncomeBreakdown] = useState(false);
  const [grossAmount, setGrossAmount] = useState(() =>
    isRefunding ? '' : (initialDraft?.grossAmount ?? ''),
  );
  const [deductionDrafts, setDeductionDrafts] = useState<DeductionDraft[]>([]);
  const [amountInput, setAmountInput] = useState(() =>
    refundTarget
      ? moneyInputValue(
          refundTarget.amountMinorUnits - refundTarget.refundedMinorUnits,
          refundTarget.currency,
        )
      : (initialDraft?.amountInput ?? ''),
  );
  const [descriptionInput, setDescriptionInput] = useState(() =>
    refundTarget ? `Refund: ${refundTarget.description}` : (initialDraft?.descriptionInput ?? ''),
  );
  const [showSplitMode, setShowSplitMode] = useState(false);
  const [splitDrafts, setSplitDrafts] = useState<SplitDraft[]>([]);
  const [transactionDate, setTransactionDate] = useState(
    () =>
      (isRefunding ? undefined : initialDraft?.transactionDate) ||
      defaultDate ||
      localDateString(new Date()),
  );
  const [transactionTime, setTransactionTime] = useState(
    () => (isRefunding ? undefined : initialDraft?.transactionTime) || localTimeString(new Date()),
  );
  const [notes, setNotes] = useState(() => (isRefunding ? '' : (initialDraft?.notes ?? '')));
  const [flagInput, setFlagInput] = useState<TransactionFlag | ''>(() =>
    isRefunding ? '' : (initialDraft?.flagInput ?? ''),
  );
  const [paymentMethodInput, setPaymentMethodInput] = useState<PaymentMethod | ''>(() =>
    isRefunding ? '' : (initialDraft?.paymentMethodInput ?? ''),
  );
  const [tagsInput, setTagsInput] = useState(() =>
    isRefunding ? '' : (initialDraft?.tagsInput ?? ''),
  );
  const [pendingReceipts, setPendingReceipts] = useState<File[]>([]);
  const [draftRestored, setDraftRestored] = useState(() => Boolean(initialDraft));
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const idempotencyKey = useRef<string | null>(null);

  useEffect(() => {
    if (providedAccounts && providedCategories) {
      return;
    }
    let cancelled = false;
    async function loadOptions() {
      try {
        const [accRes, catRes, sugRes, tplRes, txRes] = await Promise.all([
          fetch('/api/accounts', { cache: 'no-store' }),
          fetch('/api/categories', { cache: 'no-store' }),
          fetch('/api/suggestions', { cache: 'no-store' }),
          fetch('/api/paycheck-templates', { cache: 'no-store' }),
          fetch('/api/transactions?page=1', { cache: 'no-store' }),
        ]);
        const [accBody, catBody, sugBody, tplBody, txBody] = await Promise.all([
          accRes.json(),
          catRes.json(),
          sugRes.ok ? sugRes.json() : Promise.resolve(emptySuggestions),
          tplRes.ok ? tplRes.json() : Promise.resolve({ templates: [] }),
          txRes.ok ? txRes.json() : Promise.resolve({ receiptStorageConfigured: false }),
        ]);
        if (cancelled) return;
        if (!accRes.ok) throw new Error(accBody.error ?? 'Could not load accounts.');
        if (!catRes.ok) throw new Error(catBody.error ?? 'Could not load categories.');
        setFetchedAccounts(accBody.accounts as AccountRecord[]);
        setFetchedCategories(catBody.categories as CategoryRecord[]);
        setFetchedSuggestions(sugBody as SuggestionsPayload);
        setFetchedTemplates((tplBody.templates ?? []) as PaycheckTemplateRecord[]);
        setFetchedReceiptStorage(Boolean(txBody.receiptStorageConfigured));
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load form options.');
        }
      } finally {
        if (!cancelled) setIsFetchingOptions(false);
      }
    }
    void loadOptions();
    return () => {
      cancelled = true;
    };
  }, [providedAccounts, providedCategories]);

  const visibleCategories = useMemo(
    () => categories.filter((category) => !category.archived && category.type === type),
    [categories, type],
  );

  const effectiveSourceAccountId = useMemo(() => {
    if (sourceAccountId && activeAccounts.some((a) => a.id === sourceAccountId)) {
      return sourceAccountId;
    }
    if (isRefunding && refundTarget) {
      return (
        activeAccounts.find(
          (a) => a.id === refundTarget.accountId && a.currency === refundTarget.currency,
        )?.id ??
        activeAccounts.find((a) => a.currency === refundTarget.currency)?.id ??
        ''
      );
    }
    return (
      (defaultAccountId && activeAccounts.find((a) => a.id === defaultAccountId)?.id) ||
      activeAccounts[0]?.id ||
      ''
    );
  }, [activeAccounts, defaultAccountId, isRefunding, refundTarget, sourceAccountId]);

  const effectiveDestinationAccountId = useMemo(() => {
    if (destinationAccountId) return destinationAccountId;
    const defaultCard = activeAccounts.find(
      (a) => a.id === defaultAccountId && a.type === 'credit-card',
    );
    return defaultCard?.id ?? '';
  }, [activeAccounts, defaultAccountId, destinationAccountId]);

  const effectiveCategoryId = useMemo(() => {
    if (visibleCategories.some((c) => c.id === categoryId)) return categoryId;
    return visibleCategories[0]?.id ?? '';
  }, [categoryId, visibleCategories]);

  const sourceAccount = activeAccounts.find((account) => account.id === effectiveSourceAccountId);
  const destinationAccounts = activeAccounts.filter(
    (account) =>
      account.id !== effectiveSourceAccountId && account.currency === sourceAccount?.currency,
  );
  const creditCardAccounts = activeAccounts.filter((account) => account.type === 'credit-card');
  const selectedCreditCard = creditCardAccounts.find(
    (account) => account.id === effectiveDestinationAccountId,
  );
  const cardPaymentSourceAccounts = activeAccounts.filter(
    (account) =>
      account.id !== effectiveDestinationAccountId &&
      account.type !== 'credit-card' &&
      (!selectedCreditCard || account.currency === selectedCreditCard.currency),
  );

  const isFormDirty = Boolean(
    amountInput.trim() ||
    descriptionInput.trim() ||
    merchantName.trim() ||
    notes.trim() ||
    flagInput ||
    paymentMethodInput ||
    tagsInput.trim() ||
    grossAmount.trim() ||
    pendingReceipts.length > 0,
  );

  useEffect(() => {
    if (isRefunding) return;
    if (isFormDirty) {
      writeFormDraft<StoredTransactionDraft>(draftKey, {
        type,
        amountInput,
        descriptionInput,
        merchantName,
        notes,
        flagInput,
        paymentMethodInput,
        tagsInput,
        grossAmount,
        transactionDate,
        transactionTime,
      });
    }
  }, [
    draftKey,
    isRefunding,
    isFormDirty,
    type,
    amountInput,
    descriptionInput,
    merchantName,
    notes,
    flagInput,
    paymentMethodInput,
    tagsInput,
    grossAmount,
    transactionDate,
    transactionTime,
  ]);

  const resetDraft = useCallback(() => {
    clearFormDraft(draftKey);
    setDraftRestored(false);
    idempotencyKey.current = null;
    setAmountInput('');
    setDescriptionInput('');
    setMerchantName('');
    setNotes('');
    setFlagInput('');
    setPaymentMethodInput('');
    setTagsInput('');
    setGrossAmount('');
    setDeductionDrafts([]);
    setShowIncomeBreakdown(false);
    setShowSplitMode(false);
    setSplitDrafts([]);
    setPendingReceipts([]);
    setTransactionDate(defaultDate || localDateString(new Date()));
    setTransactionTime(localTimeString(new Date()));
    setError('');
  }, [defaultDate, draftKey]);

  const requestClose = useCallback(() => {
    if (isFormDirty) {
      setConfirmDiscardOpen(true);
    } else {
      clearFormDraft(draftKey);
      onCancel();
    }
  }, [draftKey, isFormDirty, onCancel]);

  function changeType(nextType: ManualTransactionType) {
    setType(nextType);
    if (nextType === 'card-payment') {
      const targetCard =
        selectedCreditCard ??
        (sourceAccount?.type === 'credit-card' ? sourceAccount : undefined) ??
        creditCardAccounts[0];
      if (targetCard) {
        setDestinationAccountId(targetCard.id);
        const matchingSource = activeAccounts.find(
          (acc) => acc.type !== 'credit-card' && acc.currency === targetCard.currency,
        );
        if (matchingSource) {
          setSourceAccountId(matchingSource.id);
          setCardPaymentMode('account');
        } else {
          setCardPaymentMode('cash');
        }
        if (!descriptionInput.trim()) {
          setDescriptionInput(`${targetCard.name} statement payment`);
        }
      }
      return;
    }
    setCategoryId(
      categories.find((category) => !category.archived && category.type === nextType)?.id ?? '',
    );
  }

  function addDeductionRow() {
    setDeductionDrafts((current) => [
      ...current,
      { id: crypto.randomUUID(), label: '', kind: 'tax', payer: 'employee', amount: '' },
    ]);
  }

  function updateDeductionRow(id: string, patch: Partial<IncomeDeductionInput>) {
    setDeductionDrafts((current) =>
      current.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch };
        if (patch.label !== undefined) {
          const match = suggestions.deductions.find(
            (s) => s.label.toLowerCase() === patch.label?.trim().toLowerCase(),
          );
          if (match) {
            next.kind = match.kind;
            next.payer = match.payer;
          }
        }
        return next;
      }),
    );
  }

  function removeDeductionRow(id: string) {
    setDeductionDrafts((current) => current.filter((row) => row.id !== id));
  }

  function addSplitRow() {
    const defaultExpenseCat =
      categories.find((c) => !c.archived && c.type === 'expense')?.id ?? categoryId;
    setSplitDrafts((current) => [
      ...current,
      { id: crypto.randomUUID(), categoryId: defaultExpenseCat, amount: '', note: '' },
    ]);
  }

  function applyPaycheckTemplate(templateId: string) {
    const tpl = paycheckTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    setType('income');
    setSourceAccountId(tpl.accountId);
    setCategoryId(tpl.categoryId);
    setAmountInput(moneyInputValue(tpl.netAmountMinorUnits, tpl.currency));
    setDescriptionInput(tpl.description);
    if (tpl.grossAmountMinorUnits !== null) {
      setGrossAmount(moneyInputValue(tpl.grossAmountMinorUnits, tpl.currency));
    } else {
      setGrossAmount('');
    }
    if (tpl.incomeDeductions.length > 0) {
      setShowIncomeBreakdown(true);
      setDeductionDrafts(
        tpl.incomeDeductions.map((d) => ({
          id: crypto.randomUUID(),
          label: d.label,
          kind: d.kind,
          payer: d.payer,
          amount: moneyInputValue(d.amountMinorUnits, tpl.currency),
        })),
      );
    }
    toast.success(`Applied paycheck template "${tpl.name}".`);
  }

  async function saveCurrentAsPaycheckTemplate() {
    const name = window.prompt('Name this paycheck template (e.g. "Biweekly Salary"):')?.trim();
    if (!name) return;
    if (!effectiveSourceAccountId || !effectiveCategoryId || !amountInput.trim()) {
      toast.error('Fill in account, category, and net amount before saving a template.');
      return;
    }
    const validDeductions = deductionDrafts
      .filter((row) => row.label.trim() && row.amount.trim())
      .map(({ label, kind, payer, amount }) => ({
        label: label.trim(),
        kind,
        payer,
        amount: amount.trim(),
      }));
    try {
      const response = await fetch('/api/paycheck-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          accountId: effectiveSourceAccountId,
          categoryId: effectiveCategoryId,
          amount: amountInput.trim(),
          ...(grossAmount.trim() ? { grossAmount: grossAmount.trim() } : {}),
          ...(validDeductions.length > 0 ? { incomeDeductions: validDeductions } : {}),
          description: descriptionInput.trim() || name,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save paycheck template.');
      const nextList = [...paycheckTemplates, body.template as PaycheckTemplateRecord];
      setFetchedTemplates(nextList);
      onTemplatesChange?.(nextList);
      toast.success(`Saved paycheck template "${name}".`);
    } catch (tplError) {
      const message =
        tplError instanceof Error ? tplError.message : 'Could not save paycheck template.';
      setError(message);
      toast.error(message);
    }
  }

  async function saveTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const formElement = event.currentTarget;
    const raw = Object.fromEntries(new FormData(formElement).entries());
    const payload: Record<string, unknown> = { ...raw };
    payload.transactionDate = transactionDate;
    if (transactionTime.trim()) payload.transactionTime = transactionTime.trim();
    payload.notes = notes;
    if (flagInput) payload.flag = flagInput;
    if (paymentMethodInput) payload.paymentMethod = paymentMethodInput;
    if (tagsInput.trim()) payload.tags = tagsInput.trim();

    if (refundTarget) {
      if (refundMode === 'new-gift-card') {
        delete payload.accountId;
        payload.newGiftCard = {
          name: giftCardName.trim(),
          institution: giftCardInstitution.trim(),
        };
      }
      delete payload.giftCardName;
      delete payload.giftCardInstitution;
    } else {
      if (type === 'card-payment') {
        delete payload.categoryId;
        if (cardPaymentMode === 'account') {
          if (!effectiveSourceAccountId || !effectiveDestinationAccountId) {
            setError('Choose both the paying account and the credit card.');
            return;
          }
          payload.type = 'transfer';
          payload.accountId = effectiveSourceAccountId;
          payload.destinationAccountId = effectiveDestinationAccountId;
        } else {
          if (!effectiveDestinationAccountId) {
            setError('Choose the credit card to apply the cash payment to.');
            return;
          }
          payload.type = 'card-payment';
          payload.accountId = effectiveDestinationAccountId;
          delete payload.destinationAccountId;
        }
      } else if (type === 'transfer') {
        delete payload.categoryId;
      } else {
        delete payload.destinationAccountId;
      }
      if (type === 'expense') {
        if (merchantName.trim()) {
          const matchedMerchant = suggestions.merchants.find(
            (m) => m.name.toLowerCase() === merchantName.trim().toLowerCase(),
          );
          if (matchedMerchant) {
            payload.merchantId = matchedMerchant.id;
          } else {
            payload.merchantName = merchantName.trim();
          }
        }
        if (showSplitMode) {
          const validSplits = splitDrafts
            .filter((row) => row.categoryId && row.amount.trim())
            .map(({ categoryId: catId, amount, note }) => ({
              categoryId: catId,
              amount: amount.trim(),
              ...(note?.trim() ? { note: note.trim() } : {}),
            }));
          if (validSplits.length > 0) {
            payload.splits = validSplits;
          }
        }
      }
      if (type === 'income' && showIncomeBreakdown) {
        if (grossAmount.trim()) payload.grossAmount = grossAmount.trim();
        const validDeductions = deductionDrafts
          .filter((row) => row.label.trim() && row.amount.trim())
          .map(({ label, kind, payer, amount }) => ({
            label: label.trim(),
            kind,
            payer,
            amount: amount.trim(),
          }));
        if (validDeductions.length > 0) {
          payload.incomeDeductions = validDeductions;
        }
      }
    }

    const requestKey = idempotencyKey.current ?? crypto.randomUUID();
    idempotencyKey.current = requestKey;
    setIsSaving(true);
    try {
      const response = await fetch(
        refundTarget ? `/api/transactions/${refundTarget.id}/refunds` : '/api/transactions',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': requestKey },
          body: JSON.stringify(payload),
        },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save transaction.');
      idempotencyKey.current = null;
      const createdId = (body.transaction as TransactionRecord | undefined)?.id;
      let uploadedReceipts = 0;
      if (createdId && pendingReceipts.length > 0 && receiptStorageConfigured) {
        for (const file of pendingReceipts) {
          const formData = new FormData();
          formData.append('file', file);
          const uploadRes = await fetch(`/api/transactions/${createdId}/receipts`, {
            method: 'POST',
            body: formData,
          });
          if (uploadRes.ok) {
            uploadedReceipts += 1;
          } else {
            const uploadBody = await uploadRes.json().catch(() => ({}));
            toast.error(uploadBody.error ?? `Could not upload receipt ${file.name}.`);
          }
        }
      }
      const message = refundTarget
        ? `Refund recorded for ${refundTarget.description}.`
        : uploadedReceipts > 0
          ? `Transaction added with ${uploadedReceipts} ${uploadedReceipts === 1 ? 'receipt' : 'receipts'}.`
          : 'Transaction added to your ledger.';
      toast.success(message);
      clearFormDraft(draftKey);
      setDraftRestored(false);
      await onSaved(message);
    } catch (saveError) {
      const message =
        saveError instanceof Error ? saveError.message : 'Could not save transaction.';
      setError(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <div className="panel-heading">
        <div>
          <h2 id="transaction-entry-title">
            {isRefunding ? `Refund ${refundTarget.description}` : 'Record a transaction'}
          </h2>
          <p>
            {isRefunding
              ? `Up to ${formatMoney(refundTarget.amountMinorUnits - refundTarget.refundedMinorUnits, refundTarget.currency)} remains refundable. This refund will stay linked to its original expense.`
              : 'Balances update from each entry. Transfers move money without counting as income or spending.'}
          </p>
        </div>
        {isModal && (
          <button
            type="button"
            className="filter-button tx-modal-close"
            aria-label="Close transaction form"
            onClick={requestClose}
          >
            <DashboardIcon name="close" size={16} />
          </button>
        )}
      </div>

      {error && (
        <p className="form-alert error-alert" role="alert">
          {error}
        </p>
      )}

      {isLoadingOptions ? (
        <div className="empty-state">
          <span className="loading-orbit" />
          <strong>Loading form options</strong>
        </div>
      ) : activeAccounts.length === 0 ? (
        <div className="transaction-no-accounts">
          <p>Add an account before recording activity.</p>
          <Link className="text-link" href="/accounts">
            Set up an account <span aria-hidden="true">&gt;</span>
          </Link>
        </div>
      ) : (
        <>
          {!isRefunding && (
            <FormDraftBanner
              visible={isFormDirty || draftRestored}
              restored={draftRestored}
              onClear={resetDraft}
            />
          )}
          <form
            key={refundTarget?.id ?? 'new-transaction'}
            className="finance-form transaction-form"
            onSubmit={saveTransaction}
          >
            {!isRefunding && (
              <label className="form-field">
                <span>
                  Entry type <b>*</b>
                </span>
                <select
                  name="type"
                  value={type}
                  onChange={(event) => changeType(event.target.value as ManualTransactionType)}
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                  <option value="transfer">Transfer between accounts</option>
                  <option value="card-payment">Credit card statement payment</option>
                </select>
              </label>
            )}
            {!isRefunding && type === 'card-payment' && (
              <div className="form-field form-field-full">
                <span>Payment source</span>
                <div className="segmented-tabs" role="tablist" aria-label="Card payment source">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={cardPaymentMode === 'account'}
                    className={`segmented-tab ${cardPaymentMode === 'account' ? 'is-active' : ''}`}
                    onClick={() => setCardPaymentMode('account')}
                  >
                    From existing account (linked in both)
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={cardPaymentMode === 'cash'}
                    className={`segmented-tab ${cardPaymentMode === 'cash' ? 'is-active' : ''}`}
                    onClick={() => setCardPaymentMode('cash')}
                  >
                    Cash payment (card only)
                  </button>
                </div>
                <small className="field-hint">
                  {cardPaymentMode === 'account'
                    ? 'Records a linked transfer that deducts from your bank account and reduces your credit card balance in both timelines.'
                    : 'Credits only the credit card account without deducting from any tracked bank account.'}
                </small>
              </div>
            )}
            {isRefunding && (
              <div className="form-field form-field-full">
                <span>Refund destination</span>
                <div className="segmented-tabs" role="tablist" aria-label="Refund destination">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={refundMode === 'existing'}
                    className={`segmented-tab ${refundMode === 'existing' ? 'is-active' : ''}`}
                    onClick={() => setRefundMode('existing')}
                  >
                    Existing account / card
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={refundMode === 'new-gift-card'}
                    className={`segmented-tab ${refundMode === 'new-gift-card' ? 'is-active' : ''}`}
                    onClick={() => setRefundMode('new-gift-card')}
                  >
                    New gift card
                  </button>
                </div>
              </div>
            )}
            {!isRefunding && type === 'card-payment' ? (
              <>
                <label className="form-field">
                  <span>
                    Credit card to pay <b>*</b>
                  </span>
                  <select
                    name="destinationAccountId"
                    required
                    value={effectiveDestinationAccountId}
                    onChange={(event) => {
                      const nextCardId = event.target.value;
                      setDestinationAccountId(nextCardId);
                      const card = creditCardAccounts.find((c) => c.id === nextCardId);
                      if (card) {
                        const currentSourceValid = activeAccounts.some(
                          (a) =>
                            a.id === sourceAccountId &&
                            a.type !== 'credit-card' &&
                            a.currency === card.currency,
                        );
                        if (!currentSourceValid) {
                          const matching = activeAccounts.find(
                            (a) => a.type !== 'credit-card' && a.currency === card.currency,
                          );
                          if (matching) setSourceAccountId(matching.id);
                        }
                        if (
                          !descriptionInput.trim() ||
                          descriptionInput.endsWith('statement payment')
                        ) {
                          setDescriptionInput(`${card.name} statement payment`);
                        }
                      }
                    }}
                  >
                    <option value="" disabled>
                      Select a credit card
                    </option>
                    {creditCardAccounts.map((card) => (
                      <option value={card.id} key={card.id}>
                        {card.name} · {card.currency}
                        {card.currentBalanceMinorUnits < 0
                          ? ` (Owed ${formatMoney(Math.abs(card.currentBalanceMinorUnits), card.currency)})`
                          : ''}
                      </option>
                    ))}
                  </select>
                  {selectedCreditCard && selectedCreditCard.currentBalanceMinorUnits < 0 && (
                    <button
                      type="button"
                      className="text-link"
                      onClick={() =>
                        setAmountInput(
                          moneyInputValue(
                            Math.abs(selectedCreditCard.currentBalanceMinorUnits),
                            selectedCreditCard.currency,
                          ),
                        )
                      }
                    >
                      Fill full balance owed (
                      {formatMoney(
                        Math.abs(selectedCreditCard.currentBalanceMinorUnits),
                        selectedCreditCard.currency,
                      )}
                      )
                    </button>
                  )}
                  {creditCardAccounts.length === 0 && (
                    <small>Add an active credit card account first to record card payments.</small>
                  )}
                </label>
                {cardPaymentMode === 'account' && (
                  <label className="form-field">
                    <span>
                      Pay from account <b>*</b>
                    </span>
                    <select
                      name="accountId"
                      required
                      value={effectiveSourceAccountId}
                      onChange={(event) => setSourceAccountId(event.target.value)}
                    >
                      <option value="" disabled>
                        Select paying account
                      </option>
                      {cardPaymentSourceAccounts.map((account) => (
                        <option value={account.id} key={account.id}>
                          {account.name} · {account.currency}
                        </option>
                      ))}
                    </select>
                    {cardPaymentSourceAccounts.length === 0 && (
                      <small>
                        No active non-card accounts in{' '}
                        {selectedCreditCard?.currency ?? 'this currency'}. Switch to Cash payment
                        above.
                      </small>
                    )}
                  </label>
                )}
              </>
            ) : isRefunding && refundMode === 'new-gift-card' ? (
              <>
                <label className="form-field">
                  <span>
                    New gift card name <b>*</b>
                  </span>
                  <input
                    name="giftCardName"
                    required
                    maxLength={80}
                    value={giftCardName}
                    onChange={(event) => setGiftCardName(event.target.value)}
                    placeholder="e.g. Walmart Gift Card"
                    autoComplete="off"
                  />
                </label>
                <label className="form-field">
                  <span>Company / issuer</span>
                  <AutosuggestInput
                    name="giftCardInstitution"
                    maxLength={80}
                    value={giftCardInstitution}
                    onChange={(event) => setGiftCardInstitution(event.target.value)}
                    placeholder="e.g. Walmart, Target, Amazon"
                    suggestions={suggestions.institutions}
                  />
                </label>
              </>
            ) : (
              <label className="form-field">
                <span>
                  {isRefunding
                    ? 'Refund to account'
                    : type === 'transfer'
                      ? 'From account'
                      : 'Account'}{' '}
                  <b>*</b>
                </span>
                <select
                  name="accountId"
                  required
                  value={effectiveSourceAccountId}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    setSourceAccountId(nextId);
                    const account = activeAccounts.find((item) => item.id === nextId);
                    setDestinationAccountId(
                      activeAccounts.find(
                        (item) => item.id !== nextId && item.currency === account?.currency,
                      )?.id ?? '',
                    );
                  }}
                >
                  <option value="" disabled>
                    Select an account
                  </option>
                  {(isRefunding
                    ? activeAccounts.filter((a) => a.currency === refundTarget.currency)
                    : activeAccounts
                  ).map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name} · {account.currency}
                      {account.type === 'gift-card' ? ' (Gift card)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {isRefunding ? (
              <label className="form-field">
                <span>Original expense category</span>
                <input readOnly value={refundTarget.categoryName ?? 'Expense'} />
                <small>Refunds reduce spending in the original category.</small>
              </label>
            ) : type === 'transfer' ? (
              <label className="form-field">
                <span>
                  To account <b>*</b>
                </span>
                <select
                  name="destinationAccountId"
                  required
                  value={effectiveDestinationAccountId}
                  onChange={(event) => setDestinationAccountId(event.target.value)}
                >
                  <option value="" disabled>
                    Select destination
                  </option>
                  {destinationAccounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name} · {account.currency}
                    </option>
                  ))}
                </select>
                {destinationAccounts.length === 0 && (
                  <small>
                    Add another active account in {sourceAccount?.currency ?? 'the same currency'}{' '}
                    to transfer money.
                  </small>
                )}
              </label>
            ) : type === 'card-payment' ? null : (
              <label className="form-field">
                <span>
                  Category <b>*</b>
                </span>
                <select
                  name="categoryId"
                  required
                  value={effectiveCategoryId}
                  onChange={(event) => setCategoryId(event.target.value)}
                >
                  <option value="" disabled>
                    Select a category
                  </option>
                  {visibleCategories.map((category) => (
                    <option value={category.id} key={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
                {visibleCategories.length === 0 && (
                  <small>
                    <Link href="/categories">Create a {type} category</Link> first.
                  </small>
                )}
              </label>
            )}
            <label className="form-field">
              <span>
                Amount <b>*</b>
              </span>
              <div className="amount-input">
                <span>{sourceAccount?.currency ?? 'USD'}</span>
                <input
                  name="amount"
                  type="text"
                  inputMode="decimal"
                  pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                  required
                  placeholder="0.00"
                  value={amountInput}
                  onChange={(event) => setAmountInput(event.target.value)}
                />
              </div>
            </label>
            <div className="form-field">
              <span>
                Date <b>*</b>
              </span>
              <DateTimePicker
                mode="date"
                name="transactionDate"
                required
                maxDate={localDateString(new Date())}
                value={transactionDate}
                onChange={setTransactionDate}
                ariaLabel="Transaction date"
              />
            </div>
            <label className="form-field">
              <span>Time (optional)</span>
              <input
                type="time"
                name="transactionTime"
                value={transactionTime}
                onChange={(event) => setTransactionTime(event.target.value)}
              />
            </label>
            {!isRefunding && type === 'expense' && (
              <label className="form-field">
                <span>Merchant / store</span>
                <AutosuggestInput
                  value={merchantName}
                  onChange={(event) => setMerchantName(event.target.value)}
                  maxLength={80}
                  placeholder="e.g. Walmart, Target, Amazon, Other"
                  suggestions={suggestions.merchants.map((m) => m.name)}
                />
                <small>
                  Pick an existing merchant or type a new one. Manage stores in{' '}
                  <Link href="/merchants">Merchants</Link>.
                </small>
              </label>
            )}
            <label className="form-field">
              <span>
                {isRefunding
                  ? 'Refund source'
                  : type === 'income'
                    ? 'From'
                    : type === 'transfer'
                      ? 'Transfer label'
                      : 'Description'}{' '}
                <b>*</b>
              </span>
              <AutosuggestInput
                name="description"
                required
                maxLength={120}
                placeholder={
                  isRefunding
                    ? `e.g. Refund from ${refundTarget.description}`
                    : type === 'income'
                      ? 'e.g. Monthly paycheck'
                      : 'e.g. Weekly groceries'
                }
                value={descriptionInput}
                onChange={(event) => setDescriptionInput(event.target.value)}
                suggestions={suggestions.descriptions}
              />
            </label>
            {!isRefunding && type === 'expense' && (
              <div className="form-field form-field-full">
                <div className="income-breakdown-header">
                  <span>Split across categories (optional)</span>
                  <button
                    type="button"
                    className="filter-button"
                    onClick={() => {
                      setShowSplitMode((open) => {
                        if (!open && splitDrafts.length < 2) {
                          const defaultCat =
                            categories.find((c) => !c.archived && c.type === 'expense')?.id ??
                            categoryId;
                          setSplitDrafts([
                            {
                              id: crypto.randomUUID(),
                              categoryId: defaultCat,
                              amount: '',
                              note: '',
                            },
                            {
                              id: crypto.randomUUID(),
                              categoryId: defaultCat,
                              amount: '',
                              note: '',
                            },
                          ]);
                        }
                        return !open;
                      });
                    }}
                  >
                    {showSplitMode ? 'Single category' : 'Split transaction'}
                  </button>
                </div>
                {showSplitMode && (
                  <div className="income-breakdown-box">
                    <div className="deduction-rows">
                      {splitDrafts.map((row) => (
                        <div className="split-row" key={row.id}>
                          <select
                            value={row.categoryId}
                            onChange={(event) =>
                              setSplitDrafts((current) =>
                                current.map((s) =>
                                  s.id === row.id ? { ...s, categoryId: event.target.value } : s,
                                ),
                              )
                            }
                            aria-label="Split category"
                          >
                            {categories
                              .filter((c) => !c.archived && c.type === 'expense')
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                          </select>
                          <input
                            type="text"
                            inputMode="decimal"
                            pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                            value={row.amount}
                            onChange={(event) =>
                              setSplitDrafts((current) =>
                                current.map((s) =>
                                  s.id === row.id ? { ...s, amount: event.target.value } : s,
                                ),
                              )
                            }
                            placeholder="0.00"
                            aria-label="Split amount"
                          />
                          <input
                            type="text"
                            maxLength={120}
                            value={row.note ?? ''}
                            onChange={(event) =>
                              setSplitDrafts((current) =>
                                current.map((s) =>
                                  s.id === row.id ? { ...s, note: event.target.value } : s,
                                ),
                              )
                            }
                            placeholder="Note (optional)"
                            aria-label="Split note"
                          />
                          <button
                            type="button"
                            className="filter-button deduction-remove-btn"
                            aria-label="Remove split"
                            onClick={() =>
                              setSplitDrafts((current) => current.filter((s) => s.id !== row.id))
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <button type="button" className="filter-button" onClick={addSplitRow}>
                      <DashboardIcon name="plus" size={14} /> Add split line
                    </button>
                  </div>
                )}
              </div>
            )}
            {!isRefunding && type === 'income' && (
              <div className="form-field form-field-full">
                <div className="template-bar">
                  <select
                    aria-label="Apply paycheck template"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        applyPaycheckTemplate(e.target.value);
                        e.target.value = '';
                      }
                    }}
                  >
                    <option value="">
                      {paycheckTemplates.length > 0
                        ? 'Apply a saved paycheck template…'
                        : 'No paycheck templates saved yet'}
                    </option>
                    {paycheckTemplates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} ({formatMoney(tpl.netAmountMinorUnits, tpl.currency)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="filter-button"
                    onClick={() => void saveCurrentAsPaycheckTemplate()}
                  >
                    Save as template
                  </button>
                </div>
              </div>
            )}
            {!isRefunding && type === 'income' && (
              <div className="form-field form-field-full">
                <div className="income-breakdown-header">
                  <span>Taxes &amp; benefit contributions (optional)</span>
                  <button
                    type="button"
                    className="filter-button"
                    onClick={() => {
                      setShowIncomeBreakdown((open) => {
                        if (!open && deductionDrafts.length === 0) {
                          addDeductionRow();
                        }
                        return !open;
                      });
                    }}
                  >
                    {showIncomeBreakdown ? 'Hide breakdown' : 'Add taxes & benefits'}
                  </button>
                </div>
                {showIncomeBreakdown && (
                  <div className="income-breakdown-box">
                    <label className="form-field">
                      <span>Gross pay (optional — auto-calculated if blank)</span>
                      <div className="amount-input">
                        <span>{sourceAccount?.currency ?? 'USD'}</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                          value={grossAmount}
                          onChange={(event) => setGrossAmount(event.target.value)}
                          placeholder="Leave blank to compute from net + your deductions"
                        />
                      </div>
                    </label>
                    <div className="deduction-rows">
                      {deductionDrafts.map((row) => (
                        <div className="deduction-row" key={row.id}>
                          <AutosuggestInput
                            value={row.label}
                            onChange={(event) =>
                              updateDeductionRow(row.id, { label: event.target.value })
                            }
                            maxLength={80}
                            placeholder="e.g. Federal income tax, 401(k), Health"
                            aria-label="Tax or benefit label"
                            suggestions={suggestions.deductions.map((d) => d.label)}
                          />
                          <select
                            value={row.kind}
                            onChange={(event) =>
                              updateDeductionRow(row.id, {
                                kind: event.target.value as IncomeDeductionKind,
                              })
                            }
                            aria-label="Deduction type"
                          >
                            <option value="tax">Tax</option>
                            <option value="benefit">Benefit</option>
                            <option value="other">Other</option>
                          </select>
                          <select
                            value={row.payer}
                            onChange={(event) =>
                              updateDeductionRow(row.id, {
                                payer: event.target.value as IncomeDeductionPayer,
                              })
                            }
                            aria-label="Paid by"
                          >
                            <option value="employee">My share</option>
                            <option value="employer">Employer</option>
                          </select>
                          <input
                            type="text"
                            inputMode="decimal"
                            pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                            value={row.amount}
                            onChange={(event) =>
                              updateDeductionRow(row.id, { amount: event.target.value })
                            }
                            placeholder="0.00"
                            aria-label="Deduction amount"
                          />
                          <button
                            type="button"
                            className="filter-button deduction-remove-btn"
                            aria-label="Remove item"
                            onClick={() => removeDeductionRow(row.id)}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <button type="button" className="filter-button" onClick={addDeductionRow}>
                      <DashboardIcon name="plus" size={14} /> Add tax or benefit line
                    </button>
                  </div>
                )}
              </div>
            )}
            {!isRefunding && (
              <label className="form-field">
                <span>Payment method (optional)</span>
                <select
                  value={paymentMethodInput}
                  onChange={(event) =>
                    setPaymentMethodInput(event.target.value as PaymentMethod | '')
                  }
                >
                  <option value="">N/A</option>
                  {paymentMethods.map((method) => (
                    <option value={method} key={method}>
                      {paymentMethodLabels[method]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="form-field">
              <span>Mark / flag (optional)</span>
              <select
                value={flagInput}
                onChange={(event) => setFlagInput(event.target.value as TransactionFlag | '')}
              >
                <option value="">None</option>
                {transactionFlags.map((flag) => (
                  <option value={flag} key={flag}>
                    {flagLabels[flag]}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Tags (comma-separated, optional)</span>
              <AutosuggestInput
                value={tagsInput}
                onChange={(event) => setTagsInput(event.target.value)}
                maxLength={160}
                placeholder="e.g. warranty, work-trip, vacation"
                suggestions={suggestions.tags}
              />
            </label>
            <div className="form-field form-field-full">
              <span>Notes (Markdown supported)</span>
              <MarkdownNotesEditor
                id={`transaction-notes-${draftKey}`}
                name="notes"
                value={notes}
                onChange={setNotes}
                rows={4}
              />
            </div>
            <div className="form-field form-field-full">
              <span>Receipts (optional)</span>
              {receiptStorageConfigured ? (
                <div className="receipt-picker">
                  <label className="filter-button receipt-picker-button">
                    <DashboardIcon name="paperclip" size={14} />
                    <span>Attach receipt files</span>
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={(event) => {
                        const files = Array.from(event.target.files ?? []);
                        if (files.length) {
                          setPendingReceipts((current) => [...current, ...files].slice(0, 10));
                        }
                        event.target.value = '';
                      }}
                    />
                  </label>
                  <small>JPEG, PNG, WebP, or PDF up to 5 MB each.</small>
                  {pendingReceipts.length > 0 && (
                    <div className="receipt-picker-chips">
                      {pendingReceipts.map((file, index) => (
                        <span className="receipt-chip" key={`${file.name}-${index}`}>
                          <DashboardIcon name="file" size={12} />
                          <span>{file.name}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${file.name}`}
                            onClick={() =>
                              setPendingReceipts((current) =>
                                current.filter((_, idx) => idx !== index),
                              )
                            }
                          >
                            <DashboardIcon name="close" size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <small>
                  Receipt uploads require S3-compatible storage (configure <code>S3_ENDPOINT</code>,{' '}
                  <code>S3_BUCKET</code>, <code>S3_ACCESS_KEY_ID</code>, and{' '}
                  <code>S3_SECRET_ACCESS_KEY</code>).
                </small>
              )}
            </div>
            <div className="form-actions">
              <span>
                {isRefunding
                  ? 'Refunds are capped at the remaining amount and credited to the selected account.'
                  : 'Amounts are stored in exact minor units. Transfers must use the same currency.'}
              </span>
              <div className="form-actions-buttons">
                <button
                  className="filter-button"
                  type="button"
                  onClick={requestClose}
                  disabled={isSaving}
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit" disabled={isSaving}>
                  {isSaving ? 'Saving...' : isRefunding ? 'Record refund' : 'Save transaction'}{' '}
                  {!isSaving && <DashboardIcon name="arrow-up" size={15} />}
                </button>
              </div>
            </div>
          </form>
        </>
      )}

      <FormDiscardDialog
        open={confirmDiscardOpen}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          clearFormDraft(draftKey);
          onCancel();
        }}
        onCancel={() => setConfirmDiscardOpen(false)}
      />
    </>
  );
}

export function TransactionEntryModal({
  open,
  defaultAccountId,
  onSaved,
  onClose,
}: {
  open: boolean;
  defaultAccountId?: string;
  onSaved: (message: string) => void | Promise<void>;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="tx-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transaction-entry-title"
    >
      <div className="tx-modal-card panel tx-entry-modal">
        <TransactionEntryForm
          defaultAccountId={defaultAccountId}
          draftKey="transaction"
          isModal
          onSaved={onSaved}
          onCancel={onClose}
        />
      </div>
    </div>
  );
}
