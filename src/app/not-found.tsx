import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="management-page" style={{ maxWidth: 560, margin: '80px auto', padding: 24 }}>
      <section className="empty-state panel">
        <strong>Page not found</strong>
        <p>The page or record you requested could not be found.</p>
        <Link className="primary-button" href="/" style={{ marginTop: 12 }}>
          Return to overview
        </Link>
      </section>
    </main>
  );
}
