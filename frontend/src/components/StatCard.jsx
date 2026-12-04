export default function StatCard({ icon: Icon, label, value, note }) {
  return (
    <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-[#171d29]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
          <p className="mt-2 text-3xl font-semibold tracking-[-0.04em] text-slate-900 dark:text-white">{value}</p>
          {note && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{note}</p>}
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300">
          <Icon size={17} strokeWidth={1.8} />
        </span>
      </div>
    </section>
  );
}
