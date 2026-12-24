# AI Coach for LeetCode

[![CI](https://github.com/oguzhanhekimoglu/ai-coach-for-leetcode/actions/workflows/ci.yml/badge.svg)](https://github.com/oguzhanhekimoglu/ai-coach-for-leetcode/actions/workflows/ci.yml)
![Manifest V3](https://img.shields.io/badge/chrome-manifest%20v3-blue)
![License](https://img.shields.io/badge/license-MIT-green)

[Türkçe](README.tr.md)

> **Get unstuck without getting the answer.** A Chrome side panel that reads the problem, your code and your
> last Run/Submit result, then gives you the next concrete hint from a local model via [Ollama](https://ollama.com).

**Unofficial.** Not affiliated with or endorsed by LeetCode. "LeetCode" and all problem statements belong to
their owner. The interface and the hints are in Turkish.

<p>
  <img src="docs/hint.png" width="380" alt="Light mode: two hints for a solution that hit the time limit, with the hint ladder at the second level">
  <img src="docs/build.png" width="380" alt="Dark mode: write it together, step 2 of 6, with a short snippet and one task">
</p>

The replies shown are unedited `gemma4:12b` output from the [test scenarios](scripts/dev/scenarios.ts).

## How it works

1. **Hidden analysis.** On your first request, the model solves the problem once and stores a plan: the key
   insight, pitfalls, small writing steps and a reference solution. Later hints are grounded in that plan.
2. **Diagnosis.** Every reply first decides where you are stuck. Each situation has its own hint ladder:

   | Situation | Hint levels |
   |---|---|
   | Finding an approach | Understand → Direction → Approach → Skeleton |
   | Debugging | Where → Why → Fix idea → Fix |
   | Optimizing | Bottleneck → Direction → Technique → Apply |

3. **One step at a time.** A reply has a concrete observation, an optional short snippet and one task for you.
   The full solution is shown only after you confirm.

It also has three skill levels (beginner, intermediate, advanced) and a **write it together** mode that builds
the solution in small steps and checks your code after each one. Chats are kept per problem and can be exported as
Markdown.

## Install

Requires Node.js 22+, Chrome and a running Ollama.

```console
git clone https://github.com/oguzhanhekimoglu/ai-coach-for-leetcode.git
cd ai-coach-for-leetcode
npm ci
npm run build
ollama pull gemma4:12b
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `dist/` folder.
3. Open or reload a LeetCode problem and click the extension icon.

By default the newest installed local `gemma` model is used. You can pick another one in the settings.

## Fair use

- **Do not use it in contests.** LeetCode's [contest rules](https://leetcode.com/discuss/post/951105/) prohibit
  outside help. The extension is disabled on contest pages, but it cannot tell when a problem you opened
  elsewhere belongs to a running contest. That part is up to you.
- It never submits, runs or edits code for you.
- It reads only the problem page you have open and sends no requests to LeetCode. It does not crawl.
- LeetCode's [terms](https://leetcode.com/terms/) do not mention extensions and can change. Use it at your own
  discretion.

## Privacy

The problem, your code and your results go to Ollama on your own machine; the settings accept only `localhost` and
`127.0.0.1`. Chats are stored in the browser and can be deleted in the settings. There is no analytics and no backend. If you choose an Ollama
`cloud` model yourself, Ollama sends the prompt to its servers. Details: [PRIVACY.md](PRIVACY.md).

## Limitations

- Hints come from a small local model and can be wrong. On hard problems it sometimes misreads your code or treats
  a bug as a wrong approach.
- A 12B model does not fully fit in 8 GB of VRAM, so replies are slow there. Lower `num_ctx` or pick a smaller model.
- The extension depends on LeetCode's page and can break when the site changes.
- If Ollama answers with 403, set `OLLAMA_ORIGINS=chrome-extension://*` and restart it.

## Development

```console
npm run watch       # rebuild on change
npm run typecheck
npm run lint
npm test
npm run package     # zip dist/ for a release
npm run scenarios   # run the prompts against a real model (MODEL=... to change it, `-- hard` for a hard C++ problem)
```

| Path | Role |
|---|---|
| `src/content/` | Reads the problem, the editor and Run/Submit results |
| `src/background/` | Ollama client, hidden plan, prompts and chat flow |
| `src/sidepanel/` | Preact interface |
| `src/shared/` | Types, storage, contest lock and the filter that hides spoiler code |

See [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
