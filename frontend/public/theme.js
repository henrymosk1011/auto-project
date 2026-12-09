// Apply the saved theme before the app paints, so dark mode does not flash white.
(function () {
  try {
    var saved = localStorage.getItem("bd-theme");
    var dark = saved === "dark" || (saved !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  } catch (e) {
    /* storage blocked: stay light */
  }
})();
