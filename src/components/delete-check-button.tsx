"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";

export function DeleteCheckButton({ slug }: { slug: string }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete(): Promise<void> {
    if (
      !window.confirm(
        "Delete this stored check? The permalink and exports will stop working.",
      )
    ) {
      return;
    }

    setDeleting(true);
    setError(null);

    try {
      const response = await fetch(`/api/c/${slug}`, { method: "DELETE" });
      if (!response.ok) {
        setError("The check could not be deleted.");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("The check could not be deleted.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <button
        className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm font-medium text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={deleting}
        onClick={handleDelete}
        type="button"
      >
        {deleting ? (
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        ) : (
          <Trash2 aria-hidden="true" className="h-4 w-4" />
        )}
        Delete
      </button>
      {error && (
        <p className="mt-1 text-xs text-rose-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
