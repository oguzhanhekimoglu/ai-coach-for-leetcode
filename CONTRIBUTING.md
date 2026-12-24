# Contributing

Thank you for your interest in **AI Coach for LeetCode**. This is an unofficial, MIT-licensed project and is
not affiliated with or endorsed by LeetCode.

## Setup

Requires Node.js 22+, Chrome, and a running [Ollama](https://ollama.com) instance.

```console
git clone https://github.com/oguzhanhekimoglu/ai-coach-for-leetcode.git
cd ai-coach-for-leetcode
npm ci
npm run build
ollama pull gemma4:12b
```

Load `dist/` as an unpacked extension at `chrome://extensions` with **Developer mode** enabled.

## Scripts

| Command | Description |
|---|---|
| `npm run build` | Build the extension into `dist/` |
| `npm run watch` | Rebuild `dist/` on file changes |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run lint` | Check formatting and lint rules with Biome |
| `npm run format` | Format code and apply safe Biome fixes |
| `npm test` | Run unit tests with Vitest |
| `npm run coverage` | Run unit tests with coverage report |
| `npm run scenarios` | Run prompt scenarios against a live Ollama model (`MODEL=...` to override) |

## Project rules

- **No crawling.** Only read the single problem page the user already has open in the active tab.
- **No requests to LeetCode.** Never add `fetch`, `XMLHttpRequest`, or background requests to `leetcode.com`.
  The only network requests the extension makes are to the user-configured Ollama address.
- **No contest support.** Do not weaken, bypass, or remove the contest exclusions
  (`leetcode.com/contest/*` and contest `envType` checks), and do not add features meant for live contests.
- **Do not commit LeetCode problem statements.** Problem statements belong to LeetCode. Use original or
  synthetic problems in tests, fixtures, and examples.
- **No automated actions on LeetCode.** The extension must never submit, run, or edit code for the user.
- **Code style and safety.** Keep TypeScript strict, follow Biome formatting (2 spaces, single quotes,
  110-character line width), keep UI strings and code comments in Turkish, never use
  `dangerouslySetInnerHTML`, and avoid unnecessary dependencies.

## Pull requests

1. Keep changes small and focused.
2. Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` before opening a pull request.
3. Update relevant documentation and tests when behavior changes.
