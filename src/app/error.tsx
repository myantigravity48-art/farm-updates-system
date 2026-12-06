"use client";

import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col justify-center px-6 py-16">
      <h1 className="font-display text-4xl font-light tracking-tight">Something went wrong</h1>
      <p className="mt-3 text-muted">This page did not load. Try again, or go back to the dashboard.</p>
      <div className="mt-8 flex flex-col gap-2 min-[480px]:flex-row">
        <button type="button" className={buttonClass("primary")} onClick={reset}>
          Try again
        </button>
        <Link href="/" className={buttonClass("secondary")}>
          Go to dashboard
        </Link>
      </div>
    </main>
  );
}
