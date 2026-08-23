import { loadSettings } from "./js/settings.js";
import { translateTexts } from "./js/translator.js";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "TRANSLATE_TEXTS") return false;

  handleTranslate(message.texts)
    .then(sendResponse)
    .catch((error) => {
      console.error("Erro ao traduzir", error);
      sendResponse({ ok: false, error: error.message, code: error.code });
    });

  return true;
});

async function handleTranslate(texts) {
  const settings = await loadSettings();
  const translations = await translateTexts(texts, settings);

  return { ok: true, translations };
}
