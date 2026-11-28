import type { Metadata } from "next";
import Link from "next/link";
import { LangToggle } from "@/components/lang-toggle";
import { UI_TEXT } from "@/lib/i18n";
import { getUiLang } from "@/lib/i18n-server";
import "./globals.css";

export const metadata: Metadata = {
  title: "factcheck-ai",
  description: "AI-powered claim verification with cited evidence",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const lang = await getUiLang();
  const t = UI_TEXT[lang];

  return (
    <html lang={lang}>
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
                  {t.navCheck}
                </Link>
                <Link
                  className="text-slate-600 hover:text-slate-900"
                  href="/how-it-works"
                >
                  {t.navHowItWorks}
                </Link>
                <LangToggle lang={lang} />
              </nav>
            </div>
          </header>

          <div className="flex-1">{children}</div>

          <footer className="border-t border-slate-200 bg-white">
            <div className="mx-auto w-full max-w-3xl px-4 py-6 text-xs leading-relaxed text-slate-500">
              <p>{t.footerDisclaimer}</p>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
