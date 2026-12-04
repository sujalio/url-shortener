import { useState } from "react";
import UrlForm from "../components/UrlForm.jsx";
import UrlResult from "../components/UrlResult.jsx";

export default function Shortener() {
  const [result, setResult] = useState(null);

  return (
    <main className="px-4 pb-16 pt-8 sm:pt-9">
      <div className="mx-auto max-w-[520px] text-center">
        <h1 className="text-[27px] font-semibold leading-tight tracking-[-0.045em] text-slate-950 sm:text-[30px] dark:text-white">
          Short links. Clear insights.
        </h1>
        <p className="mt-2 text-[11px] leading-5 text-slate-500 sm:text-xs dark:text-slate-400">
          Create clean, shareable short URLs and understand how they perform.
        </p>
      </div>

      <div className="mx-auto mt-6 w-full max-w-[472px]">
        {result
          ? <UrlResult result={result} onCreateAnother={() => setResult(null)} />
          : <UrlForm onSuccess={setResult} />}
      </div>
    </main>
  );
}
