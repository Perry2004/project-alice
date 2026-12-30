# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Added `alice-setup` and `alice-world` agent skills.
- Added the `03-copies-of-code` example world.
- Launched [the project website](https://alice.perryz.net/) and linked it from both READMEs.

### Changed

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
