import "@fontsource-variable/bricolage-grotesque/wght.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { detectLang, dictionary, I18nProvider } from "./i18n";
import { ErrorScreen } from "./components/ErrorScreen";
import "./style.css";

const lang = detectLang();
document.documentElement.lang = lang;

if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider value={dictionary(lang)}>
      <ErrorScreen lang={lang}>
        <App />
      </ErrorScreen>
    </I18nProvider>
  </StrictMode>,
);
