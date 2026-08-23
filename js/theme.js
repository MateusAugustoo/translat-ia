(function () {
  var STORAGE_KEY = "translatia:theme";
  var theme = "light";

  try {
    var saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      theme = saved;
    }
  } catch (_) {}

  document.documentElement.dataset.theme = theme;
})();
