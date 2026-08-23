// Leitura, escrita e defaults das configuracoes do popup.

const STORAGE_KEY = "translatia:settings";

export const DEFAULT_SETTINGS = {
  targetLang: "en",
  tone: "neutro",
  source: "api",
  provider: "openai",
  apiKey: "",
  ollamaUrl: "",
  ollamaModel: "",
};

const hasExtensionStorage = Boolean(globalThis.chrome?.storage?.local);

async function readStore() {
  if (hasExtensionStorage) {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    return data[STORAGE_KEY] ?? null;
  }

  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? JSON.parse(raw) : null;
}

async function writeStore(settings) {
  if (hasExtensionStorage) {
    await chrome.storage.local.set({ [STORAGE_KEY]: settings });
    return;
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export async function loadSettings() {
  try {
    const saved = await readStore();
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch (error) {
    console.warn(error);
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(settings) {
  try {
    await writeStore(settings);
    return true;
  } catch (error) {
    console.warn(error);
    return false;
  }
}
