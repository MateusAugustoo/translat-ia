import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "./settings.js";
import { detectPageLanguage } from "./detect-language.js";
import { getProvider } from "./providers.js";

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

function showToast(message) {
  clearTimeout(toastTimer);

  toast.textContent = message;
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
  model: document.querySelector("#modelo-ia"),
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

function updateModelPlaceholder() {
  form.model.placeholder = `Modelo (padrão: ${getProvider(form.provider.value).model})`;
}

function getSelectLabel(select) {
  return select.options[select.selectedIndex]?.textContent.trim() ?? "";
}

function selectValue(select, value, fallback) {
  select.value = value;
  if (select.selectedIndex === -1) select.value = fallback;
}

function fillForm(settings) {
  selectValue(form.targetLang, settings.targetLang, DEFAULT_SETTINGS.targetLang);
  selectValue(form.provider, settings.provider, DEFAULT_SETTINGS.provider);
  form.model.value = settings.model;
  form.apiKey.value = settings.apiKey;

  updateModelPlaceholder();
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
    model: form.model.value.trim(),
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
      : savedSettings.model || getSelectLabel(form.provider);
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

form.provider.addEventListener("change", updateModelPlaceholder);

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
  showToast("Configurações Salvas");
});

const modoOriginal = document.querySelector("#modo-original");
const modoTraduzido = document.querySelector("#modo-traduzido");

const labelTraduzido = document.querySelector("label[for='modo-traduzido']");

function setBusy(isBusy) {
  modoTraduzido.disabled = isBusy;
  labelTraduzido.classList.toggle("is-loading", isBusy);
}

function getSettingsSignature() {
  const { targetLang, tone, provider, model } = savedSettings;
  return [targetLang, tone, provider, model].join("|");
}

async function getActiveTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

async function ensureContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["js/content-script.js"],
  });
}

async function ensureApiPermission() {
  const { origin } = getProvider(savedSettings.provider);

  const granted = await chrome.permissions.contains({ origins: [origin] });
  if (granted) return true;

  return chrome.permissions.request({ origins: [origin] });
}

async function sendToPage(tabId, type, payload = {}) {
  await ensureContentScript(tabId);

  try {
    return await chrome.tabs.sendMessage(tabId, { type, ...payload });
  } catch (error) {
    await ensureContentScript(tabId);

    try {
      return await chrome.tabs.sendMessage(tabId, { type, ...payload });
    } catch (retryError) {
      throw new Error(`Content script nao respondeu: ${retryError.message}`);
    }
  }
}

async function translatePage() {
  if (savedSettings.source !== "api") {
    throw new Error("A traducao via Ollama ainda nao esta disponivel.");
  }

  if (!savedSettings.apiKey) {
    throw new Error("Informe a chave de API nas configuracoes.");
  }

  if (!(await ensureApiPermission())) {
    throw new Error("Permissao de acesso a API negada.");
  }

  const tabId = await getActiveTabId();
  if (!tabId) throw new Error("Nenhuma aba ativa.");

  const response = await sendToPage(tabId, "TRANSLATE_PAGE", {
    signature: getSettingsSignature(),
  });
  if (!response?.ok) throw new Error(response?.error ?? "Falha ao traduzir a pagina.");

  return response;
}

function describeResult({ missing = 0, truncated = false, error }) {
  if (error) console.error("Traducao parcial", error);

  if (missing > 0) return `Traduzido — ${missing} trechos não traduzidos`;
  if (truncated) return "Traduzido — página grande demais, parte ficou de fora";

  return "Página traduzida";
}

async function syncModeFromPage() {
  try {
    const tabId = await getActiveTabId();
    if (!tabId) return;

    const state = await sendToPage(tabId, "GET_STATE");
    if (state?.translated) modoTraduzido.checked = true;
  } catch (error) {
    console.warn("Error ao ler o estado da pagina", error);
  }
}

syncModeFromPage();

modoTraduzido.addEventListener("change", async () => {
  if (!modoTraduzido.checked) return;

  setBusy(true);

  try {
    showToast(describeResult(await translatePage()));
  } catch (error) {
    console.error("Traducao falhou", error);

    modoOriginal.checked = true;
    showToast(error.message);
  } finally {
    setBusy(false);
  }
});

modoOriginal.addEventListener("change", async () => {
  if (!modoOriginal.checked) return;

  const tabId = await getActiveTabId();
  if (!tabId) return;

  try {
    await sendToPage(tabId, "RESTORE_PAGE");
  } catch (error) {
    console.warn("Nao foi possivel restaurar a pagina.", error);
  }
});
