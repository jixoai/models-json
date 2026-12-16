(function () {
  try {
    var stored = localStorage.getItem("models-json.site-v2.theme");
    var theme = stored === "light" || stored === "dark"
      ? stored
      : window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
  } catch (error) {
    /* localStorage can be unavailable; the app applies the theme on mount. */
  }
})();
