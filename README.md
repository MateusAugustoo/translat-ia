# Translat.I.A

Extensão de navegador (Chrome, Manifest V3) que traduz a página aberta usando o modelo de IA que
você escolher. Você fornece a sua própria chave de API — a extensão não intermedia nem armazena nada
em servidor.

## Recursos

- Tradução da página inteira com um clique, alternando entre **Original** e o idioma escolhido.
- Provedores suportados: **OpenAI**, **Anthropic**, **Google Gemini** e **DeepSeek**.
- Modelo configurável por provedor (em branco usa o padrão de cada um).
- Tom da tradução: **Formal**, **Neutro** ou **Descontraído**.
- Detecção automática do idioma da página.
- Tema claro/escuro com preferência persistida.
- Tradução de textos **e** de atributos visíveis (`placeholder`, `alt`, `title`, `aria-label`,
  `value` de botões e o título da aba).
- Conteúdo carregado depois (lazy load, SPA) é traduzido automaticamente.

## Instalação

Ainda não publicada na Chrome Web Store. Para rodar local:

1. Clone o repositório.
2. Acesse `chrome://extensions`.
3. Ative o **Modo do desenvolvedor** (canto superior direito).
4. Clique em **Carregar sem compactação** e selecione a pasta do projeto.

> Depois de qualquer mudança em `manifest.json`, recarregue a extensão pelo botão ⟳ do card — só
> reabrir o popup não basta.

## Configuração

1. Clique no ícone da extensão e depois no ícone de ajustes.
2. Escolha o **idioma de tradução** e o **tom**.
3. Em *Modelo de IA*, mantenha **Chave de API**, escolha o provedor e cole a sua chave.
4. Opcional: informe o **modelo** (ex.: `gpt-4o-mini`). Vazio = padrão do provedor, mostrado no
   placeholder.
5. Clique em **Salvar**.

Na primeira tradução o Chrome pede permissão de acesso ao domínio da API escolhida — ela é opcional
no manifest justamente para você conceder só o que usa.

### Onde obter a chave

| Provedor | Console |
| --- | --- |
| OpenAI | https://platform.openai.com/api-keys |
| Anthropic | https://console.anthropic.com/settings/keys |
| Google Gemini | https://aistudio.google.com/apikey |
| DeepSeek | https://platform.deepseek.com/api_keys |

## Uso

1. Abra a página que quer traduzir e clique no ícone da extensão.
2. O popup mostra o idioma detectado, o tom e o modelo em uso.
3. Clique no botão com o idioma de destino. Os três pontinhos indicam a tradução em andamento; o
   texto visível na tela é traduzido primeiro.
4. Clique em **Original** para desfazer.

Alternar entre os dois modos depois da primeira tradução usa cache local — não gasta chamadas de API.
Trocar idioma, tom, provedor ou modelo invalida esse cache.

## Arquitetura

```
manifest.json          Manifest V3: permissões, popup e service worker
popup.html / style.css Interface do popup
background.js          Service worker: recebe os textos e chama a API
js/
  theme.js             Aplica o tema salvo antes da primeira pintura (sem flash)
  popup.js             Estado da UI, configurações e orquestração dos modos
  settings.js          Defaults + leitura/escrita em chrome.storage.local
  detect-language.js   Idioma da página (chrome.i18n + atributo lang)
  providers.js         Endpoint, request e parse de cada provedor
  translator.js        Prompt, lotes, retry com backoff
  content-script.js    Coleta os alvos na página, aplica e restaura a tradução
```

**Fluxo de uma tradução:** o popup injeta `content-script.js` na aba ativa → o content script coleta
os alvos traduzíveis, remove duplicatas e separa o que está na viewport → envia os lotes ao service
worker → o worker chama a API do provedor → cada lote volta e é aplicado na página assim que chega.

O trabalho fica no content script e no service worker de propósito: os dois sobrevivem ao popup ser
fechado no meio da tradução.

### Detalhes de implementação

- **Deduplicação**: textos idênticos (menu, rodapé, `alt` repetido) são traduzidos uma única vez.
- **Lotes**: até 40 itens ou 1800 caracteres, com no máximo 3 chamadas simultâneas.
- **Retry**: 408/429/5xx são refeitos até 3 vezes com backoff exponencial, respeitando `Retry-After`.
- **Contagem divergente**: se o modelo devolve um número de itens diferente do enviado, o lote é
  dividido ao meio e reprocessado, em vez de descartado.
- **Falhas parciais** são reportadas no popup ("Traduzido — N trechos não traduzidos"), nunca
  escondidas atrás de um sucesso.

## Privacidade e segurança

- A chave de API fica em `chrome.storage.local`, **sem criptografia** — é o padrão para extensões,
  mas qualquer código da extensão consegue lê-la. Use chaves com escopo e limite de gasto.
- O texto da página é enviado ao provedor que você escolher. Não traduza páginas com dados sensíveis
  sem antes checar a política de retenção desse provedor.
- Nenhum dado passa por servidor deste projeto — a chamada vai direto do navegador para a API.
- URLs com a chave na query string (caso do Gemini) são mascaradas antes de qualquer log.

## Diagnóstico

Erros de tradução aparecem no console do **service worker**, não no da página:
`chrome://extensions` → card da extensão → link **service worker**. As mensagens usam o prefixo
`[Translat.I.A]` e incluem provedor, modelo, status HTTP e o corpo da resposta.

| Sintoma | Causa provável |
| --- | --- |
| "Service worker nao respondeu" | Extensão precisa ser recarregada, ou o worker falhou ao carregar |
| "Content script nao respondeu" | Página restrita (`chrome://`, Web Store, PDF) |
| 404 do provedor | Id do modelo inexistente ou descontinuado — o corpo da resposta indica o substituto |
| "Chave de API invalida" | 401/403 do provedor |

## Limitações conhecidas

- Tradução via **Ollama (local)** está na interface, mas desativada — a opção existe como próximo
  passo, ainda sem implementação.
- Conteúdo dentro de `iframe` não é traduzido (a injeção acontece só no frame principal).
- Teto de 6000 alvos por página; acima disso o popup avisa que parte ficou de fora.
- Trechos em `code`, `pre`, `textarea`, campos editáveis e elementos com `translate="no"` são
  deliberadamente preservados.

## Licença

Ainda não definida.
