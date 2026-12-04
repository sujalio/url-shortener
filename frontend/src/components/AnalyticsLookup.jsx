import { AlertCircle, Loader2, Search } from "lucide-react";

export default function AnalyticsLookup({ value, onChange, onSubmit, loading, error }) {
  return (
    <form
      onSubmit={onSubmit}
      className="w-full rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-4.5 dark:border-slate-800 dark:bg-[#171d29]"
    >
      <label htmlFor="analytics-lookup" className="mb-2 block text-[11px] font-medium text-slate-800 dark:text-slate-200">
        Short code or shortened URL
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            id="analytics-lookup"
            type="text"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="Enter a short code or paste a shortened URL"
            autoComplete="url"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "analytics-error" : undefined}
            className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[11px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-[#111722] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/15"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-[10px] font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-70 sm:min-w-[94px]"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : null}
          {loading ? "Loading" : "View analytics"}
        </button>
      </div>
      {error && (
        <p id="analytics-error" role="alert" className="mt-3 flex items-start gap-2 text-xs text-rose-600 dark:text-rose-300">
          <AlertCircle size={14} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </form>
  );
}
