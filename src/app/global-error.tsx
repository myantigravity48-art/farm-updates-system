"use client";

import "./globals.css";
import { buttonClass } from "@/components/ui/button";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <main className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col justify-center px-6 py-16">
          <h1 className="font-display text-4xl font-light tracking-tight">Something went wrong</h1>
          <p className="mt-3 text-muted">The app could not load. Try again in a moment.</p>
          <div className="mt-8">
            <button type="button" className={buttonClass()} onClick={reset}>
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
