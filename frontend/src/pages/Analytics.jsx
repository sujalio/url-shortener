import { useEffect, useState } from "react";
import { BarChart3, CalendarDays, MousePointer2 } from "lucide-react";
import { useSearchParams } from "react-router";
import AnalyticsChart from "../components/AnalyticsChart.jsx";
import AnalyticsLookup from "../components/AnalyticsLookup.jsx";
import StatCard from "../components/StatCard.jsx";
import { extractShortCode, getAnalytics } from "../services/api.js";

function EmptyState() {
  return (
    <section className="mt-5 flex min-h-[130px] flex-col items-center justify-center rounded-xl border border-slate-200/90 bg-white px-5 py-6 text-center shadow-[0_1px_2px_rgba(15,23,42,0.025)] dark:border-slate-800 dark:bg-[#171d29]">
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300">
        <BarChart3 size={17} strokeWidth={1.7} />
      </span>
      <h2 className="mt-2 text-[11px] font-semibold text-slate-900 dark:text-white">Look up any short link</h2>
      <p className="mt-1 max-w-[340px] text-[10px] leading-4 text-slate-500 dark:text-slate-400">
        Enter a short code or paste a full shortened URL above to view total redirects, 7-day rolling activity, and daily click counts.
      </p>
    </section>
  );
}

function AnalyticsResult({ data }) {
  const hasDailyActivity = data.dailyClicks.length > 0;

  return (
    <div className="mx-auto mt-5 w-full max-w-3xl" aria-live="polite">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">Analytics for</p>
          <h2 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">{data.shortCode}</h2>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] text-slate-500 dark:border-slate-700 dark:bg-[#171d29] dark:text-slate-400">
          Daily counts use UTC dates
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard icon={MousePointer2} label="Total clicks" value={data.totalClicks.toLocaleString()} note="All recorded redirects" />
        <StatCard icon={CalendarDays} label="Clicks in last 7 days" value={data.clicksLast7Days.toLocaleString()} note="Rolling 168-hour window" />
      </div>

      <section className="mt-3 rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-5 dark:border-slate-800 dark:bg-[#171d29]">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300">
            <BarChart3 size={16} />
          </span>
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Daily click activity</h3>
            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">Counts returned by the Analytics API</p>
          </div>
        </div>
        {hasDailyActivity
          ? <div className="mt-4"><AnalyticsChart dailyClicks={data.dailyClicks} /></div>
          : (
            <p className="mt-5 rounded-lg bg-slate-50 px-3 py-4 text-center text-xs text-slate-500 dark:bg-[#111722] dark:text-slate-400">
              No daily click activity has been recorded in the last seven days.
            </p>
          )}
      </section>
    </div>
  );
}

export default function Analytics() {
  const [searchParams] = useSearchParams();
  const prefilledCode = searchParams.get("code") || "";
  const [input, setInput] = useState(prefilledCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState(null);

  useEffect(() => {
    if (prefilledCode) {
      setInput(prefilledCode);
      setError("");
      setData(null);
    }
  }, [prefilledCode]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setData(null);

    let shortCode;
    try {
      shortCode = extractShortCode(input);
    } catch (inputError) {
      setError(inputError.message);
      return;
    }

    setInput(shortCode);
    setLoading(true);
    try {
      setData(await getAnalytics(shortCode));
    } catch (requestError) {
      setError(requestError.message || "Analytics are temporarily unavailable. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="px-4 pb-16 pt-8 sm:pt-9">
      <div className="mx-auto max-w-[620px] text-center">
        <h1 className="text-[27px] font-semibold leading-tight tracking-[-0.045em] text-slate-950 sm:text-[30px] dark:text-white">
          Understand your link performance.
        </h1>
        <p className="mt-2 text-[11px] leading-5 text-slate-500 sm:text-xs dark:text-slate-400">
          Track clicks and monitor activity for any shortened URL.
        </p>
      </div>

      <div className="mx-auto mt-6 w-full max-w-[472px]">
        <AnalyticsLookup
          value={input}
          onChange={(value) => {
            setInput(value);
            if (error) setError("");
          }}
          onSubmit={handleSubmit}
          loading={loading}
          error={error}
        />
      </div>

      {data ? <AnalyticsResult data={data} /> : <div className="mx-auto w-full max-w-[472px]"><EmptyState /></div>}
    </main>
  );
}
