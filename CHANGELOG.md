# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Chrome Manifest V3 side panel extension for `leetcode.com/problems/*` with Turkish interface and hints.
- Local [Ollama](https://ollama.com) integration with streaming responses, automatic selection of the newest
  installed local `gemma` model, and configurable local URL, model, temperature, context window (`num_ctx`),
  maximum code length, and optional deep analysis.
- Hidden per-problem reference plan generated once on first request to ground hints and guidance.
- Automatic diagnosis across three hint ladders: finding an approach (Understand → Direction → Approach →
  Skeleton), debugging (Where → Why → Fix idea → Fix), and optimizing (Bottleneck → Direction → Technique →
  Apply).
- Three skill levels (beginner, intermediate, advanced), spoiler-code hiding filter, and explicit
  confirmation before revealing the full solution.
- **Write it together** mode that breaks the solution into small steps and checks editor code after each step.
- Per-problem chat history with Markdown export, a 100-conversation limit and a delete-all option.
- Code blocks with copy button and syntax highlighting, retry after errors, and an Ollama setup card.
- Page context reader for the open problem description, Monaco editor code and language, and passive
  Run/Submit result capture without sending requests to LeetCode.
- Contest lock disabling the extension on `leetcode.com/contest/*` and contest `envType` pages.
- Extension-scoped `declarativeNetRequest` `Origin` header rule so local Ollama accepts extension requests
  without extra configuration.
