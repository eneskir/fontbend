// Runs before the first paint, so the loading screen in index.html already wears the saved colours
// and speaks the interface language. The same rules live in ui/theme.ts and i18n.ts; boot.test.ts
// holds the two to the same answers.
(() => {
  const root = document.documentElement;
  const saved = (key) => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const theme = saved("fontbend.theme");
  const light = theme === "light" || (theme === "system" && matchMedia("(prefers-color-scheme: light)").matches);
  root.dataset.theme = light ? "light" : "dark";
  document.querySelector("meta[name=theme-color]").content = light ? "#EEEDE8" : "#282826";
  const canvas = saved("fontbend.canvas");
  if (canvas === "light" || canvas === "dark") root.dataset.canvas = canvas;
  const langs = ["en", "tr", "id", "de", "es", "fr", "it", "pt", "ru", "ja", "ko", "zh"];
  const known = (code) => langs.find((l) => l === code.toLowerCase().split("-")[0]);
  const chosen = new URLSearchParams(location.search).get("lang") ?? saved("fontbend.lang");
  root.lang = (chosen && known(chosen)) || (navigator.languages ?? [navigator.language]).map(known).find((l) => l) || "en";
})();
