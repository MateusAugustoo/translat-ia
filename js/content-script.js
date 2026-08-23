(() => {
  if (window.__translatiaContentScript) return;
  window.__translatiaContentScript = true;

  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "KBD", "SAMP", "TEXTAREA", "SVG",
  ]);
  const TRANSLATABLE_ATTRS = ["placeholder", "alt", "title", "aria-label", "aria-placeholder"];
  const VALUE_INPUT_TYPES = new Set(["button", "submit", "reset"]);
  const MIN_LENGTH = 2;
  const MAX_TARGETS = 6000;
  const BATCH_CHAR_LIMIT = 1800;
  const BATCH_ITEM_LIMIT = 40;
  const MAX_PARALLEL_REQUESTS = 3;
  const VIEWPORT_CHECK_TIMEOUT = 300;
  const MUTATION_DEBOUNCE = 400;

  const applied = new Map();
  let cache = new Map();
  let cacheSignature = "";
  let isTranslated = false;

  let observer = null;
  let mutationTimer = null;

  function createTextTarget(node) {
    return {
      key: node,
      element: node.parentElement,
      read: () => node.nodeValue,
      write: (value) => { node.nodeValue = value; },
      isAlive: () => node.isConnected,
    };
  }

  const attrKeys = new WeakMap();

  function getAttrKey(element, attr) {
    let byAttr = attrKeys.get(element);

    if (!byAttr) {
      byAttr = new Map();
      attrKeys.set(element, byAttr);
    }

    let key = byAttr.get(attr);

    if (!key) {
      key = { element, attr };
      byAttr.set(attr, key);
    }

    return key;
  }

  function createAttrTarget(element, attr) {
    return {
      key: getAttrKey(element, attr),
      element,
      read: () => element.getAttribute(attr),
      write: (value) => element.setAttribute(attr, value),
      isAlive: () => element.isConnected,
    };
  }

  function createTitleTarget() {
    return {
      key: "document-title",
      element: document.body,
      read: () => document.title,
      write: (value) => { document.title = value; },
      isAlive: () => true,
    };
  }

  const hasLetters = (text) => /\p{L}/u.test(text);

  function isUsefulText(text) {
    return Boolean(text) && text.trim().length >= MIN_LENGTH && hasLetters(text);
  }

  function isSkippedElement(element) {
    if (!element) return true;
    if (SKIP_TAGS.has(element.tagName)) return true;
    if (element.isContentEditable) return true;

    return Boolean(element.closest("[translate='no'], .notranslate"));
  }

  function isTranslatableNode(node) {
    return isUsefulText(node.nodeValue) && !isSkippedElement(node.parentElement);
  }

  function collectFromElement(element, targets) {
    if (isSkippedElement(element)) return;

    TRANSLATABLE_ATTRS.forEach((attr) => {
      const value = element.getAttribute(attr);
      if (isUsefulText(value)) targets.push(createAttrTarget(element, attr));
    });

    if (element.tagName === "INPUT" && VALUE_INPUT_TYPES.has(element.type) && isUsefulText(element.value)) {
      targets.push(createAttrTarget(element, "value"));
    }
  }

  function collectTargets(root = document.body) {
    const targets = [];

    if (root === document.body && isUsefulText(document.title)) {
      targets.push(createTitleTarget());
    }

    if (root.nodeType === Node.ELEMENT_NODE) collectFromElement(root, targets);

    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      {
        acceptNode: (node) => {
          if (node.nodeType === Node.TEXT_NODE) {
            return isTranslatableNode(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
          }

          return isSkippedElement(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
        },
      }
    );

    let truncated = false;

    while (walker.nextNode()) {
      const node = walker.currentNode;

      if (node.nodeType === Node.TEXT_NODE) targets.push(createTextTarget(node));
      else collectFromElement(node, targets);

      if (targets.length >= MAX_TARGETS) {
        truncated = true;
        break;
      }
    }

    return { targets, truncated };
  }

  function groupByText(targets) {
    const groups = new Map();

    targets.forEach((target) => {
      const text = target.read();
      if (!isUsefulText(text)) return;

      const group = groups.get(text);

      if (group) group.push(target);
      else groups.set(text, [target]);
    });

    return groups;
  }

  function createBatches(texts) {
    const batches = [];
    let current = [];
    let currentChars = 0;

    texts.forEach((text) => {
      const isFull =
        current.length >= BATCH_ITEM_LIMIT || currentChars + text.length > BATCH_CHAR_LIMIT;

      if (isFull && current.length > 0) {
        batches.push(current);
        current = [];
        currentChars = 0;
      }

      current.push(text);
      currentChars += text.length;
    });

    if (current.length > 0) batches.push(current);

    return batches;
  }

  function findVisibleElements(elements) {
    return new Promise((resolve) => {
      if (elements.length === 0) return resolve(new Set());

      const visible = new Set();
      let reported = 0;
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;

        clearTimeout(timer);
        intersectionObserver.disconnect();
        resolve(visible);
      };

      const intersectionObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          reported += 1;
          if (entry.isIntersecting) visible.add(entry.target);
        });

        if (reported >= elements.length) finish();
      });

      const timer = setTimeout(finish, VIEWPORT_CHECK_TIMEOUT);

      elements.forEach((element) => intersectionObserver.observe(element));
    });
  }

  async function splitByViewport(pending, groups) {
    const elements = new Set();

    pending.forEach((text) => {
      groups.get(text)?.forEach((target) => {
        if (target.element?.isConnected) elements.add(target.element);
      });
    });

    const visibleElements = await findVisibleElements([...elements]);
    if (visibleElements.size === 0) return { visible: [], rest: pending };

    const visible = [];
    const rest = [];

    pending.forEach((text) => {
      const isVisible = groups
        .get(text)
        ?.some((target) => target.element && visibleElements.has(target.element));

      (isVisible ? visible : rest).push(text);
    });

    return { visible, rest };
  }

  function applyTranslation(targets, original, translated) {
    targets.forEach((target) => {
      if (!target.isAlive() || target.read() !== original) return;

      if (!applied.has(target.key)) applied.set(target.key, { target, original });
      target.write(translated);
    });

    observer?.takeRecords();
  }

  async function requestTranslation(texts) {
    let response;

    try {
      response = await chrome.runtime.sendMessage({ type: "TRANSLATE_TEXTS", texts });
    } catch (error) {
      throw new Error(`Service worker nao respondeu: ${error.message}`);
    }

    if (!response?.ok) {
      const error = new Error(response?.error ?? "Sem resposta do service worker.");
      error.code = response?.code;

      throw error;
    }

    return response.translations;
  }

  async function runPool(batches, worker) {
    let cursor = 0;
    const errors = [];

    const runners = Array.from(
      { length: Math.min(MAX_PARALLEL_REQUESTS, batches.length) },
      async () => {
        while (cursor < batches.length) {
          const batch = batches[cursor++];

          try {
            await worker(batch);
          } catch (error) {
            errors.push(error);
          }
        }
      }
    );

    await Promise.all(runners);

    return errors;
  }

  function createTranslator(groups, missing) {
    const applyBatch = (batch, translations) => {
      batch.forEach((text, index) => {
        const translated = translations[index];
        if (typeof translated !== "string") {
          missing.add(text);
          return;
        }

        cache.set(text, translated);
        applyTranslation(groups.get(text) ?? [], text, translated);
      });
    };

    return async function translateWithSplit(batch) {
      try {
        applyBatch(batch, await requestTranslation(batch));
      } catch (error) {
        if (error.code !== "COUNT_MISMATCH" || batch.length === 1) {
          batch.forEach((text) => missing.add(text));
          throw error;
        }

        const middle = Math.ceil(batch.length / 2);

        const halves = [batch.slice(0, middle), batch.slice(middle)];
        const results = await Promise.allSettled(halves.map(translateWithSplit));

        const failed = results.filter((result) => result.status === "rejected");
        if (failed.length === halves.length) throw failed[0].reason;
      }
    };
  }

  async function translateTargets(targets) {
    const groups = groupByText(targets);
    const missing = new Set();
    const pending = [];

    groups.forEach((groupTargets, text) => {
      const cached = cache.get(text);

      if (cached === undefined) pending.push(text);
      else applyTranslation(groupTargets, text, cached);
    });

    if (pending.length === 0) return { missing, errors: [] };

    const translateWithSplit = createTranslator(groups, missing);
    const { visible, rest } = await splitByViewport(pending, groups);

    const visibleBatches = createBatches(visible);
    const restBatches = createBatches(rest);

    const errors = await runPool(visibleBatches, translateWithSplit);
    errors.push(...(await runPool(restBatches, translateWithSplit)));

    missing.forEach((text) => {
      if (cache.has(text)) missing.delete(text);
    });

    return { missing, errors, totalBatches: visibleBatches.length + restBatches.length };
  }

  async function translatePage(signature) {
    const { targets, truncated } = collectTargets();
    if (targets.length === 0) return { ok: false, error: "Nenhum texto traduzivel nesta pagina." };

    if (signature !== cacheSignature) {
      cache = new Map();
      cacheSignature = signature;
    }

    const { missing, errors, totalBatches } = await translateTargets(targets);

    if (totalBatches > 0 && errors.length === totalBatches) {
      return { ok: false, error: errors[0].message };
    }

    isTranslated = true;
    startObserver();

    if (errors.length > 0) console.error("Lotes com falha", errors);

    return {
      ok: true,
      total: targets.length,
      missing: missing.size,
      truncated,
      error: errors[0]?.message,
    };
  }

  function startObserver() {
    if (observer) return;

    observer = new MutationObserver((mutations) => {
      const touched = mutations.some(
        (mutation) => mutation.addedNodes.length > 0 || mutation.type !== "childList"
      );
      if (!touched) return;

      clearTimeout(mutationTimer);
      mutationTimer = setTimeout(translateNewContent, MUTATION_DEBOUNCE);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: [...TRANSLATABLE_ATTRS, "value"],
    });
  }

  function stopObserver() {
    clearTimeout(mutationTimer);
    observer?.disconnect();
    observer = null;
  }

  async function translateNewContent() {
    if (!isTranslated) return;

    const { targets } = collectTargets();
    const fresh = targets.filter((target) => !applied.has(target.key));

    if (fresh.length === 0) return;

    try {
      await translateTargets(fresh);
    } catch (error) {
      console.warn("[Translat.I.A] Falha ao traduzir conteudo novo.", error);
    }
  }

  function restorePage() {
    stopObserver();

    applied.forEach(({ target, original }) => {
      if (target.isAlive()) target.write(original);
    });

    applied.clear();
    isTranslated = false;

    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "TRANSLATE_PAGE") {
      translatePage(message.signature ?? "")
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: error.message }));
      return true;
    }

    if (message?.type === "GET_STATE") {
      sendResponse({ ok: true, translated: isTranslated, signature: cacheSignature });
      return false;
    }

    if (message?.type === "RESTORE_PAGE") {
      sendResponse(restorePage());
      return false;
    }

    return false;
  });
})();
