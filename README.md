# Java for MS Code

Full **Java** language support powered by [Eclipse JDT Language Server](https://github.com/eclipse-jdtls/eclipse.jdt.ls) (JDT LS), similar to VS Code’s “Language Support for Java” by Red Hat.

Works on **native bionic** (Termux-style `$PREFIX`) and **Alpine proot**.

---

## Features

| Feature | Status |
|--------|--------|
| Completions | ✅ |
| Hover & signature help | ✅ |
| Go to definition / references / implementations | ✅ |
| Rename & code actions | ✅ |
| Diagnostics | ✅ |
| Document / workspace symbols | ✅ |
| Format document | ✅ |
| Inlay hints (parameter names) | ✅ |
| Maven / Gradle project import (settings) | ✅ |
| Snippets (`main`, `sout`, `class`, …) | ✅ |

---

## Install / first run

On first open of a `.java` file the host will:

1. Ensure a JDK (`pkg install openjdk-21` preferred, else `openjdk-17`)
2. Download **Eclipse JDT LS** into `$PREFIX/share/jdtls` (~40–50 MB; needs network)
3. Write launcher wrapper `$PREFIX/bin/jdtls-mscode`
4. Start the server over stdio (Android: JVM via `elf` / `$MSCODE_LINKER`)

### JDK ↔ JDT LS version

| Your JDK | JDT LS package used |
|----------|---------------------|
| **Java 17** | Milestone **1.36.0** (Java 17–compatible) |
| **Java 21+** | Snapshots **latest** |

`jdt-language-server-latest` requires **class file 65 (Java 21)**. On openjdk-17 it fails with:

```text
UnsupportedClassVersionError: … class file version 65.0 …
this version of the Java Runtime only recognizes … up to 61.0
```

The extension detects the major version and picks the matching download automatically. A stamp file `$PREFIX/share/jdtls/.mscode-jdtls-tag` records which build is installed so a JDK change can trigger a re-download.

### Manual clean reinstall

```bash
rm -rf "$PREFIX/share/jdtls" "$PREFIX/bin/jdtls-mscode"
# reopen a .java file, or:
# pkg install openjdk-21   # optional upgrade
```

### Verify JDK / tools

```bash
find "$PREFIX/lib/jvm" -name java -type f | head -3
elf "$(find "$PREFIX/lib/jvm" -name java -type f | head -1)" -version
ls "$PREFIX/share/jdtls/plugins"/org.eclipse.equinox.launcher_*.jar
test -f "$PREFIX/bin/jdtls-mscode" && echo wrapper_ok
```

---

## Commands

| Command | ID |
|---------|-----|
| **Java: Restart Language Server** | `java.restartLanguageServer` |
| **Java: Clean Language Server Workspace** | `java.cleanWorkspace` |
| **Java: Open Language Server Log** | `java.openServerLog` |

Workspace cache (when cleaning): `~/.cache/jdtls-workspace` under the app home.

---

## Important settings

```json
{
  "java.enabled": true,
  "lsp.java.enabled": true,
  "java.completion.enabled": true,
  "java.signatureHelp.enabled": true,
  "java.inlayHints.enabled": true,
  "java.inlayHints.parameterNames.enabled": "literals",
  "java.format.enabled": true,
  "java.autobuild.enabled": true,
  "java.maxConcurrentBuilds": 1,
  "java.server.launchMode": "Standard",
  "java.jdt.ls.vmargs": "-XX:+UseParallelGC -Dsun.zip.disableMemoryMapping=true -Xmx768m -Xms64m",
  "java.trace.server": "off"
}
```

Useful knobs:

- **`java.jdt.ls.vmargs`** — keep `-Xmx` modest on Android (e.g. `512m`–`768m`)
- **`java.server.launchMode`** — `LightWeight` starts faster with fewer project features
- **`java.jdt.ls.java.home`** — optional explicit JDK path (empty = auto-detect under `$PREFIX/lib/jvm`)
- **`java.import.maven.enabled` / `java.import.gradle.enabled`** — project importers
- **`java.trace.server`** — `messages` / `verbose` for LSP debugging (Output → LSP: Java)

See **Settings → Java** (`settings.json`) for the full list.

---

## Android notes

- OpenJDK binaries usually live under `$PREFIX/lib/jvm/java-*-openjdk/bin/` (often **no** `$PREFIX/bin/java` symlink).
- App-private ELFs cannot be exec’d directly (`Permission denied`); the wrapper runs `java` via **`elf`** or **`$MSCODE_LINKER`** .
- Workspace / document URIs must be **percent-encoded** (e.g. spaces → `%20`). Folder names like `Typescript Test` are fine once the host encodes `rootUri`.
- First start can take a while (JDT LS loads the project model). Prefer a stable network for the initial ~50 MB download.

---

## Layout

```text
mscode java extension/
  main.js          # registerServer + install + resolveOptions
  manifest.json    # id, languages, commands, snippets
  settings.json    # contributes.configuration
  snippets.json    # main, sout, class, fori, …
  README.md
```

---

## Troubleshooting

| Symptom | Likely cause | What to do |
|---------|----------------|------------|
| `UnsupportedClassVersionError` 65 vs 61 | latest JDT LS on Java 17 | Extension should pick 1.36.0; or install `openjdk-21` / clean `$PREFIX/share/jdtls` |
| `javac: inaccessible` / Permission denied | direct exec of JVM ELF | Use Code Runner (linker) or `elf …/bin/javac` |
| `URISyntaxException: Illegal character … Typescript Test` | unencoded space in `rootUri` | Host must use encoded `file://` URIs (`%20`) |
| Download failed | no network / curl | Check Wi‑Fi; `curl`/`wget` under `$PREFIX` |
| Server exits immediately | missing launcher jar | Re-run install; inspect `$PREFIX/share/jdtls/plugins` |

Log channels: **Output → LSP: Java** and native `[LSP-stderr]` / `[jdtls]` lines.
