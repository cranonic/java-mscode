# Changelog

All notable changes to **Language Support Java** are documented in this file.

## [1.0.3]
- Lsp updated , Added : Status bar options
## [1.0.1]
- README.md Updated
## [1.0.0]

### 🎉 Initial Release

- Full **Java** language support via **Eclipse JDT Language Server** (JDT LS)
- IntelliSense: completions, hover, signature help
- Navigation: go to definition, references, implementations
- Refactoring: rename, code actions
- Diagnostics (errors / warnings) while typing
- Document & workspace symbols
- Format document
- Inlay hints (parameter names)
- Maven / Gradle project import (settings)
- Built-in snippets (`main`, `sout`, `class`, …)
- Auto-install flow: JDK detect → JDT LS download → `jdtls-mscode` launcher
- JDK-aware JDT LS package selection (Java 17 → 1.36.0, Java 21+ → latest)
- Android / Termux-friendly launch (`elf` / `$MSCODE_LINKER`, encoded workspace URIs)
- Commands:
  - `java.restartLanguageServer` — restart language server
  - `java.cleanWorkspace` — clean JDT LS workspace cache
  - `java.openServerLog` — open language server log
- Settings for completion, format, inlay hints, VM args, import, and trace

---

*Telegram [Mono Studio](https://t.me/monostudio_in)*
