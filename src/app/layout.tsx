import type { Metadata } from "next";
import { JetBrains_Mono, Newsreader, Plus_Jakarta_Sans } from "next/font/google";
import Link from "next/link";
import { LangToggle } from "@/components/lang-toggle";
import { UI_TEXT } from "@/lib/i18n";
import { getUiLang } from "@/lib/i18n-server";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin", "cyrillic-ext"],
  variable: "--font-sans",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-serif",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "cyrillic"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Verity — Evidence-Backed Claim Verification",
  description: "Deterministic, citation-verified claim analysis powered by web evidence.",
};

function BrandMark() {
  return (
    <svg
      aria-hidden="true"
      className="h-6 w-6 shrink-0 text-stone-900"
      fill="none"
      viewBox="0 0 24 24"
    >
      <rect
        className="fill-stone-900"
        height="20"
        rx="6"
        width="20"
        x="2"
        y="2"
      />
      <path
        d="M7.5 12.25L10.5 15.25L16.75 8.75"
        stroke="#FAF9F5"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const lang = await getUiLang();
  const t = UI_TEXT[lang];

  return (
    <html
      className={`${plusJakarta.variable} ${newsreader.variable} ${jetbrainsMono.variable}`}
      lang={lang}
    >
      <body className="min-h-screen antialiased selection:bg-blue-100 selection:text-blue-950">
        <div className="flex min-h-screen flex-col">
          <div className="sticky top-4 z-40 mx-auto w-full max-w-4xl px-4">
            <header className="flex items-center justify-between rounded-full border border-stone-200/90 bg-white/85 px-4 py-2.5 shadow-[0_4px_20px_rgba(20,22,25,0.05)] backdrop-blur-md">
              <Link
                className="group flex items-center gap-2.5 text-stone-900"
                href="/"
              >
                <BrandMark />
                <span className="font-display text-xl font-semibold tracking-tight">
                  Verity
                </span>
                <span className="hidden rounded-full border border-stone-200 bg-stone-100 px-2 py-0.5 font-mono-code text-[10px] font-medium uppercase tracking-widest text-stone-500 sm:inline-block">
                  Evidence
                </span>
              </Link>

              <nav aria-label="Main" className="flex items-center gap-1.5 text-sm sm:gap-3">
                <Link
                  className="rounded-full px-3 py-1.5 font-medium text-stone-600 transition-colors duration-200 hover:bg-stone-100 hover:text-stone-950"
                  href="/"
                >
                  {t.navCheck}
                </Link>
                <Link
                  className="rounded-full px-3 py-1.5 font-medium text-stone-600 transition-colors duration-200 hover:bg-stone-100 hover:text-stone-950"
                  href="/how-it-works"
                >
                  {t.navHowItWorks}
                </Link>
                <LangToggle lang={lang} />
              </nav>
            </header>
          </div>

          <div className="flex-1">{children}</div>

          <footer className="mt-12 border-t border-stone-200/80 bg-white/60">
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-2 px-4 py-7 text-xs leading-relaxed text-stone-500 sm:flex-row sm:items-center sm:justify-between">
              <p>{t.footerDisclaimer}</p>
              <span className="shrink-0 font-mono-code text-[11px] text-stone-400">
                Verity · Deterministic Scoring
              </span>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
