const TEXT_SAMPLE_LIMIT = 1200;
const MIN_CONFIDENCE = 50;

function collectPageLanguageData(limit) {
  const sample = (document.body?.innerText ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);

  return {
    declaredLang: document.documentElement.lang || "",
    sample,
  };
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

async function readPageData(tabId) {
  if (!chrome.scripting?.executeScript) {
    console.warn("chrome.scripting indisponivel");
    return null;
  }

  const [injection] = await chrome.scripting.executeScript({
    target: { tabId },
    func: collectPageLanguageData,
    args: [TEXT_SAMPLE_LIMIT],
  });

  return injection?.result ?? null;
}

function detectFromText(text) {
  return new Promise((resolve) => {
    try {
      const maybePromise = chrome.i18n.detectLanguage(text, resolve);
      if (maybePromise?.then) maybePromise.then(resolve);
    } catch (error) {
      console.warn("detectLanguage indisponivel.", error);
      resolve(null);
    }
  });
}

function pickBestLanguage(result) {
  const best = result?.languages?.[0];
  if (!best || best.percentage < MIN_CONFIDENCE) return "";

  return best.language;
}

export function getLanguageLabel(code) {
  if (!code) return "";

  try {
    return new Intl.DisplayNames(["pt-BR"], { type: "language" }).of(code) ?? code;
  } catch (error) {
    return code;
  }
}

export async function detectPageLanguage() {
  try {
    const tab = await getActiveTab();
    if (!tab?.id) return null;

    const pageData = await readPageData(tab.id);
    if (!pageData) return null;

    const detected = pageData.sample
      ? pickBestLanguage(await detectFromText(pageData.sample))
      : "";

    const code = detected || pageData.declaredLang;
    if (!code || code === "und") return null;

    return { code, label: getLanguageLabel(code) };
  } catch (error) {
    console.warn(error);
    return null;
  }
}
