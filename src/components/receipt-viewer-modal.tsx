'use client';

import { useEffect } from 'react';
import { DashboardIcon } from './dashboard-icon';
import type { TransactionReceiptRecord } from '@/features/finance/types';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ReceiptViewerModal({
  receipt,
  transactionId,
  onClose,
}: {
  receipt: TransactionReceiptRecord | null;
  transactionId: string;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!receipt) return;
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
  }, [receipt, onClose]);

  if (!receipt) return null;

  const viewUrl = `/api/transactions/${transactionId}/receipts/${receipt.id}`;
  const downloadUrl = `${viewUrl}?download=true`;
  const isPdf = receipt.contentType === 'application/pdf';

  return (
    <div
      className="receipt-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="receipt-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Receipt preview: ${receipt.fileName}`}
      >
        <div className="receipt-modal-head">
          <div className="receipt-modal-title">
            <strong>{receipt.fileName}</strong>
            <small>
              {isPdf ? 'PDF document' : receipt.contentType.replace('image/', '').toUpperCase()} ·{' '}
              {formatBytes(receipt.sizeBytes)}
            </small>
          </div>
          <div className="receipt-modal-actions">
            <a className="filter-button receipt-download-link" href={downloadUrl}>
              <DashboardIcon name="download" size={14} />
              Download
            </a>
            <button
              type="button"
              className="confirm-dialog-close"
              aria-label="Close receipt viewer"
              onClick={onClose}
            >
              <DashboardIcon name="close" size={16} />
            </button>
          </div>
        </div>
        <div className="receipt-modal-body">
          {isPdf ? (
            <iframe className="receipt-pdf-frame" src={viewUrl} title={receipt.fileName} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="receipt-image-preview" src={viewUrl} alt={receipt.fileName} />
          )}
        </div>
      </div>
    </div>
  );
}
