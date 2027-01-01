'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DashboardIcon } from '@/components/dashboard-icon';
import { DateTimePicker } from '@/components/date-time-picker';
import { ScrollToTopButton } from '@/components/scroll-to-top-button';
import { useCanManageFinance } from '@/components/auth-controls';
import { AutosuggestInput } from '@/components/autosuggest-input';
import { MarkdownNotesEditor } from '@/components/markdown-notes-editor';
import { TransactionQuickViewModal } from '@/components/transaction-quick-view-modal';
import { useToast } from '@/components/toast-provider';
import { formatMoney } from '@/lib/format-money';
import { markdownPlainPreview } from '@/lib/markdown';
import {
  transactionFlags,
  type AccountRecord,
  type CategoryRecord,
  type CsvImportResult,
  type IncomeDeductionInput,
  type IncomeDeductionKind,
  type IncomeDeductionPayer,
  type ManualTransactionType,
  type PaycheckTemplateRecord,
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

function flagTone(flag: TransactionFlag): string {
  if (flag === 'flagged' || flag === 'disputed') return 'danger';
  if (flag === 'needs-review' || flag === 'reimbursable') return 'warn';
  return '';
}

type FilterDraft = {
  query: string;
  type: string;
  accountId: string;
  merchantId: string;
  flag: string;
  from: string;
  to: string;
};
type DeductionDraft = IncomeDeductionInput & { id: string };
type SplitDraft = TransactionSplitInput & { id: string };
type ParsedCsvRow = {
  transactionDate: string;
  transactionTime: string;
  description: string;
  amount: string;
  type: 'income' | 'expense';
  merchantName: string;
  categoryName: string;
  flag: TransactionFlag | '';
  tags: string[];
  notes: string;
};

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeCsvDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const slash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slash) {
    const month = slash[1].padStart(2, '0');
    const day = slash[2].padStart(2, '0');
    const year = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${year}-${month}-${day}`;
  }
  return null;
}

function parseBankCsv(text: string): ParsedCsvRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = header.findIndex((h) => h.includes('date'));
  const timeIdx = header.findIndex((h) => h === 'time' || h.includes('time'));
  const descIdx = header.findIndex(
    (h) => h.includes('desc') || h.includes('payee') || h.includes('name') || h.includes('memo'),
  );
  const amtIdx = header.findIndex((h) => h.includes('amount') || h.includes('value'));
  const typeIdx = header.findIndex((h) => h === 'type');
  const merchantIdx = header.findIndex((h) => h.includes('merchant') || h.includes('store'));
  const categoryIdx = header.findIndex((h) => h.includes('category'));
  const flagIdx = header.findIndex((h) => h === 'flag' || h === 'mark');
  const tagsIdx = header.findIndex((h) => h === 'tags' || h === 'tag');
  const notesIdx = header.findIndex((h) => h.includes('note'));
  if (dateIdx < 0 || descIdx < 0 || amtIdx < 0) return [];

  const rows: ParsedCsvRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = parseCsvLine(lines[i]);
    const rawDateCell = (cells[dateIdx] ?? '').trim();
    const dtParts = rawDateCell.match(/^(\S+)[T ](\d{2}:\d{2})(?::\d{2})?/);
    const date = normalizeCsvDate(dtParts ? dtParts[1] : rawDateCell);
    const rawTimeCell = timeIdx >= 0 ? (cells[timeIdx] ?? '').trim() : '';
    const timeMatch = (rawTimeCell || dtParts?.[2] || '').match(/^(\d{2}:\d{2})/);
    const transactionTime = timeMatch ? timeMatch[1] : '';
    const description = (cells[descIdx] ?? '').slice(0, 120);
    const rawAmount = (cells[amtIdx] ?? '').replace(/[$,\s]/g, '');
    const num = Number(rawAmount);
    if (!date || !description || !Number.isFinite(num) || num === 0) continue;
    const explicitType = typeIdx >= 0 ? (cells[typeIdx] ?? '').toLowerCase() : '';
    const type: 'income' | 'expense' =
      explicitType === 'income' || explicitType === 'credit'
        ? 'income'
        : explicitType === 'expense' || explicitType === 'debit'
          ? 'expense'
          : num > 0
            ? 'income'
            : 'expense';
    const rawFlag = flagIdx >= 0 ? (cells[flagIdx] ?? '').toLowerCase().trim() : '';
    const flag: TransactionFlag | '' = transactionFlags.includes(rawFlag as TransactionFlag)
      ? (rawFlag as TransactionFlag)
      : '';
    const rawTags = tagsIdx >= 0 ? (cells[tagsIdx] ?? '') : '';
    const tags = rawTags
      .split(/[;|]/)
      .map((t) => t.trim().replace(/^#+/, '').slice(0, 32))
      .filter(Boolean)
      .slice(0, 10);
    rows.push({
      transactionDate: date,
      transactionTime,
      description,
      amount: Math.abs(num).toFixed(2),
      type,
      merchantName: merchantIdx >= 0 ? (cells[merchantIdx] ?? '').slice(0, 80) : '',
      categoryName: categoryIdx >= 0 ? (cells[categoryIdx] ?? '').trim() : '',
      flag,
      tags,
      notes: notesIdx >= 0 ? (cells[notesIdx] ?? '').slice(0, 4000) : '',
    });
  }
  return rows;
}

const emptySuggestions: SuggestionsPayload = {
  institutions: [],
  merchants: [],
  deductions: [],
  descriptions: [],
  tags: [],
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

const emptyFilters: FilterDraft = {
  query: '',
  type: '',
  accountId: '',
  merchantId: '',
  flag: '',
  from: '',
  to: '',
};

function initialFiltersFromUrl(): FilterDraft {
  if (typeof window === 'undefined') return emptyFilters;
  const params = new URLSearchParams(window.location.search);
  const merchantParam = params.get('merchantId');
  const accountParam = params.get('accountId');
  const fromParam = params.get('from');
  const toParam = params.get('to');
  return {
    ...emptyFilters,
    accountId: accountParam && /^[a-f\d]{24}$/i.test(accountParam) ? accountParam : '',
    merchantId: merchantParam && /^[a-f\d]{24}$/i.test(merchantParam) ? merchantParam : '',
    from: fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam) ? fromParam : '',
    to: toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : '',
  };
}

function defaultDateForFilters(filters: FilterDraft): string {
  const todayStr = localDateString(new Date());
  if (filters.from && (todayStr < filters.from || (filters.to && todayStr > filters.to))) {
    return filters.from;
  }
  return todayStr;
}

export function TransactionManagement() {
  const router = useRouter();
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [receiptStorageConfigured, setReceiptStorageConfigured] = useState(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState<ManualTransactionType>('expense');
  const [refundTarget, setRefundTarget] = useState<TransactionRecord | null>(null);
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [refundMode, setRefundMode] = useState<'existing' | 'new-gift-card'>('existing');
  const [cardPaymentMode, setCardPaymentMode] = useState<'account' | 'cash'>('account');
  const [giftCardName, setGiftCardName] = useState('');
  const [giftCardInstitution, setGiftCardInstitution] = useState('');
  const [showIncomeBreakdown, setShowIncomeBreakdown] = useState(false);
  const [grossAmount, setGrossAmount] = useState('');
  const [deductionDrafts, setDeductionDrafts] = useState<DeductionDraft[]>([]);
  const [paycheckTemplates, setPaycheckTemplates] = useState<PaycheckTemplateRecord[]>([]);
  const [amountInput, setAmountInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [showSplitMode, setShowSplitMode] = useState(false);
  const [splitDrafts, setSplitDrafts] = useState<SplitDraft[]>([]);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [csvRows, setCsvRows] = useState<ParsedCsvRow[]>([]);
  const [csvAccountId, setCsvAccountId] = useState('');
  const [csvExpenseCategoryId, setCsvExpenseCategoryId] = useState('');
  const [csvIncomeCategoryId, setCsvIncomeCategoryId] = useState('');
  const [isImportingCsv, setIsImportingCsv] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestionsPayload>(emptySuggestions);
  const [transactionDate, setTransactionDate] = useState('');
  const [transactionTime, setTransactionTime] = useState('');
  const [notes, setNotes] = useState('');
  const [flagInput, setFlagInput] = useState<TransactionFlag | ''>('');
  const [tagsInput, setTagsInput] = useState('');
  const [pendingReceipts, setPendingReceipts] = useState<File[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterDraft>(initialFiltersFromUrl);
  const [activeFilters, setActiveFilters] = useState<FilterDraft>(initialFiltersFromUrl);
  const initialFiltersRef = useRef(activeFilters);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [quickViewTxId, setQuickViewTxId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const idempotencyKey = useRef<string | null>(null);
  const isRefunding = refundTarget !== null;

  const activeAccounts = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);
  const visibleCategories = useMemo(
    () => categories.filter((category) => !category.archived && category.type === type),
    [categories, type],
  );
  const sourceAccount = activeAccounts.find((account) => account.id === sourceAccountId);
  const activeFilterCount = [
    activeFilters.type,
    activeFilters.accountId,
    activeFilters.merchantId,
    activeFilters.flag,
    activeFilters.from,
    activeFilters.to,
  ].filter(Boolean).length;
  const hasDraftFilters = Boolean(
    draftFilters.query.trim() ||
    draftFilters.type ||
    draftFilters.accountId ||
    draftFilters.merchantId ||
    draftFilters.flag ||
    draftFilters.from ||
    draftFilters.to,
  );
  const hasActiveFilters = Boolean(activeFilters.query.trim() || activeFilterCount > 0);
  const destinationAccounts = activeAccounts.filter(
    (account) => account.id !== sourceAccountId && account.currency === sourceAccount?.currency,
  );

  const loadTransactions = useCallback(
    async (requestedPage = page) => {
      const params = new URLSearchParams({ page: String(requestedPage) });
      if (activeFilters.query.trim()) params.set('q', activeFilters.query.trim());
      if (activeFilters.type) params.set('type', activeFilters.type);
      if (activeFilters.accountId) params.set('accountId', activeFilters.accountId);
      if (activeFilters.merchantId) params.set('merchantId', activeFilters.merchantId);
      if (activeFilters.flag) params.set('flag', activeFilters.flag);
      if (activeFilters.from) params.set('from', activeFilters.from);
      if (activeFilters.to) params.set('to', activeFilters.to);
      try {
        const response = await fetch(`/api/transactions?${params.toString()}`, {
          cache: 'no-store',
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not load transactions.');
        setTransactions(body.transactions as TransactionRecord[]);
        setTotal(body.total as number);
        setReceiptStorageConfigured(Boolean(body.receiptStorageConfigured));
        setError('');
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load transactions.');
      } finally {
        setIsLoading(false);
      }
    },
    [activeFilters, page],
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    // The request resolves after rendering and populates the transaction history.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTransactions();
  }, [loadTransactions]);

  useEffect(() => {
    let cancelled = false;
    async function loadReferenceData() {
      try {
        const [accountResponse, categoryResponse, suggestionsResponse, templateResponse] =
          await Promise.all([
            fetch('/api/accounts', { cache: 'no-store' }),
            fetch('/api/categories', { cache: 'no-store' }),
            fetch('/api/suggestions', { cache: 'no-store' }),
            fetch('/api/paycheck-templates', { cache: 'no-store' }),
          ]);
        const [accountBody, categoryBody, suggestionsBody, templateBody] = await Promise.all([
          accountResponse.json(),
          categoryResponse.json(),
          suggestionsResponse.ok ? suggestionsResponse.json() : Promise.resolve(emptySuggestions),
          templateResponse.ok ? templateResponse.json() : Promise.resolve({ templates: [] }),
        ]);
        if (!accountResponse.ok) throw new Error(accountBody.error ?? 'Could not load accounts.');
        if (!categoryResponse.ok)
          throw new Error(categoryBody.error ?? 'Could not load categories.');
        if (cancelled) return;
        const loadedAccounts = accountBody.accounts as AccountRecord[];
        const loadedCategories = categoryBody.categories as CategoryRecord[];
        setAccounts(loadedAccounts);
        setCategories(loadedCategories);
        setSuggestions(suggestionsBody as SuggestionsPayload);
        setPaycheckTemplates((templateBody.templates ?? []) as PaycheckTemplateRecord[]);
        const firstActiveAccountId = loadedAccounts.find((account) => !account.archived)?.id ?? '';
        const firstExpenseCatId =
          loadedCategories.find((category) => !category.archived && category.type === 'expense')
            ?.id ?? '';
        const firstIncomeCatId =
          loadedCategories.find((category) => !category.archived && category.type === 'income')
            ?.id ?? '';
        const initFilters = initialFiltersRef.current;
        const preferredAccountId =
          initFilters.accountId &&
          loadedAccounts.some(
            (account) => account.id === initFilters.accountId && !account.archived,
          )
            ? initFilters.accountId
            : firstActiveAccountId;
        const defaultEntryDate = defaultDateForFilters(initFilters);
        setSourceAccountId(preferredAccountId);
        setCsvAccountId(preferredAccountId);
        setCsvExpenseCategoryId(firstExpenseCatId);
        setCsvIncomeCategoryId(firstIncomeCatId);
        setDestinationAccountId('');
        setCategoryId(firstExpenseCatId);
        setTransactionDate(defaultEntryDate);
        setTransactionTime(localTimeString(new Date()));
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load form options.');
        }
      }
    }
    void loadReferenceData();
    return () => {
      cancelled = true;
    };
  }, []);

  const creditCardAccounts = activeAccounts.filter((account) => account.type === 'credit-card');
  const selectedCreditCard = creditCardAccounts.find(
    (account) => account.id === destinationAccountId,
  );
  const cardPaymentSourceAccounts = activeAccounts.filter(
    (account) =>
      account.id !== destinationAccountId &&
      account.type !== 'credit-card' &&
      (!selectedCreditCard || account.currency === selectedCreditCard.currency),
  );

  function changeType(nextType: ManualTransactionType) {
    setType(nextType);
    if (nextType === 'card-payment') {
      const firstCard = creditCardAccounts[0];
      if (firstCard) {
        setDestinationAccountId(firstCard.id);
        const matchingSource = activeAccounts.find(
          (acc) => acc.type !== 'credit-card' && acc.currency === firstCard.currency,
        );
        if (matchingSource) {
          setSourceAccountId(matchingSource.id);
          setCardPaymentMode('account');
        } else {
          setCardPaymentMode('cash');
        }
        if (!descriptionInput.trim()) {
          setDescriptionInput(`${firstCard.name} statement payment`);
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
      {
        id: crypto.randomUUID(),
        label: '',
        kind: 'tax',
        payer: 'employee',
        amount: '',
      },
    ]);
  }

  function updateDeductionRow(id: string, patch: Partial<IncomeDeductionInput>) {
    setDeductionDrafts((current) =>
      current.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch };
        if (patch.label !== undefined) {
          const matched = suggestions.deductions.find(
            (item) => item.label.toLowerCase() === patch.label?.trim().toLowerCase(),
          );
          if (matched) {
            next.kind = matched.kind;
            next.payer = matched.payer;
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
    setSplitDrafts((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        categoryId: categories.find((c) => !c.archived && c.type === 'expense')?.id ?? categoryId,
        amount: '',
        note: '',
      },
    ]);
  }

  function applyPaycheckTemplate(templateId: string) {
    const tpl = paycheckTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    setSourceAccountId(tpl.accountId);
    setCategoryId(tpl.categoryId);
    setAmountInput(moneyInputValue(tpl.netAmountMinorUnits, tpl.currency));
    setDescriptionInput(tpl.description);
    if (tpl.grossAmountMinorUnits !== null || tpl.incomeDeductions.length > 0) {
      setShowIncomeBreakdown(true);
      setGrossAmount(
        tpl.grossAmountMinorUnits !== null
          ? moneyInputValue(tpl.grossAmountMinorUnits, tpl.currency)
          : '',
      );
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
    setError('');
    try {
      const validDeductions = deductionDrafts
        .filter((row) => row.label.trim() && row.amount.trim())
        .map(({ label, kind, payer, amount }) => ({
          label: label.trim(),
          kind,
          payer,
          amount: amount.trim(),
        }));
      const response = await fetch('/api/paycheck-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          accountId: sourceAccountId,
          categoryId,
          amount: amountInput.trim(),
          ...(grossAmount.trim() ? { grossAmount: grossAmount.trim() } : {}),
          ...(validDeductions.length > 0 ? { incomeDeductions: validDeductions } : {}),
          description: descriptionInput.trim() || name,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save paycheck template.');
      setPaycheckTemplates((current) => [...current, body.template as PaycheckTemplateRecord]);
      toast.success(`Saved paycheck template "${name}".`);
    } catch (tplError) {
      const message =
        tplError instanceof Error ? tplError.message : 'Could not save paycheck template.';
      setError(message);
      toast.error(message);
    }
  }

  async function handleCsvFileChange(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const parsed = parseBankCsv(text);
    if (parsed.length === 0) {
      toast.error(
        'No valid rows found. Ensure your CSV has Date, Description, and Amount columns.',
      );
      return;
    }
    setCsvRows(parsed);
  }

  async function downloadImportAsset(mode: 'import-template' | 'import-guide') {
    try {
      const response = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? 'Could not download file.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download =
        mode === 'import-template'
          ? 'fintrack-import-template.csv'
          : 'fintrack-csv-import-guide.md';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      const message =
        downloadError instanceof Error ? downloadError.message : 'Could not download file.';
      toast.error(message);
    }
  }

  async function handleExportCsv() {
    try {
      const response = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'transactions',
          filters: {
            q: activeFilters.query.trim(),
            type: activeFilters.type,
            accountId: activeFilters.accountId,
            merchantId: activeFilters.merchantId,
            flag: activeFilters.flag,
            from: activeFilters.from,
            to: activeFilters.to,
          },
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? 'Could not export transactions.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `fintrack-transactions-${localDateString(new Date())}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      const message =
        exportError instanceof Error ? exportError.message : 'Could not export transactions.';
      toast.error(message);
    }
  }

  async function runCsvImport() {
    if (!csvAccountId || csvRows.length === 0) return;
    setIsImportingCsv(true);
    setError('');
    try {
      const rows = csvRows.map((row) => {
        const matchedCategory = row.categoryName
          ? categories.find(
              (c) =>
                !c.archived &&
                c.type === row.type &&
                c.name.toLowerCase() === row.categoryName.toLowerCase(),
            )
          : undefined;
        return {
          type: row.type,
          accountId: csvAccountId,
          categoryId:
            matchedCategory?.id ??
            (row.type === 'income' ? csvIncomeCategoryId : csvExpenseCategoryId),
          ...(row.merchantName ? { merchantName: row.merchantName } : {}),
          amount: row.amount,
          description: row.description,
          ...(row.notes ? { notes: row.notes } : {}),
          ...(row.flag ? { flag: row.flag } : {}),
          ...(row.tags.length > 0 ? { tags: row.tags } : {}),
          transactionDate: row.transactionDate,
          ...(row.transactionTime ? { transactionTime: row.transactionTime } : {}),
        };
      });
      const response = await fetch('/api/transactions/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      const body = (await response.json()) as CsvImportResult & { error?: string };
      if (!response.ok) throw new Error(body.error ?? 'CSV import failed.');
      const summary = `Imported ${body.imported} transactions${
        body.skippedDuplicates > 0 ? ` (${body.skippedDuplicates} duplicates skipped)` : ''
      }${body.errors.length > 0 ? ` · ${body.errors.length} failed` : ''}.`;
      setSuccess(summary);
      toast.success(summary);
      setCsvRows([]);
      setShowCsvImport(false);
      setPage(1);
      const [accountResponse, suggestionsResponse] = await Promise.all([
        fetch('/api/accounts', { cache: 'no-store' }),
        fetch('/api/suggestions', { cache: 'no-store' }),
        loadTransactions(1),
      ]);
      if (accountResponse.ok) {
        const accountBody = await accountResponse.json();
        setAccounts(accountBody.accounts as AccountRecord[]);
      }
      if (suggestionsResponse.ok) {
        setSuggestions((await suggestionsResponse.json()) as SuggestionsPayload);
      }
      router.refresh();
    } catch (importError) {
      const message = importError instanceof Error ? importError.message : 'CSV import failed.';
      setError(message);
      toast.error(message);
    } finally {
      setIsImportingCsv(false);
    }
  }

  async function saveTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const formElement = event.currentTarget;
    const raw = Object.fromEntries(new FormData(formElement).entries());
    const payload: Record<string, unknown> = { ...raw };
    payload.transactionDate = transactionDate;
    if (transactionTime.trim()) payload.transactionTime = transactionTime.trim();
    payload.notes = notes;
    if (flagInput) payload.flag = flagInput;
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
          payload.type = 'transfer';
          payload.accountId = sourceAccountId;
          payload.destinationAccountId = destinationAccountId;
        } else {
          payload.type = 'card-payment';
          payload.accountId = destinationAccountId;
          delete payload.destinationAccountId;
        }
      } else {
        payload.type = type;
      }
      if (type === 'transfer') delete payload.categoryId;
      if (type === 'expense') {
        const trimmedMerchant = merchantName.trim();
        if (trimmedMerchant) {
          const matchedMerchant = suggestions.merchants.find(
            (m) => m.name.toLowerCase() === trimmedMerchant.toLowerCase(),
          );
          if (matchedMerchant) {
            payload.merchantId = matchedMerchant.id;
          } else {
            payload.merchantName = trimmedMerchant;
          }
        }
        if (showSplitMode) {
          const validSplits = splitDrafts
            .filter((s) => s.categoryId && s.amount.trim())
            .map(({ categoryId: splitCatId, amount: splitAmt, note }) => ({
              categoryId: splitCatId,
              amount: splitAmt.trim(),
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
      setSuccess(message);
      toast.success(message);
      setShowForm(false);
      setRefundTarget(null);
      setRefundMode('existing');
      setGiftCardName('');
      setGiftCardInstitution('');
      setMerchantName('');
      setShowSplitMode(false);
      setSplitDrafts([]);
      setAmountInput('');
      setDescriptionInput('');
      setShowIncomeBreakdown(false);
      setGrossAmount('');
      setDeductionDrafts([]);
      setNotes('');
      setFlagInput('');
      setTagsInput('');
      setPendingReceipts([]);
      formElement.reset();
      setPage(1);
      const [accountResponse, suggestionsResponse] = await Promise.all([
        fetch('/api/accounts', { cache: 'no-store' }),
        fetch('/api/suggestions', { cache: 'no-store' }),
        loadTransactions(1),
      ]);
      const accountBody = await accountResponse.json();
      if (accountResponse.ok) setAccounts(accountBody.accounts as AccountRecord[]);
      if (suggestionsResponse.ok) {
        setSuggestions((await suggestionsResponse.json()) as SuggestionsPayload);
      }
      router.refresh();
    } catch (saveError) {
      const message =
        saveError instanceof Error ? saveError.message : 'Could not save transaction.';
      setError(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setActiveFilters({ ...draftFilters });
    setFiltersExpanded(false);
  }

  function clearFilters() {
    setPage(1);
    setDraftFilters(emptyFilters);
    setActiveFilters(emptyFilters);
  }

  function startRefund(transaction: TransactionRecord) {
    const refundAccount =
      activeAccounts.find(
        (account) =>
          account.id === transaction.accountId && account.currency === transaction.currency,
      ) ?? activeAccounts.find((account) => account.currency === transaction.currency);
    setRefundTarget(transaction);
    setRefundMode('existing');
    setGiftCardName(transaction.merchantName ? `${transaction.merchantName} Gift Card` : '');
    setGiftCardInstitution(transaction.merchantName ?? '');
    setType('expense');
    setSourceAccountId(refundAccount?.id ?? '');
    setAmountInput(
      moneyInputValue(
        transaction.amountMinorUnits - transaction.refundedMinorUnits,
        transaction.currency,
      ),
    );
    setDescriptionInput(`Refund: ${transaction.description}`);
    setTransactionDate(localDateString(new Date()));
    setTransactionTime(localTimeString(new Date()));
    setNotes('');
    setPendingReceipts([]);
    setShowForm(true);
    setError('');
    setSuccess('');
    idempotencyKey.current = null;
  }

  const pageCount = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="management-page transaction-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">YOUR MONEY, IN CONTEXT</p>
          <h1>Transactions</h1>
          <p className="heading-subtitle">
            Record the movement of money and keep each account balance up to date.
          </p>
        </div>
        <div className="account-view-controls">
          <button className="filter-button" type="button" onClick={() => void handleExportCsv()}>
            <DashboardIcon name="download" size={14} />
            Export CSV
          </button>
          {canManage && (
            <button
              className="filter-button"
              type="button"
              onClick={() => {
                setShowCsvImport((open) => !open);
                setShowForm(false);
                setError('');
              }}
            >
              <DashboardIcon name="upload" size={14} />
              {showCsvImport ? 'Close import' : 'Import CSV'}
            </button>
          )}
          {canManage && (
            <button
              className="primary-button"
              type="button"
              onClick={() => {
                if (showForm) {
                  idempotencyKey.current = null;
                  setRefundTarget(null);
                  setNotes('');
                  setPendingReceipts([]);
                } else {
                  setShowCsvImport(false);
                  setAmountInput('');
                  setDescriptionInput('');
                  setTransactionDate(defaultDateForFilters(activeFilters));
                  setTransactionTime(localTimeString(new Date()));
                }
                setShowForm((open) => !open);
                setError('');
              }}
            >
              <DashboardIcon name="plus" size={18} />
              {showForm ? 'Close form' : 'Add transaction'}
            </button>
          )}
        </div>
      </div>

      {canManage && showCsvImport && (
        <section className="panel entry-panel" aria-labelledby="csv-import-title">
          <div className="panel-heading">
            <div>
              <h2 id="csv-import-title">Import CSV bank statement</h2>
              <p>
                Backfill past months quickly. Columns: Date, Type, Description, Amount, Merchant,
                Category, Flag, Tags, Notes — exact duplicates are skipped automatically.
              </p>
            </div>
            <div className="entity-actions">
              <button
                type="button"
                className="filter-button"
                onClick={() => void downloadImportAsset('import-template')}
              >
                <DashboardIcon name="download" size={14} />
                Empty CSV template
              </button>
              <button
                type="button"
                className="filter-button"
                onClick={() => void downloadImportAsset('import-guide')}
              >
                <DashboardIcon name="file" size={14} />
                AI / CSV guide (.md)
              </button>
            </div>
          </div>
          <div className="finance-form">
            <label className="form-field">
              <span>Account *</span>
              <select value={csvAccountId} onChange={(e) => setCsvAccountId(e.target.value)}>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.currency}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Default expense category *</span>
              <select
                value={csvExpenseCategoryId}
                onChange={(e) => setCsvExpenseCategoryId(e.target.value)}
              >
                {categories
                  .filter((c) => !c.archived && c.type === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="form-field">
              <span>Default income category *</span>
              <select
                value={csvIncomeCategoryId}
                onChange={(e) => setCsvIncomeCategoryId(e.target.value)}
              >
                {categories
                  .filter((c) => !c.archived && c.type === 'income')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="form-field">
              <span>CSV file *</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvFileChange(e.target.files?.[0])}
              />
            </label>
            {csvRows.length > 0 && (
              <div className="form-field form-field-full">
                <span>Preview ({csvRows.length} rows ready)</span>
                <table className="csv-preview-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Description</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {csvRows.slice(0, 5).map((r, i) => (
                      <tr key={`${r.transactionDate}-${r.description}-${i}`}>
                        <td>{r.transactionDate}</td>
                        <td>{r.type}</td>
                        <td>{r.description}</td>
                        <td>{r.amount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="form-actions">
              <span>Negative amounts import as expenses; positive amounts import as income.</span>
              <button
                type="button"
                className="primary-button"
                disabled={isImportingCsv || csvRows.length === 0 || !csvAccountId}
                onClick={() => void runCsvImport()}
              >
                {isImportingCsv ? 'Importing…' : `Import ${csvRows.length} rows`}
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="management-note">
        <span className="sample-dot" /> Income, expenses, refunds, and same-currency transfers are
        private to your signed-in profile.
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
        <section className="panel entry-panel transaction-entry-panel">
          <div className="panel-heading">
            <div>
              <h2>{isRefunding ? `Refund ${refundTarget.description}` : 'Record a transaction'}</h2>
              <p>
                {isRefunding
                  ? `Up to ${formatMoney(refundTarget.amountMinorUnits - refundTarget.refundedMinorUnits, refundTarget.currency)} remains refundable. This refund will stay linked to its original expense.`
                  : 'Balances update from each entry. Transfers move money without counting as income or spending.'}
              </p>
            </div>
          </div>
          {activeAccounts.length === 0 ? (
            <div className="transaction-no-accounts">
              <p>Add an account before recording activity.</p>
              <Link className="text-link" href="/accounts">
                Set up an account <span aria-hidden="true">&gt;</span>
              </Link>
            </div>
          ) : (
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
                      value={destinationAccountId}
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
                      <small>
                        Add an active credit card account first to record card payments.
                      </small>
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
                        value={sourceAccountId}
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
                    value={sourceAccountId}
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
                    value={destinationAccountId}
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
                    value={categoryId}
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
                  id="transaction-notes"
                  name="notes"
                  value={notes}
                  onChange={setNotes}
                  rows={5}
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
                    Receipt uploads require S3-compatible storage (configure{' '}
                    <code>S3_ENDPOINT</code>, <code>S3_BUCKET</code>, <code>S3_ACCESS_KEY_ID</code>,
                    and <code>S3_SECRET_ACCESS_KEY</code>).
                  </small>
                )}
              </div>
              <div className="form-actions">
                <span>
                  {isRefunding
                    ? 'Refunds are capped at the remaining amount and credited to the selected account.'
                    : 'Amounts are stored in exact minor units. Transfers must use the same currency.'}
                </span>
                <button className="primary-button" type="submit" disabled={isSaving}>
                  {isSaving ? 'Saving...' : isRefunding ? 'Record refund' : 'Save transaction'}{' '}
                  {!isSaving && <DashboardIcon name="arrow-up" size={15} />}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="transaction-overview">
        <div className="section-title-row">
          <div>
            <h2>
              Ledger <span className="count-pill">{total}</span>
            </h2>
            <p>Newest entries first. Use filters to find a specific item.</p>
          </div>
        </div>
        <form className="transaction-filters panel" onSubmit={applyFilters}>
          <div className="transaction-filter-toolbar">
            <label className="transaction-search-field">
              <DashboardIcon name="search" size={16} />
              <input
                value={draftFilters.query}
                onChange={(event) =>
                  setDraftFilters({ ...draftFilters, query: event.target.value })
                }
                maxLength={80}
                placeholder="Search descriptions and notes"
                aria-label="Search transactions"
              />
            </label>
            <button
              className={`transaction-filter-toggle ${filtersExpanded || activeFilterCount > 0 ? 'is-active' : ''}`}
              type="button"
              aria-expanded={filtersExpanded}
              aria-controls="transaction-advanced-filters"
              onClick={() => setFiltersExpanded((expanded) => !expanded)}
            >
              <DashboardIcon name="sliders" size={15} />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="transaction-filter-count">{activeFilterCount}</span>
              )}
              <DashboardIcon name="chevron-down" size={14} className="transaction-filter-chevron" />
            </button>
            <button className="primary-button transaction-search-submit" type="submit">
              Search
            </button>
          </div>
          <div
            className="transaction-advanced-filters"
            id="transaction-advanced-filters"
            hidden={!filtersExpanded}
          >
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">Type</span>
              <span className="transaction-filter-field">
                <select
                  aria-label="Filter by transaction type"
                  value={draftFilters.type}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, type: event.target.value })
                  }
                >
                  <option value="">All types</option>
                  <option value="income">Income</option>
                  <option value="expense">Expenses</option>
                  <option value="transfer">Transfers</option>
                  <option value="refund">Refunds</option>
                  <option value="loan-payment">Loan payments</option>
                </select>
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">Account</span>
              <span className="transaction-filter-field">
                <select
                  aria-label="Filter by account"
                  value={draftFilters.accountId}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, accountId: event.target.value })
                  }
                >
                  <option value="">All accounts</option>
                  {activeAccounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">Flag</span>
              <span className="transaction-filter-field">
                <select
                  aria-label="Filter by flag"
                  value={draftFilters.flag}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, flag: event.target.value })
                  }
                >
                  <option value="">All flags</option>
                  {transactionFlags.map((flag) => (
                    <option value={flag} key={flag}>
                      {flagLabels[flag]}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">From date</span>
              <span className="transaction-filter-field date-filter-field">
                <input
                  type="date"
                  aria-label="From date"
                  value={draftFilters.from}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, from: event.target.value })
                  }
                />
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">To date</span>
              <span className="transaction-filter-field date-filter-field">
                <input
                  type="date"
                  aria-label="To date"
                  value={draftFilters.to}
                  onChange={(event) => setDraftFilters({ ...draftFilters, to: event.target.value })}
                />
              </span>
            </label>
            {(hasDraftFilters || hasActiveFilters) && (
              <div className="transaction-filter-footer">
                <button className="transaction-filter-clear" type="button" onClick={clearFilters}>
                  Clear filters
                </button>
              </div>
            )}
          </div>
        </form>

        {isLoading ? (
          <div className="empty-state panel">
            <span className="loading-orbit" />
            <strong>Loading your ledger</strong>
            <p>Getting your latest activity...</p>
          </div>
        ) : transactions.length === 0 ? (
          <div className="empty-state panel transaction-empty-state">
            <span className="empty-icon">
              <DashboardIcon name="activity" size={22} />
            </span>
            <strong>
              {total === 0 ? 'Your ledger starts here' : 'No transactions match those filters'}
            </strong>
            <p>
              {total === 0
                ? 'Add your first income, expense, or transfer to see account balances update.'
                : 'Try changing the search, account, type, or date range.'}
            </p>
            {total === 0 && activeAccounts.length === 0 ? (
              <Link className="text-link" href="/accounts">
                Add an account
              </Link>
            ) : total === 0 ? (
              <button className="text-link" type="button" onClick={() => setShowForm(true)}>
                Add your first transaction
              </button>
            ) : null}
          </div>
        ) : (
          <div className="transaction-ledger panel" aria-label="Transactions">
            {transactions.map((transaction) => (
              <article
                className={`ledger-row ${transaction.voidedAt ? 'is-voided' : ''}`}
                key={transaction.id}
              >
                <span className={`ledger-type-icon ${transaction.type}`}>
                  <DashboardIcon
                    name={
                      transaction.type === 'income' || transaction.type === 'refund'
                        ? 'arrow-down'
                        : transaction.type === 'transfer'
                          ? 'repeat'
                          : 'arrow-up'
                    }
                    size={17}
                  />
                </span>
                <span className="ledger-primary">
                  <Link className="ledger-title-link" href={`/transactions/${transaction.id}`}>
                    <strong>{transaction.description}</strong>
                  </Link>
                  {transaction.voidedAt && <span className="status-pill danger">Voided</span>}
                  {transaction.flag && (
                    <span className={`status-pill ${flagTone(transaction.flag)}`}>
                      {flagLabels[transaction.flag]}
                    </span>
                  )}
                  {transaction.tags.map((tag) => (
                    <span className="status-pill muted" key={tag}>
                      #{tag}
                    </span>
                  ))}
                  {transaction.splits.length > 0 && (
                    <span className="status-pill muted">{transaction.splits.length} splits</span>
                  )}
                  <small>
                    {transaction.type === 'transfer' ? (
                      <>
                        <Link
                          className="ledger-account-link"
                          href={`/accounts/${transaction.accountId}`}
                        >
                          {transaction.accountName}
                        </Link>{' '}
                        to{' '}
                        {transaction.destinationAccountId ? (
                          <Link
                            className="ledger-account-link"
                            href={`/accounts/${transaction.destinationAccountId}`}
                          >
                            {transaction.destinationAccountName}
                          </Link>
                        ) : (
                          transaction.destinationAccountName
                        )}
                      </>
                    ) : transaction.type === 'card-payment' ? (
                      <>
                        <span className="ledger-account-badge">{transaction.accountName}</span>
                        <span className="status-pill">Card payment (cash)</span>
                      </>
                    ) : transaction.type === 'loan-payment' ? (
                      <>
                        {transaction.loanName} |{' '}
                        <Link
                          className="ledger-account-link"
                          href={`/accounts/${transaction.accountId}`}
                        >
                          {transaction.accountName}
                        </Link>
                      </>
                    ) : (
                      <>
                        {transaction.categoryName}
                        {transaction.merchantName ? ` · ${transaction.merchantName}` : ''} |{' '}
                        <Link
                          className="ledger-account-link"
                          href={`/accounts/${transaction.accountId}`}
                        >
                          {transaction.accountName}
                        </Link>
                      </>
                    )}
                    {transaction.receiptCount > 0 && (
                      <span className="ledger-receipt-pill">
                        <DashboardIcon name="paperclip" size={11} />
                        {transaction.receiptCount}
                      </span>
                    )}
                  </small>
                  {transaction.notes && (
                    <small className="ledger-notes">
                      {markdownPlainPreview(transaction.notes, 110)}
                    </small>
                  )}
                  {transaction.type === 'income' && transaction.grossAmountMinorUnits !== null && (
                    <small className="ledger-refund-summary">
                      Gross {formatMoney(transaction.grossAmountMinorUnits, transaction.currency)} ·{' '}
                      {transaction.incomeDeductions.length}{' '}
                      {transaction.incomeDeductions.length === 1 ? 'deduction' : 'deductions'}
                    </small>
                  )}
                  {transaction.type === 'loan-payment' && (
                    <small className="ledger-refund-summary">
                      Principal {formatMoney(transaction.principalMinorUnits, transaction.currency)}{' '}
                      / Interest {formatMoney(transaction.interestMinorUnits, transaction.currency)}
                    </small>
                  )}
                  {transaction.type === 'expense' && transaction.refundedMinorUnits > 0 && (
                    <small className="ledger-refund-summary">
                      Refunded {formatMoney(transaction.refundedMinorUnits, transaction.currency)} ·{' '}
                      {formatMoney(
                        transaction.amountMinorUnits - transaction.refundedMinorUnits,
                        transaction.currency,
                      )}{' '}
                      remaining
                    </small>
                  )}
                  {transaction.type === 'expense' &&
                    !transaction.voidedAt &&
                    canManage &&
                    transaction.refundedMinorUnits < transaction.amountMinorUnits && (
                      <button
                        className="ledger-refund-action"
                        type="button"
                        aria-label={`Record refund for ${transaction.description}`}
                        onClick={() => startRefund(transaction)}
                      >
                        Record refund
                      </button>
                    )}
                  <button
                    className="ledger-refund-action"
                    type="button"
                    aria-label={`Quick view ${transaction.description}`}
                    onClick={() => setQuickViewTxId(transaction.id)}
                  >
                    Quick view
                  </button>
                </span>
                <time className="ledger-date" dateTime={transaction.transactionDate}>
                  {new Intl.DateTimeFormat('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    timeZone: 'UTC',
                  }).format(new Date(`${transaction.transactionDate}T00:00:00Z`))}
                  {transaction.transactionTime ? ` · ${transaction.transactionTime}` : ''}
                </time>
                <div className="ledger-row-end">
                  <strong className={`ledger-amount ${transaction.type}`}>
                    {transaction.type === 'income' ||
                    transaction.type === 'refund' ||
                    transaction.type === 'card-payment'
                      ? '+'
                      : transaction.type === 'expense' || transaction.type === 'loan-payment'
                        ? '-'
                        : ''}
                    {formatMoney(transaction.amountMinorUnits, transaction.currency)}
                  </strong>
                  <Link className="ledger-detail-link" href={`/transactions/${transaction.id}`}>
                    Details ›
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
        {total > 0 && (
          <div className="transaction-pagination">
            <span>
              Showing {Math.min((page - 1) * 25 + 1, total)}–{Math.min(page * 25, total)} of {total}
            </span>
            <div>
              <button
                type="button"
                className="filter-button"
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
              >
                Previous
              </button>
              <span>
                Page {page} of {pageCount}
              </span>
              <button
                type="button"
                className="filter-button"
                disabled={page >= pageCount}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      <TransactionQuickViewModal
        transactionId={quickViewTxId}
        onClose={() => setQuickViewTxId(null)}
      />

      <ScrollToTopButton />
    </div>
  );
}
