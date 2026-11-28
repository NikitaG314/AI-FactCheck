"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { UI_TEXT, type UiLang } from "@/lib/i18n";

export function DeleteCheckButton({
  slug,
  lang = "en",
}: {
  slug: string;
  lang?: UiLang;
}) {
  const t = UI_TEXT[lang];
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete(): Promise<void> {
    if (!window.confirm(t.deleteConfirm)) {
      return;
    }

    setDeleting(true);
    setError(null);

    try {
      const response = await fetch(`/api/c/${slug}`, { method: "DELETE" });
      if (!response.ok) {
        setError(t.deleteError);
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError(t.deleteError);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <button
        className="inline-flex items-center gap-2 rounded-full border border-rose-300 bg-white px-4 py-1.5 text-sm font-medium text-rose-700 transition-all duration-200 ease-fluid hover:bg-rose-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        disabled={deleting}
        onClick={handleDelete}
        type="button"
      >
        {deleting ? (
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        ) : (
          <Trash2 aria-hidden="true" className="h-4 w-4" />
        )}
        {t.deleteLabel}
      </button>
      {error && (
        <p className="mt-1 text-xs text-rose-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
