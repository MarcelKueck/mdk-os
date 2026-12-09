import Link from "next/link";
import "./globals.css";

/** Requests outside a locale, e.g. /xyz. Locale-aware 404s live in [locale]/not-found.tsx. */
export default function RootNotFound() {
  return (
    <html lang="de">
      <body className="bg-bg-primary text-text-primary antialiased">
        <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
          <p className="mono-label text-accent">Error 404</p>
          <h1 className="text-3xl font-semibold">Seite nicht gefunden.</h1>
          <Link
            href="/"
            className="inline-flex h-10 items-center justify-center rounded-full bg-button-bg px-5 text-sm font-semibold text-button-text"
          >
            MDK OS
          </Link>
        </main>
      </body>
    </html>
  );
}
