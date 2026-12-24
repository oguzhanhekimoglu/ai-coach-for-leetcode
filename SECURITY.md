# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities privately through GitHub's
[private vulnerability reporting](https://github.com/oguzhanhekimoglu/ai-coach-for-leetcode/security/advisories/new)
(under the repository's **Security** tab → **Report a vulnerability**).

Do not open a public issue for security vulnerabilities. Include reproduction steps, affected files or
versions, and the expected impact.

## Attack surface and trust boundaries

### Localhost Ollama endpoint

- By default, the extension sends requests only to `http://localhost:11434` (`/api/tags` and `/api/chat`).
- Manifest `host_permissions` cover `https://leetcode.com/*`, `http://localhost:*/*`, and
  `http://127.0.0.1:*/*`.
- The settings accept only `http://localhost` and `http://127.0.0.1` addresses. If you select an Ollama cloud
  model, prompts (problem text,
  your code, Run/Submit results, and chat history) leave your machine.
- Model responses are treated as untrusted text and rendered through a custom Preact Markdown component
  without `dangerouslySetInnerHTML`.

### `Origin` header rule

- Some Ollama configurations reject requests carrying a `chrome-extension://` `Origin` header with HTTP 403.
- The background service worker registers a single dynamic `declarativeNetRequest` rule (id `1`) that sets
  the `Origin` request header to the configured Ollama origin for `xmlhttprequest` and `other` requests to
  that origin.
- The rule uses `initiatorDomains: [chrome.runtime.id]`, limiting it strictly to this extension so web pages
  and other extensions cannot use it to bypass Ollama's origin checks.

### Untrusted page messages

- `src/content/main-world.ts` runs in the page's `MAIN` world to read Monaco editor state and passively
  observe Run/Submit check responses, sending data to the isolated content script (`src/content/content.ts`)
  via `window.postMessage`.
- Any script running on the page can also post messages with the same source marker (`lcai-main`), so
  everything received over `window.postMessage` is treated as untrusted input.
- The content script checks `event.source === window` and the source marker, and never evaluates code or
  inserts raw HTML from page messages.

### Scope

- The extension has no backend server, no analytics, and sends no requests to LeetCode.
