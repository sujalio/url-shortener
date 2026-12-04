import { useState } from "react";
import { AlertCircle, ChevronDown, Clock3, Loader2 } from "lucide-react";
import { createShortUrl } from "../services/api.js";

function asLocalDateTime(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function UrlForm({ onSuccess }) {
  const [originalUrl, setOriginalUrl] = useState("");
  const [expirationOpen, setExpirationOpen] = useState(false);
  const [expiresAtInput, setExpiresAtInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    const normalizedUrl = originalUrl.trim();
    if (!normalizedUrl) {
      setError("Enter a destination URL to shorten.");
      return;
    }
    if (normalizedUrl.length > 2048) {
      setError("Destination URLs must be 2,048 characters or fewer.");
      return;
    }

    try {
      const parsed = new URL(normalizedUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        setError("Use a destination that starts with http:// or https://.");
        return;
      }
    } catch {
      setError("Enter a valid web address starting with http:// or https://.");
      return;
    }

    let expiresAt;
    if (expiresAtInput) {
      const parsedExpiration = new Date(expiresAtInput);
      if (Number.isNaN(parsedExpiration.getTime())) {
        setError("Choose a valid expiration date and time.");
        return;
      }
      if (parsedExpiration.getTime() <= Date.now()) {
        setError("Expiration must be set to a future date and time.");
        return;
      }
      expiresAt = parsedExpiration.toISOString();
    }

    setSubmitting(true);
    try {
      const result = await createShortUrl({ originalUrl: normalizedUrl, expiresAt });
      onSuccess(result);
    } catch (requestError) {
      setError(requestError.message || "The short link could not be created. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_2px_8px_rgba(15,23,42,0.035)] sm:p-[22px] dark:border-slate-800 dark:bg-[#171d29]"
    >
      <label htmlFor="destination-url" className="mb-1.5 block text-[11px] font-medium text-slate-800 dark:text-slate-200">
        Destination URL
      </label>
      <input
        id="destination-url"
        type="url"
        inputMode="url"
        autoComplete="url"
        value={originalUrl}
        onChange={(event) => {
          setOriginalUrl(event.target.value);
          if (error) setError("");
        }}
        placeholder="Paste your long URL here..."
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "url-form-error destination-help" : "destination-help"}
        className="h-[30px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-[#111722] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/15"
      />
      <p id="destination-help" className="mt-1.5 text-[10px] leading-4 text-slate-500 dark:text-slate-400">
        Enter a full web address starting with http:// or https://.
      </p>

      <div className="mt-4 border-t border-slate-100 pt-3.5 dark:border-slate-800">
        <button
          type="button"
          aria-expanded={expirationOpen}
          aria-controls="expiration-panel"
          onClick={() => setExpirationOpen(!expirationOpen)}
          className="flex min-h-6 w-full items-center justify-between text-left text-[11px] font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-200"
        >
          <span className="flex items-center gap-2">
            <Clock3 size={14} className="text-slate-500 dark:text-slate-400" />
            <span>Set expiration</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              Optional
            </span>
          </span>
          <ChevronDown size={14} className={"text-slate-500 transition-transform dark:text-slate-400 " + (expirationOpen ? "rotate-180" : "")} />
        </button>

        {expirationOpen && (
          <div id="expiration-panel" className="mt-3">
            <label htmlFor="expires-at" className="mb-1.5 block text-[11px] font-medium text-slate-800 dark:text-slate-200">
              Expiration date and time
            </label>
            <input
              id="expires-at"
              type="datetime-local"
              min={asLocalDateTime(new Date())}
              value={expiresAtInput}
              onChange={(event) => {
                setExpiresAtInput(event.target.value);
                if (error) setError("");
              }}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-[#111722] dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:ring-indigo-400/15"
            />
            <p className="mt-1.5 text-[10px] leading-4 text-slate-500 dark:text-slate-400">
              The time uses your local timezone and is sent to the service as an ISO timestamp.
            </p>
          </div>
        )}
      </div>

      {error && (
        <p id="url-form-error" role="alert" className="mt-3 flex items-start gap-2 text-xs leading-5 text-rose-600 dark:text-rose-300">
          <AlertCircle size={14} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}

      <div className="mt-4 flex justify-end">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-[30px] min-w-[86px] items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-[10px] font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {submitting && <Loader2 size={14} className="animate-spin" />}
          {submitting ? "Shortening..." : "Shorten URL"}
        </button>
      </div>
    </form>
  );
}
