const THEME_STORAGE_KEY = "translatia:theme";

const THEME_LABEL = {
  light: "Ativar tema escuro",
  dark: "Ativar tema claro",
};

const themeButton = document.querySelector("#b-alt-theme");

function getTheme() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function persistTheme(theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (error) {
    console.warn(error);
  }

  chrome.storage?.local?.set({ theme })?.catch((error) => {
    console.warn(error);
  });
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;

  themeButton.setAttribute("aria-label", THEME_LABEL[theme]);
  themeButton.setAttribute("aria-pressed", String(theme === "dark"));
}

applyTheme(getTheme());

themeButton.addEventListener("click", () => {
  const nextTheme = getTheme() === "dark" ? "light" : "dark";

  applyTheme(nextTheme);
  persistTheme(nextTheme);
});
