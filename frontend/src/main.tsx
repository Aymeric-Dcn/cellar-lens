import "@fontsource-variable/bricolage-grotesque/wght.css";
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { detectLang, dictionary, I18nProvider, type Lang } from "./i18n";
import { ErrorScreen } from "./components/ErrorScreen";
import "./style.css";

if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");

function Root() {
  const [lang, setLang] = useState(detectLang);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const change = (next: Lang) => {
    setLang(next);
    try {
      localStorage.setItem("lang", next);
    } catch {
      // Private browsing: the choice lasts until the page closes.
    }
  };
  const value = useMemo(() => dictionary(lang), [lang]);
  return (
    <I18nProvider value={value}>
      <ErrorScreen lang={lang}>
        <App onLang={change} />
      </ErrorScreen>
    </I18nProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
