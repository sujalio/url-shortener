import { useState } from "react";
import { Check, Clock3, Copy, ExternalLink, Link2 } from "lucide-react";
import { Link } from "react-router";
import { extractShortCode } from "../services/api.js";

function fallbackCopy(text) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) {
    throw new Error("Copy is unavailable in this browser.");
  }
}

function formatExpiration(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

export default function UrlResult({ result, onCreateAnother }) {
  const [copyState, setCopyState] = useState("idle");
  const shortCode = extractShortCode(result.shortuRL);

  async function handleCopy() {
    try {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(result.shortuRL);
        } catch {
          fallbackCopy(result.shortuRL);
        }
      } else {
        fallbackCopy(result.shortuRL);
      }
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1800);
    } catch {
      setCopyState("failed");
      window.setTimeout(() => setCopyState("idle"), 2200);
    }
  }

  return (
    <section aria-live="polite" className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_2px_8px_rgba(15,23,42,0.035)] sm:p-[22px] dark:border-slate-800 dark:bg-[#171d29]">
      <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-50 dark:bg-indigo-400/15">
          <Check size={15} strokeWidth={2.2} />
        </span>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Your short link is ready</h2>
      </div>

      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-[#111722]">
        <p className="mb-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">Short URL</p>
        <a
          href={result.shortuRL}
          target="_blank"
          rel="noreferrer"
          className="break-all text-sm font-semibold text-indigo-700 underline decoration-indigo-200 underline-offset-4 hover:text-indigo-800 dark:text-indigo-300 dark:decoration-indigo-800 dark:hover:text-indigo-200"
        >
          {result.shortuRL}
        </a>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-[#171d29] dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {copyState === "copied" ? <Check size={14} /> : <Copy size={14} />}
          {copyState === "copied" ? "Copied" : "Copy"}
        </button>
        <a
          href={result.shortuRL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-[#171d29] dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ExternalLink size={14} />
          Open short URL
        </a>
        <Link
          to={"/analytics?code=" + encodeURIComponent(shortCode)}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-[11px] font-semibold text-white transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
        >
          <Link2 size={14} />
          View analytics
        </Link>
      </div>

      {copyState === "failed" && (
        <p role="status" className="mt-2 text-[11px] text-rose-600 dark:text-rose-300">
          Your browser could not copy the link. Select and copy it from above.
        </p>
      )}
      {result.expiresAt && (
        <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <Clock3 size={13} />
          Expires {formatExpiration(result.expiresAt)}
        </p>
      )}

      <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
        <button
          type="button"
          onClick={onCreateAnother}
          className="text-[11px] font-medium text-indigo-700 underline decoration-indigo-200 underline-offset-4 hover:text-indigo-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-indigo-300 dark:decoration-indigo-800 dark:hover:text-indigo-200"
        >
          Create another short link
        </button>
      </div>
    </section>
  );
}
