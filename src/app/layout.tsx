import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "factcheck-ai",
  description: "AI-powered claim verification with cited evidence",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased">
        <div className="flex min-h-screen flex-col">
          <header className="border-b border-slate-200 bg-white">
            <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-3">
              <Link
                className="text-base font-bold tracking-tight text-slate-900"
                href="/"
              >
                factcheck-ai
              </Link>
              <nav aria-label="Main" className="flex items-center gap-4 text-sm">
                <Link
                  className="text-slate-600 hover:text-slate-900"
                  href="/"
                >
                  Check a claim
                </Link>
                <Link
                  className="text-slate-600 hover:text-slate-900"
                  href="/how-it-works"
                >
                  How it works
                </Link>
              </nav>
            </div>
          </header>

          <div className="flex-1">{children}</div>

          <footer className="border-t border-slate-200 bg-white">
            <div className="mx-auto w-full max-w-3xl px-4 py-6 text-xs leading-relaxed text-slate-500">
              <p>
                Automated analysis, not a substitute for professional
                fact-checking. Results are limited to the retrieved sources
                shown with each check.
              </p>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
