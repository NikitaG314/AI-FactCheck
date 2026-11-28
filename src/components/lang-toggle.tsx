"use client";

import { useRouter } from "next/navigation";
import { LANG_COOKIE, type UiLang } from "@/lib/i18n";

function setLangCookie(next: UiLang): void {
  document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
}

export function LangToggle({ lang }: { lang: UiLang }) {
  const router = useRouter();

  function switchLang(next: UiLang): void {
    if (next === lang) return;
    setLangCookie(next);
    router.refresh();
  }

  return (
    <div
      aria-label="Interface language"
      className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold"
      role="group"
    >
      {(["en", "ru"] as const).map((code) => (
        <button
          aria-pressed={lang === code}
          className={`rounded px-2 py-0.5 uppercase transition ${
            lang === code
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
          key={code}
          onClick={() => switchLang(code)}
          type="button"
        >
          {code}
        </button>
      ))}
    </div>
  );
}
