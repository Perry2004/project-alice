# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2027-01-02

### Added

- Added multi-OS host support for macOS Intel (`darwin/x64` with HVF) and Linux (`linux/x64` and `linux/arm64` with KVM, including Windows WSL2 with nested virtualization) alongside Apple Silicon macOS (`darwin/arm64`).

### Changed

- Renamed the default VM storage directory from `.alice/hvf` to `.alice/vm` and moved ephemeral VM Unix sockets to a short private (`0700`) temp directory so deep checkout paths no longer hit OS socket path limits.

## [0.1.4] - 2027-01-01

### Added

- Added a custom `web_search` tool for the guest Pi agent.
- Added multi-API upstream provider support (`openai-completions`, `openai-responses`, `anthropic`, and `google`) across all four LLM roles (`agent`, `world`, `enchant`, and `decision`) with optional per-role overrides (`API_TYPE`, `BASE_URL`, `API_KEY`, `THINKING`).
- Added localhost HTTP support (`http://localhost`, `http://127.0.0.1`, and `http://[::1]`) alongside `https://` for provider base URLs.
- Added `alice-setup` and `alice-world` agent skills.
- Added the `03-copies-of-code` example world.
- Launched [the project website](https://alice.perryz.net/) and linked it from both READMEs.

### Changed

- Replaced the gateway inference proxy endpoint with an AI SDK-backed OpenAI Chat Completions translator (`POST /v1/chat/completions`) and switched guest Pi configuration to `openai-completions` with native reasoning (`reasoning_content`) and tool-call streaming.
- Replaced legacy `ALICE_DECISION_URL` with `ALICE_DECISION_BASE_URL` and redesigned the Settings dialog with a Default Provider card and collapsible per-role overrides.
- Enhanced the app UI's style and layout.

## [0.1.3] - 2026-12-29

### Added

- Added nested home directory and Pi agent configuration support.
- Added an AI agent setup guide.
- Added `02-monday-batch` example world.
- Added a "Star on GitHub" link to the viewer header.

## [0.1.2] - 2026-12-29

### Added

- Added bilingual READMEs.
- Changed the UI to a Wonderland viewer theme.
- Added `01-the-leaked-weights` example world.

### Removed

- Dead hardcoded default world fallback in `src/world/bundle.ts` (#31).

## [0.1.1] - 2026-12-29

### Added

- Display VM metadata (guest user, hostname, VM model alias, and inference URL) in the viewer Run Details dialog (#25).

### Fixed

- Resolved internal TLD hostnames to RFC 1918 private IP addresses in the gateway DNS registry.
- Strengthened runtime renderer and augmenter realism prompts.
- Serialized concurrent world runtime mutations with a runtime lock to prevent race conditions.
- Prevented text overflow for long premise and metadata strings.

## [0.1.0] - 2026-12-28

### Added

- Initial release.
- Supports ARM-based MacOS and Pi agent.
