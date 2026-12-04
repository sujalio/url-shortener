import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import Navbar from "./components/Navbar.jsx";
import Analytics from "./pages/Analytics.jsx";
import ExpiredLink from "./pages/ExpiredLink.jsx";
import Shortener from "./pages/Shortener.jsx";

function readTheme() {
  try {
    return localStorage.getItem("url-shortener-theme") === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export default function App() {
  const [theme, setTheme] = useState(readTheme);

  useEffect(() => {
    try {
      localStorage.setItem("url-shortener-theme", theme);
    } catch {
      // The app remains usable when storage is unavailable.
    }
  }, [theme]);

  return (
    <BrowserRouter>
      <div className={theme === "dark" ? "dark" : ""}>
        <div className="min-h-screen bg-[#f7f9fc] text-slate-900 antialiased transition-colors dark:bg-[#10141d] dark:text-slate-100">
          <Navbar theme={theme} onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")} />
          <Routes>
            <Route path="/" element={<Shortener />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/expired/:shortCode" element={<ExpiredLink />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </BrowserRouter>
  );
}
