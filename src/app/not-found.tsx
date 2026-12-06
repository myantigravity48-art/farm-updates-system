import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col justify-center px-6 py-16">
      <p className="text-sm text-muted">404</p>
      <h1 className="mt-2 font-display text-4xl font-light tracking-tight">Page not found</h1>
      <p className="mt-3 text-muted">This page does not exist or has moved.</p>
      <div className="mt-8">
        <Link href="/" className={buttonClass("primary")}>
          Go to dashboard
        </Link>
      </div>
    </main>
  );
}
