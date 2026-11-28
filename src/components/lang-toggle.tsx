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
      className="inline-flex rounded-full border border-stone-200 bg-stone-100/90 p-0.5 font-mono-code text-[11px] font-medium"
      role="group"
    >
      {(["en", "ru"] as const).map((code) => (
        <button
          aria-pressed={lang === code}
          className={`rounded-full px-2.5 py-1 uppercase transition-all duration-200 ease-fluid active:scale-[0.96] ${
            lang === code
              ? "bg-white text-stone-950 shadow-[0_1px_2px_rgba(20,22,25,0.08)]"
              : "text-stone-500 hover:text-stone-900"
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
