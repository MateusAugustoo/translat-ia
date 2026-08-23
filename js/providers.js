function parseJsonPayload(rawText) {
  const match = rawText.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Resposta do modelo nao veio em JSON.");

  const parsed = JSON.parse(match[0]);
  if (!Array.isArray(parsed.t)) throw new Error("Resposta do modelo sem a lista de traducoes.");

  return parsed.t.map((item) => String(item));
}

export const PROVIDERS = {
  openai: {
    label: "OpenAI",
    origin: "https://api.openai.com/*",
    endpoint: "https://api.openai.com/v1/chat/completions",
    model: "gpt-4o-mini",
    buildRequest({ apiKey, model, system, user }) {
      return {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: {
          model,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        },
      };
    },
    parse: (data) => parseJsonPayload(data.choices?.[0]?.message?.content ?? ""),
  },

  anthropic: {
    label: "Anthropic",
    origin: "https://api.anthropic.com/*",
    endpoint: "https://api.anthropic.com/v1/messages",
    model: "claude-haiku-4-5-20251001",
    buildRequest({ apiKey, model, system, user }) {
      return {
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: {
          model,
          max_tokens: 8192,
          temperature: 0.2,
          system,
          messages: [{ role: "user", content: user }],
        },
      };
    },
    parse: (data) => parseJsonPayload(data.content?.[0]?.text ?? ""),
  },

  google: {
    label: "Google Gemini",
    origin: "https://generativelanguage.googleapis.com/*",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models",
    model: "gemini-3.6-flash",
    buildUrl({ model, apiKey }) {
      return `${this.endpoint}/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    },
    buildRequest({ system, user }) {
      return {
        headers: { "Content-Type": "application/json" },
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        },
      };
    },
    parse: (data) => parseJsonPayload(data.candidates?.[0]?.content?.parts?.[0]?.text ?? ""),
  },

  deepseek: {
    label: "DeepSeek",
    origin: "https://api.deepseek.com/*",
    endpoint: "https://api.deepseek.com/chat/completions",
    model: "deepseek-chat",
    buildRequest({ apiKey, model, system, user }) {
      return {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: {
          model,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        },
      };
    },
    parse: (data) => parseJsonPayload(data.choices?.[0]?.message?.content ?? ""),
  },
};

export function getProvider(id) {
  const provider = PROVIDERS[id];
  if (!provider) throw new Error(`Provedor desconhecido: ${id}`);

  return provider;
}
