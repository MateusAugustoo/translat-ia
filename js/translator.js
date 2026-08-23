import { getProvider } from "./providers.js";

const BATCH_CHAR_LIMIT = 3000;
const BATCH_ITEM_LIMIT = 60;

const TONE_INSTRUCTION = {
  formal: "Use um tom formal e profissional, evitando giria e contracoes.",
  neutro: "Use um tom neutro e direto, fiel ao registro do original.",
  descontraido: "Use um tom leve e conversacional, como uma pessoa falaria no dia a dia.",
};

const LANG_NAME = {
  "pt-BR": "portugues do Brasil",
  en: "ingles",
  es: "espanhol",
  fr: "frances",
  de: "alemao",
  ja: "japones",
};

function buildSystemPrompt(targetLang, tone) {
  const language = LANG_NAME[targetLang] ?? targetLang;

  return [
    `Voce traduz trechos de uma pagina web para ${language}.`,
    TONE_INSTRUCTION[tone] ?? TONE_INSTRUCTION.neutro,
    "Voce recebe um JSON { \"t\": [...] } e responde com o MESMO formato,",
    "na mesma ordem e com exatamente a mesma quantidade de itens.",
    "Nunca juntar dois itens em um, nunca dividir um item em dois:",
    "a lista de saida tem o mesmo tamanho da lista de entrada.",
    "Traduza apenas o texto: preserve numeros, nomes proprios, codigo, URLs,",
    "emojis e os espacos no inicio e no fim de cada item.",
    "Se um item ja estiver no idioma de destino, repita-o sem alteracao.",
    "Nao adicione comentarios nem texto fora do JSON.",
  ].join(" ");
}

function createBatches(texts) {
  const batches = [];
  let current = [];
  let currentChars = 0;

  texts.forEach((text, index) => {
    const isFull = current.length >= BATCH_ITEM_LIMIT || currentChars + text.length > BATCH_CHAR_LIMIT;

    if (isFull && current.length > 0) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }

    current.push({ index, text });
    currentChars += text.length;
  });

  if (current.length > 0) batches.push(current);

  return batches;
}

async function requestBatch(provider, settings, batch, targetLang) {
  const model = settings.model || provider.model;

  const { headers, body } = provider.buildRequest({
    apiKey: settings.apiKey,
    model,
    system: buildSystemPrompt(targetLang, settings.tone),
    user: [
      `Traduza os ${batch.length} itens abaixo e responda com exatamente ${batch.length} itens.`,
      JSON.stringify({ t: batch.map((item) => item.text) }),
    ].join("\n"),
  });

  const url = provider.buildUrl
    ? provider.buildUrl({ model, apiKey: settings.apiKey })
    : provider.endpoint;

  const response = await fetchWithRetry(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const detail = await response.text();

    console.error("Falha na API", {
      provider: settings.provider,
      model,
      url: redactUrl(url),
      status: response.status,
      statusText: response.statusText,
      response: detail,
    });

    throw new Error(describeHttpError(response.status, detail));
  }

  const data = await response.json();

  let translations;
  try {
    translations = provider.parse(data);
  } catch (error) {
    console.error({ model, data, error });
    throw error;
  }

  if (translations.length !== batch.length) {
    const error = new Error(
      `O modelo devolveu ${translations.length} trechos para ${batch.length} enviados.`
    );
    error.code = "COUNT_MISMATCH";

    throw error;
  }

  return translations;
}

const RETRY_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;
const BASE_DELAY = 600;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getRetryAfterDelay(response) {
  const header = response.headers.get("Retry-After");
  if (!header) return null;

  const seconds = Number(header);
  if (Number.isFinite(seconds)) return seconds * 1000;

  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

async function fetchWithRetry(url, init) {
  let lastResponse;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    lastResponse = await fetch(url, init);

    if (lastResponse.ok || !RETRY_STATUS.has(lastResponse.status)) return lastResponse;
    if (attempt === MAX_ATTEMPTS) return lastResponse;

    const delay = getRetryAfterDelay(lastResponse) ?? BASE_DELAY * 2 ** (attempt - 1);

    console.warn(
      `[Translat.I.A] ${lastResponse.status} em ${redactUrl(url)}: nova tentativa em ${delay}ms (${attempt}/${MAX_ATTEMPTS}).`
    );

    await wait(delay);
  }

  return lastResponse;
}

function redactUrl(url) {
  return url.replace(/([?&]key=)[^&]+/i, "$1***");
}

function describeHttpError(status, detail) {
  if (status === 404) return "Modelo ou endpoint nao encontrado (404). Veja o console do service worker.";
  if (status === 400) return `Requisicao rejeitada (400): ${detail.slice(0, 200)}`;
  if (status === 401 || status === 403) return "Chave de API invalida ou sem permissao.";
  if (status === 429) return "Limite de requisicoes do provedor atingido. Tente de novo em instantes.";
  if (status >= 500) return "O provedor de IA esta indisponivel no momento.";

  return `Falha na chamada da API (${status}): ${detail.slice(0, 200)}`;
}

export async function translateTexts(texts, settings) {
  if (settings.source !== "api") {
    throw new Error("A traducao via Ollama ainda nao esta disponivel.");
  }

  if (!settings.apiKey) {
    throw new Error("Informe a chave de API nas configuracoes.");
  }

  const provider = getProvider(settings.provider);
  const batches = createBatches(texts);
  const result = new Array(texts.length);

  for (const batch of batches) {
    const translations = await requestBatch(provider, settings, batch, settings.targetLang);

    batch.forEach((item, position) => {
      result[item.index] = translations[position];
    });
  }

  return result;
}
