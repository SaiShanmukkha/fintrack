'use client';

import Link from 'next/link';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="management-page" style={{ maxWidth: 560, margin: '80px auto', padding: 24 }}>
      <section className="empty-state panel" role="alert">
        <strong>Something went wrong</strong>
        <p>
          An unexpected error interrupted this page. Your saved financial records are unaffected.
        </p>
        <div className="entity-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" onClick={() => reset()}>
            Try again
          </button>
          <Link className="filter-button" href="/">
            Return to overview
          </Link>
        </div>
      </section>
    </main>
  );
}
