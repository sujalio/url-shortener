import { Link2 } from "lucide-react";
import { Link, NavLink } from "react-router";
import ThemeToggle from "./ThemeToggle.jsx";

function navClass(isActive) {
  const base = "rounded-lg px-2.5 py-2 text-[11px] font-medium transition sm:px-3 sm:text-xs ";
  return base + (isActive
    ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-200"
    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white");
}

export default function Navbar({ theme, onToggleTheme }) {
  return (
    <header className="h-16 border-b border-slate-100 bg-white/95 dark:border-slate-800 dark:bg-[#151a24]">
      <div className="mx-auto flex h-full max-w-[600px] items-center justify-between px-4 sm:px-6">
        <Link to="/" className="flex min-w-0 shrink-0 items-center gap-2.5 text-slate-950 dark:text-white">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300">
            <Link2 size={15} strokeWidth={2} />
          </span>
          <span className="truncate text-[12px] font-semibold tracking-[-0.02em] sm:text-[13px]">URL Shortener</span>
        </Link>

        <div className="flex items-center gap-1 sm:gap-2">
          <nav aria-label="Main navigation" className="flex items-center gap-0.5">
            <NavLink to="/" end className={({ isActive }) => navClass(isActive)}>Shorten</NavLink>
            <NavLink to="/analytics" className={({ isActive }) => navClass(isActive)}>Analytics</NavLink>
          </nav>
          <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-700 sm:mx-1" />
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
      </div>
    </header>
  );
}
