# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Wonderland viewer theme, logo, self-hosted editorial typography (Fraunces + Plus Jakarta Sans + JetBrains Mono), and harmonized icon styling.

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
