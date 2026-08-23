import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "./settings.js";
import { detectPageLanguage } from "./detect-language.js";

const TOAST_DURATION = 2000;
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

const popup = document.querySelector("#popup");
const settingsButton = document.querySelector("#b-open-settings");
const cancelButton = document.querySelector("#b-cancel-settings");
const saveButton = document.querySelector("#b-save-settings");
const toast = document.querySelector("#toast");

let toastTimer = null;

function setView(view) {
  popup.dataset.view = view;

  const isSettings = view === "settings";

  settingsButton.setAttribute("aria-expanded", String(isSettings));
  settingsButton.setAttribute(
    "aria-label",
    isSettings ? "Fechar configuracoes" : "Abrir configuracoes"
  );
}

function showToast() {
  clearTimeout(toastTimer);

  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add("is-visible"));

  toastTimer = setTimeout(() => {
    toast.classList.remove("is-visible");
    toast.addEventListener("transitionend", () => { toast.hidden = true; }, { once: true });
  }, TOAST_DURATION);
}

settingsButton.addEventListener("click", () => {
  setView(popup.dataset.view === "settings" ? "translate" : "settings");
});

const form = {
  targetLang: document.querySelector("#lang-translate"),
  provider: document.querySelector("#provedor-ia"),
  apiKey: document.querySelector("#chave-api"),
  ollamaUrl: document.querySelector("#ollama-url"),
  ollamaModel: document.querySelector("#ollama-model"),
};

const infoTom = document.querySelector("#info-tom");
const infoModelo = document.querySelector("#info-modelo");
const labelModoTraduzido = document.querySelector("#label-modo-traduzido");
const langDetected = document.querySelector("#lang-detected");

let savedSettings = { ...DEFAULT_SETTINGS };

function checkRadio(name, value) {
  const radio = document.querySelector(`input[name="${name}"][value="${value}"]`);
  if (radio) radio.checked = true;
}

function getCheckedRadio(name) {
  return document.querySelector(`input[name="${name}"]:checked`)?.value;
}

function getRadioLabel(name) {
  const radio = document.querySelector(`input[name="${name}"]:checked`);
  return radio ? document.querySelector(`label[for="${radio.id}"]`).textContent.trim() : "";
}

function getSelectLabel(select) {
  return select.options[select.selectedIndex]?.textContent.trim() ?? "";
}

function fillForm(settings) {
  form.targetLang.value = settings.targetLang;
  form.provider.value = settings.provider;
  form.apiKey.value = settings.apiKey;
  form.ollamaUrl.value = settings.ollamaUrl;
  form.ollamaModel.value = settings.ollamaModel;

  checkRadio("tom", settings.tone);
  checkRadio("fonte-ia", settings.source);
}

function readForm() {
  return {
    targetLang: form.targetLang.value,
    tone: getCheckedRadio("tom") ?? DEFAULT_SETTINGS.tone,
    source: getCheckedRadio("fonte-ia") ?? DEFAULT_SETTINGS.source,
    provider: form.provider.value,
    apiKey: form.apiKey.value.trim(),
    ollamaUrl: form.ollamaUrl.value.trim(),
    ollamaModel: form.ollamaModel.value.trim(),
  };
}

function renderTranslateView() {
  labelModoTraduzido.textContent = getSelectLabel(form.targetLang);
  infoTom.textContent = `Tom: ${getRadioLabel("tom")}`;

  infoModelo.textContent =
    savedSettings.source === "ollama"
      ? savedSettings.ollamaModel || "Ollama"
      : getSelectLabel(form.provider);
}

async function renderDetectedLanguage() {
  const detected = await detectPageLanguage();

  langDetected.textContent = detected?.label ?? "idioma nao identificado";
  document.querySelector(".p-lang-detected").dataset.detected = detected?.code ?? "";
}

savedSettings = await loadSettings();
fillForm(savedSettings);
renderTranslateView();
renderDetectedLanguage();

cancelButton.addEventListener("click", () => {
  fillForm(savedSettings);
  setView("translate");
});

saveButton.addEventListener("click", async () => {
  const settings = readForm();

  const ok = await saveSettings(settings);
  if (!ok) return;

  savedSettings = settings;
  renderTranslateView();
  setView("translate");
  showToast();
});
