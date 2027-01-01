'use client';

import { useEffect, useMemo, useState } from 'react';
import { DashboardIcon } from './dashboard-icon';
import type { AccountMonthStatementRecord } from '@/features/finance/types';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  return rows;
}

function fileTypeLabel(contentType: string): string {
  if (contentType === 'application/pdf') return 'PDF statement';
  if (contentType === 'text/csv') return 'CSV statement';
  if (contentType === 'text/plain') return 'Text statement';
  return contentType.replace('image/', '').toUpperCase();
}

export function StatementViewerModal({
  statement,
  canManage,
  onClose,
  onDelete,
}: {
  statement: AccountMonthStatementRecord | null;
  canManage: boolean;
  onClose: () => void;
  onDelete?: (statement: AccountMonthStatementRecord) => Promise<void>;
}) {
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textError, setTextError] = useState('');
  const [isLoadingText, setIsLoadingText] = useState(false);
  const [csvQuery, setCsvQuery] = useState('');
  const [imageZoomed, setImageZoomed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const isPdf = statement?.contentType === 'application/pdf';
  const isCsv = statement?.contentType === 'text/csv';
  const isText = statement?.contentType === 'text/plain';
  const isImage = Boolean(statement?.contentType.startsWith('image/'));
  const viewUrl = statement ? `/api/timeline/statements/${statement.id}` : '';
  const downloadUrl = viewUrl ? `${viewUrl}?download=true` : '';

  useEffect(() => {
    if (!statement) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [statement, onClose]);

  useEffect(() => {
    if (!statement || (!isCsv && !isText)) return;
    const controller = new AbortController();
    let active = true;

    async function loadText() {
      setIsLoadingText(true);
      setTextError('');
      setTextContent(null);
      setCsvQuery('');
      try {
        const res = await fetch(viewUrl, { cache: 'no-store', signal: controller.signal });
        if (!res.ok) throw new Error('Could not load statement content.');
        const body = await res.text();
        if (active) setTextContent(body);
      } catch (err) {
        if (active && !controller.signal.aborted) {
          setTextError(err instanceof Error ? err.message : 'Could not load statement content.');
        }
      } finally {
        if (active) setIsLoadingText(false);
      }
    }

    void loadText();
    return () => {
      active = false;
      controller.abort();
    };
  }, [statement, isCsv, isText, viewUrl]);

  const parsedCsv = useMemo(() => {
    if (!isCsv || !textContent) return null;
    const rows = parseCsvRows(textContent);
    if (rows.length === 0) return { headers: [] as string[], body: [] as string[][] };
    const [headers, ...body] = rows;
    return { headers, body };
  }, [isCsv, textContent]);

  const filteredCsvRows = useMemo(() => {
    if (!parsedCsv) return [];
    const q = csvQuery.trim().toLowerCase();
    if (!q) return parsedCsv.body;
    return parsedCsv.body.filter((row) => row.some((cell) => cell.toLowerCase().includes(q)));
  }, [parsedCsv, csvQuery]);

  if (!statement) return null;

  async function handleDelete() {
    if (!statement || !onDelete) return;
    setIsDeleting(true);
    try {
      await onDelete(statement);
      setConfirmDelete(false);
      onClose();
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div
      className="receipt-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="receipt-modal statement-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Statement preview: ${statement.fileName}`}
      >
        <div className="receipt-modal-head">
          <div className="receipt-modal-title">
            <strong>{statement.fileName}</strong>
            <small>
              {fileTypeLabel(statement.contentType)} · {formatBytes(statement.sizeBytes)} ·{' '}
              {statement.yearMonth}
            </small>
          </div>
          <div className="receipt-modal-actions">
            {isImage && (
              <button
                type="button"
                className="filter-button"
                onClick={() => setImageZoomed((z) => !z)}
              >
                {imageZoomed ? 'Fit to window' : 'Zoom 100%'}
              </button>
            )}
            {isPdf && (
              <a
                className="filter-button receipt-download-link"
                href={viewUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open tab
              </a>
            )}
            <a className="filter-button receipt-download-link" href={downloadUrl}>
              <DashboardIcon name="download" size={14} />
              Download
            </a>
            {canManage && onDelete && !confirmDelete && (
              <button
                type="button"
                className="filter-button detail-action-danger"
                onClick={() => setConfirmDelete(true)}
                disabled={isDeleting}
              >
                <DashboardIcon name="trash" size={14} />
                Remove
              </button>
            )}
            {confirmDelete && (
              <button
                type="button"
                className="primary-button"
                onClick={() => void handleDelete()}
                disabled={isDeleting}
              >
                {isDeleting ? 'Removing…' : 'Confirm remove'}
              </button>
            )}
            <button
              type="button"
              className="confirm-dialog-close"
              aria-label="Close statement viewer"
              onClick={onClose}
            >
              <DashboardIcon name="close" size={16} />
            </button>
          </div>
        </div>

        <div className="receipt-modal-body statement-modal-body">
          {isPdf && (
            <iframe className="receipt-pdf-frame" src={viewUrl} title={statement.fileName} />
          )}

          {isImage && (
            <div className={`statement-image-stage ${imageZoomed ? 'is-zoomed' : ''}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className={imageZoomed ? 'statement-image-full' : 'receipt-image-preview'}
                src={viewUrl}
                alt={statement.fileName}
              />
            </div>
          )}

          {isCsv && (
            <div className="csv-viewer">
              <div className="csv-viewer-toolbar">
                <input
                  type="search"
                  className="csv-viewer-search"
                  placeholder="Search rows in this CSV statement…"
                  value={csvQuery}
                  onChange={(event) => setCsvQuery(event.target.value)}
                  aria-label="Search CSV rows"
                />
                {parsedCsv && (
                  <span className="csv-viewer-count">
                    Showing {filteredCsvRows.length} of {parsedCsv.body.length} row
                    {parsedCsv.body.length === 1 ? '' : 's'}
                  </span>
                )}
              </div>
              {isLoadingText ? (
                <div className="tx-modal-loading">Loading CSV statement…</div>
              ) : textError ? (
                <p className="form-alert error-alert" role="alert">
                  {textError}
                </p>
              ) : parsedCsv && parsedCsv.headers.length > 0 ? (
                <div className="csv-viewer-table-wrap">
                  <table className="csv-viewer-table">
                    <thead>
                      <tr>
                        {parsedCsv.headers.map((header, idx) => (
                          <th key={`${header}-${idx}`}>{header || `Col ${idx + 1}`}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCsvRows.slice(0, 500).map((row, rIdx) => (
                        <tr key={rIdx}>
                          {parsedCsv.headers.map((_, cIdx) => (
                            <td key={cIdx}>{row[cIdx] ?? ''}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filteredCsvRows.length > 500 && (
                    <p className="field-hint" style={{ padding: '8px 12px' }}>
                      Showing first 500 matching rows. Download the file to view all{' '}
                      {filteredCsvRows.length} rows.
                    </p>
                  )}
                </div>
              ) : (
                <div className="tx-modal-loading">This CSV file has no rows.</div>
              )}
            </div>
          )}

          {isText && (
            <div className="text-viewer">
              {isLoadingText ? (
                <div className="tx-modal-loading">Loading text statement…</div>
              ) : textError ? (
                <p className="form-alert error-alert" role="alert">
                  {textError}
                </p>
              ) : (
                <pre className="text-viewer-pre">{textContent ?? ''}</pre>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
