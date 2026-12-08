export default function Loading() {
  return (
    <main className="page-loading" aria-label="Loading FinTrack" aria-busy="true">
      <div className="loading-shell-sidebar">
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      <section className="loading-shell-content">
        <div className="skeleton loading-heading" />
        <div className="skeleton-grid">
          <i className="skeleton" />
          <i className="skeleton" />
          <i className="skeleton" />
        </div>
        <div className="skeleton loading-panel" />
      </section>
      <span className="sr-only">Loading page content…</span>
    </main>
  );
}
