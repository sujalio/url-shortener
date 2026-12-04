import { BarChart3, Clock3, Plus } from "lucide-react";
import { Link, useParams } from "react-router";

export default function ExpiredLink() {
  const { shortCode = "" } = useParams();

  return (
    <main className="flex min-h-[calc(100vh-64px)] items-center justify-center px-4 pb-10 pt-6">
      <section className="w-full max-w-[360px] rounded-xl border border-slate-200/90 bg-white px-6 py-6 text-center shadow-[0_2px_8px_rgba(15,23,42,0.04)] sm:px-7 dark:border-slate-800 dark:bg-[#171d29]">
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
          <Clock3 size={18} strokeWidth={1.8} />
        </span>
        <p className="mx-auto mt-3 inline-flex rounded-md bg-slate-100 px-2 py-1 font-mono text-[9px] tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          HTTP 410 Gone
        </p>
        <h1 className="mt-3 text-[19px] font-semibold tracking-[-0.035em] text-slate-950 dark:text-white">
          This link has expired
        </h1>
        <p className="mt-1 text-[10px] leading-[1.6] text-slate-500 dark:text-slate-400">
          This shortened URL has passed its scheduled expiration time and can no longer redirect visitors.
        </p>

        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link
            to="/"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-[10px] font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
          >
            <Plus size={13} />
            Create a new short link
          </Link>
          <Link
            to={"/analytics?code=" + encodeURIComponent(shortCode)}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-[#171d29] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <BarChart3 size={13} />
            View link analytics
          </Link>
        </div>
      </section>
    </main>
  );
}
