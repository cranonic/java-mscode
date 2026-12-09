// main.js — Java Language Features (Eclipse JDT Language Server)
// VS Code–style full language support for MS Code (native bionic + proot Alpine).
//
// Flow:
//   1) activate → lsp.registerServer(['java'], …)
//   2) user opens a .java tab → useLspSync starts server + connect
//   3) JDT LS provides completion, diagnostics, navigation, format, inlay hints
//
// Android notes:
//   - openjdk lives under $PREFIX/lib/jvm/java-*-openjdk (often no $PREFIX/bin/java)
//   - JVM ELFs must run via `elf` / $MSCODE_LINKER (Permission denied on direct exec)
//   - jdtls is downloaded into $PREFIX/share/jdtls (not a Termux pkg)

import { window, lsp, commands, workspace } from '@mscode/api';

/**
 * JDT LS download URLs
 *
 * - latest snapshot requires **Java 21** (class file 65) — fails on openjdk-17
 *   with UnsupportedClassVersionError.
 * - 1.36.0 is the last stable line that runs on **Java 17** (class file 61).
 *
 * postInstall picks URL from detected java major version.
 */
const JDTLS_URL_JAVA21 =
    'https://download.eclipse.org/jdtls/snapshots/jdt-language-server-latest.tar.gz';
const JDTLS_URL_JAVA17 =
    'https://download.eclipse.org/jdtls/milestones/1.36.0/jdt-language-server-1.36.0-202405301306.tar.gz';

/** Install root under PREFIX. */
const JDTLS_DIR = '"${PREFIX:-/usr/local}/share/jdtls"';

/**
 * Shell snippet: locate java binary under PREFIX (same idea as code-runner).
 */
function resolveJavaShell() {
    return (
        'resolve_java() { ' +
        '  JAVA=""; ' +
        '  if [ -n "$JAVA_HOME" ] && [ -f "$JAVA_HOME/bin/java" ]; then JAVA="$JAVA_HOME/bin/java"; fi; ' +
        '  for c in "$PREFIX/bin/java" /usr/bin/java ' +
        '    /usr/lib/jvm/default-jvm/bin/java ' +
        '    /usr/lib/jvm/java-17-openjdk/bin/java ' +
        '    /usr/lib/jvm/java-21-openjdk/bin/java ' +
        '    "$PREFIX/opt/openjdk/bin/java"; do ' +
        '    [ -z "$JAVA" ] && [ -n "$c" ] && [ -f "$c" ] && JAVA="$c"; ' +
        '  done; ' +
        '  if [ -z "$JAVA" ]; then ' +
        '    for d in "$PREFIX/lib/jvm" /usr/lib/jvm; do ' +
        '      [ -d "$d" ] || continue; ' +
        '      JAVA=$(find "$d" -type f -name java 2>/dev/null | head -1); ' +
        '      [ -n "$JAVA" ] && break; ' +
        '    done; ' +
        '  fi; ' +
        '}; '
    );
}

/**
 * Run JVM tools via elf / linker (Android app-private ELF restriction).
 */
function runJavaShell() {
    return (
        'run_java() { ' +
        '  _j="$1"; shift; ' +
        '  case "$_j" in /usr/*) "$_j" "$@"; return $?; esac; ' +
        '  if command -v elf >/dev/null 2>&1; then elf "$_j" "$@"; return $?; fi; ' +
        '  _L="${MSCODE_LINKER:-}"; ' +
        '  if [ -z "$_L" ] || [ ! -x "$_L" ]; then ' +
        '    _L=/system/bin/linker64; [ -x "$_L" ] || _L=/system/bin/linker; ' +
        '  fi; ' +
        '  if [ -x "$_L" ]; then "$_L" "$_j" "$@"; else "$_j" "$@"; fi; ' +
        '}; '
    );
}

/**
 * postInstall steps: ensure JDK + download/extract jdtls + write launcher wrapper.
 */
function buildPostInstall() {
    return [
        // Prefer JDK 21 when available (latest jdtls needs it); else keep 17
        '(command -v apk >/dev/null 2>&1 && (apk add --no-cache openjdk17-jdk || apk add --no-cache openjdk17 || apk add --no-cache openjdk21-jdk)) || (pkg install openjdk-21 2>/dev/null || pkg install openjdk-17 2>/dev/null || true)',
        resolveJavaShell() +
            runJavaShell() +
            'resolve_java; ' +
            'if [ -z "$JAVA" ] || [ ! -f "$JAVA" ]; then ' +
            '  echo "[Java-ext] ERROR: java binary not found under $PREFIX/lib/jvm"; exit 1; ' +
            'fi; ' +
            'echo "[Java-ext] java=$JAVA"; ' +
            // Detect major version via elf/linker (direct exec fails on Android)
            'JAVA_VER=$(run_java "$JAVA" -version 2>&1 | head -1); ' +
            'echo "[Java-ext] $JAVA_VER"; ' +
            'JAVA_MAJOR=$(echo "$JAVA_VER" | sed -n \'s/.*version "\\([0-9]*\\).*/\\1/p\'); ' +
            'if [ -z "$JAVA_MAJOR" ]; then JAVA_MAJOR=17; fi; ' +
            'echo "[Java-ext] java major=$JAVA_MAJOR"; ' +
            'echo "$JAVA_MAJOR" > "$PREFIX/share/jdtls-java-major" 2>/dev/null || true',

        // Download jdtls matching the JDK (wipe if previous install is wrong generation)
        `JDIR=${JDTLS_DIR}; mkdir -p "$JDIR"; ` +
            resolveJavaShell() +
            runJavaShell() +
            'resolve_java; ' +
            'JAVA_MAJOR=$(cat "$PREFIX/share/jdtls-java-major" 2>/dev/null || echo 17); ' +
            'if [ "$JAVA_MAJOR" -ge 21 ] 2>/dev/null; then ' +
            `  JDTLS_URL="${JDTLS_URL_JAVA21}"; JDTLS_TAG=java21-latest; ` +
            'else ' +
            `  JDTLS_URL="${JDTLS_URL_JAVA17}"; JDTLS_TAG=java17-1.36.0; ` +
            'fi; ' +
            'STAMP="$JDIR/.mscode-jdtls-tag"; ' +
            'LAUNCH=$(find "$JDIR/plugins" -name "org.eclipse.equinox.launcher_*.jar" 2>/dev/null | head -1); ' +
            'NEED=0; ' +
            'if [ -z "$LAUNCH" ] || [ ! -f "$LAUNCH" ]; then NEED=1; fi; ' +
            'if [ ! -f "$STAMP" ] || [ "$(cat "$STAMP" 2>/dev/null)" != "$JDTLS_TAG" ]; then NEED=1; fi; ' +
            'if [ "$NEED" = "1" ]; then ' +
            '  echo "[Java-ext] downloading JDT LS ($JDTLS_TAG)…"; ' +
            '  echo "[Java-ext] URL=$JDTLS_URL"; ' +
            '  rm -rf "$JDIR"; mkdir -p "$JDIR"; ' +
            '  TMP="${TMPDIR:-$PREFIX/tmp}/jdtls.tgz"; mkdir -p "$(dirname "$TMP")"; ' +
            '  DL_OK=0; ' +
            '  if command -v curl >/dev/null 2>&1; then ' +
            '    curl -fL --retry 3 --retry-delay 2 -o "$TMP" "$JDTLS_URL" && DL_OK=1; ' +
            '  elif command -v wget >/dev/null 2>&1; then ' +
            '    wget -O "$TMP" "$JDTLS_URL" && DL_OK=1; ' +
            '  else ' +
            '    echo "[Java-ext] ERROR: curl and wget both missing"; exit 1; ' +
            '  fi; ' +
            '  if [ "$DL_OK" != "1" ] || [ ! -s "$TMP" ]; then ' +
            '    echo "[Java-ext] ERROR: download failed"; ls -la "$TMP" 2>/dev/null; exit 1; ' +
            '  fi; ' +
            '  echo "[Java-ext] extract $(wc -c < "$TMP") bytes → $JDIR"; ' +
            '  tar -xzf "$TMP" -C "$JDIR"; EC=$?; rm -f "$TMP"; ' +
            '  if [ "$EC" != "0" ]; then echo "[Java-ext] ERROR: tar failed ($EC)"; exit 1; fi; ' +
            '  echo "$JDTLS_TAG" > "$STAMP"; ' +
            '  echo "[Java-ext] extracted ($JDTLS_TAG)"; ls -la "$JDIR" | head -15; ' +
            'else ' +
            '  echo "[Java-ext] jdtls already present ($JDTLS_TAG): $LAUNCH"; ' +
            'fi',

        // Verify launcher + config_linux
        `JDIR=${JDTLS_DIR}; ` +
            'LAUNCH=$(find "$JDIR/plugins" -name "org.eclipse.equinox.launcher_*.jar" 2>/dev/null | head -1); ' +
            'if [ -z "$LAUNCH" ] || [ ! -f "$LAUNCH" ]; then ' +
            '  echo "[Java-ext] ERROR: equinox launcher jar missing"; ls -la "$JDIR" 2>/dev/null; exit 1; ' +
            'fi; ' +
            'if [ ! -d "$JDIR/config_linux" ]; then ' +
            '  echo "[Java-ext] WARN: config_linux missing — listing $JDIR"; ls -la "$JDIR"; ' +
            'fi; ' +
            'echo "[Java-ext] launcher=$LAUNCH"',

        // Wrapper script so serverCmd stays short (Android process manager friendly)
        'PREFIX="${PREFIX:-/usr/local}"; JDIR=' + JDTLS_DIR + '; WRAP="$PREFIX/bin/jdtls-mscode"; mkdir -p "$PREFIX/bin"; ' +
            resolveJavaShell() +
            runJavaShell() +
            'cat > "$WRAP" << \'EOF\'\n' +
            '#!/bin/sh\n' +
            '# jdtls-mscode — Eclipse JDT LS launcher (native bionic + Alpine proot)\n' +
            '# PREFIX: Termux-style native; /usr/local fallback for Alpine\n' +
            'if [ -z "$PREFIX" ] || [ ! -d "$PREFIX" ]; then\n' +
            '  if [ -d /usr/local/share/jdtls ]; then PREFIX=/usr/local\n' +
            '  elif [ -d /data/user/0/com.editor.mscode/files/usr ]; then PREFIX=/data/user/0/com.editor.mscode/files/usr\n' +
            '  else PREFIX=/usr/local; fi\n' +
            'fi\n' +
            'JDIR="$PREFIX/share/jdtls"\n' +
            '[ -d "$JDIR" ] || JDIR=/usr/local/share/jdtls\n' +
            'DATA="${XDG_CACHE_HOME:-${HOME:-/tmp}/.cache}/jdtls-workspace"\n' +
            'mkdir -p "$DATA"\n' +
            'JAVA=""\n' +
            'if [ -n "$JAVA_HOME" ] && [ -f "$JAVA_HOME/bin/java" ]; then JAVA="$JAVA_HOME/bin/java"; fi\n' +
            'for c in "$PREFIX/bin/java" /usr/bin/java /usr/lib/jvm/default-jvm/bin/java "/usr/lib/jvm/java-17-openjdk/bin/java" "/usr/lib/jvm/java-21-openjdk/bin/java"; do\n' +
            '  [ -z "$JAVA" ] && [ -f "$c" ] && JAVA="$c"\n' +
            'done\n' +
            'if [ -z "$JAVA" ]; then\n' +
            '  for d in "$PREFIX/lib/jvm" /usr/lib/jvm; do\n' +
            '    [ -d "$d" ] || continue\n' +
            '    JAVA=$(find "$d" -type f -name java 2>/dev/null | head -1)\n' +
            '    [ -n "$JAVA" ] && break\n' +
            '  done\n' +
            'fi\n' +
            'if [ -z "$JAVA" ] || [ ! -f "$JAVA" ]; then echo "[jdtls] java not found"; exit 1; fi\n' +
            'LAUNCH=$(find "$JDIR/plugins" -name "org.eclipse.equinox.launcher_*.jar" 2>/dev/null | head -1)\n' +
            'if [ -z "$LAUNCH" ] || [ ! -f "$LAUNCH" ]; then echo "[jdtls] launcher jar missing in $JDIR"; exit 1; fi\n' +
            'CFG="$JDIR/config_linux"\n' +
            '[ -d "$CFG" ] || CFG="$JDIR/config_sshd"\n' +
            'VMARGS="${JAVA_LS_VMARGS:--XX:+UseParallelGC -Xmx768m -Xms64m -Dsun.zip.disableMemoryMapping=true}"\n' +
            'run() {\n' +
            '  _j="$1"; shift\n' +
            '  case "$_j" in /usr/*) exec "$_j" "$@";; esac\n' +
            '  if command -v elf >/dev/null 2>&1; then exec elf "$_j" "$@"; fi\n' +
            '  _L="${MSCODE_LINKER:-/system/bin/linker64}"\n' +
            '  [ -x "$_L" ] || _L=/system/bin/linker\n' +
            '  exec "$_L" "$_j" "$@"\n' +
            '}\n' +
            'echo "[jdtls] java=$JAVA launcher=$LAUNCH data=$DATA" >&2\n' +
            'run "$JAVA" $VMARGS \\\n' +
            '  -Declipse.application=org.eclipse.jdt.ls.core.id1 \\\n' +
            '  -Dosgi.bundles.defaultStartLevel=4 \\\n' +
            '  -Declipse.product=org.eclipse.jdt.ls.core.product \\\n' +
            '  -Dosgi.checkConfiguration=true \\\n' +
            '  -Dosgi.sharedConfiguration.area.readOnly=true \\\n' +
            '  -Dosgi.configuration.cascaded=true \\\n' +
            '  -Dlog.level=ERROR \\\n' +
            '  -jar "$LAUNCH" \\\n' +
            '  -configuration "$CFG" \\\n' +
            '  -data "$DATA"\n' +
            'EOF\n' +
            'chmod 755 "$WRAP" 2>/dev/null || true; ' +
            'echo "[Java-ext] wrapper=$WRAP"; ls -la "$WRAP"',
    ];
}

function buildServerConfig() {
    return {
        // Termux / native
        packages: ['openjdk-17', 'curl', 'tar'],
        // Alpine (apk) — openjdk-17 does NOT exist; use openjdk17-jdk
        prootPackages: ['openjdk17-jdk', 'curl', 'tar'],
        postInstall: buildPostInstall(),
        // Ready when launcher jar + wrapper exist (PREFIX or /usr/local on Alpine)
        checkCmd:
            `(test -f "$PREFIX/bin/jdtls-mscode" || test -f /usr/local/bin/jdtls-mscode) && ` +
            `(test -f ${JDTLS_DIR}/.mscode-jdtls-tag || test -f /usr/local/share/jdtls/.mscode-jdtls-tag) && ` +
            `(test -n "$(find ${JDTLS_DIR}/plugins -name 'org.eclipse.equinox.launcher_*.jar' 2>/dev/null | head -1)" ` +
            `|| test -n "$(find /usr/local/share/jdtls/plugins -name 'org.eclipse.equinox.launcher_*.jar' 2>/dev/null | head -1)")`,
        serverCmd:
            'sh "${PREFIX:-/usr/local}/bin/jdtls-mscode"',
        resolveOptions: resolveJavaOptions,
    };
}

/**
 * Map workspace settings → LspService options + JDT LS initializationOptions.
 * @param {Record<string, unknown>} settings
 */
function resolveJavaOptions(settings) {
    const s = settings || {};
    const get = (key, fallback) =>
        s[key] !== undefined && s[key] !== null ? s[key] : fallback;

    const enabled = get('java.enabled', true) && get('lsp.java.enabled', true);
    if (!enabled) {
        return { completion: false, hover: false, signatureHelp: false, inlayHints: false };
    }

    const inlayOn = get('java.inlayHints.enabled', true);
    const paramHints = get('java.inlayHints.parameterNames.enabled', 'literals');

    return {
        // Feature gates consumed by LspService / providers
        signatureHelp: get('java.signatureHelp.enabled', true),
        completion: get('java.completion.enabled', true),
        hover: get('java.hover.enabled', true),
        inlayHints: inlayOn,
        codeActions: true,
        documentSymbol: true,
        foldingRange: true,
        semanticHighlighting: true,

        // Passed through as LSP initialize.initializationOptions (JDT LS)
        initializationOptions: {
            bundles: [],
            workspaceFolders: null,
            settings: {
                java: {
                    errors: {
                        incompleteClasspath: {
                            severity: get('java.errors.incompleteClasspath.severity', 'warning'),
                        },
                    },
                    completion: {
                        enabled: get('java.completion.enabled', true),
                        guessMethodArguments: get('java.completion.guessMethodArguments', true),
                        importOrder: String(get('java.completion.importOrder', 'java,javax,org,com'))
                            .split(',')
                            .map((x) => x.trim())
                            .filter(Boolean),
                    },
                    signatureHelp: {
                        enabled: get('java.signatureHelp.enabled', true),
                        description: { enabled: true },
                    },
                    format: {
                        enabled: get('java.format.enabled', true),
                    },
                    saveActions: {
                        organizeImports: get('java.saveActions.organizeImports', false),
                    },
                    sources: {
                        organizeImports: {
                            starThreshold: Number(get('java.sources.organizeImports.starThreshold', 99)),
                            staticStarThreshold: 99,
                        },
                    },
                    autobuild: {
                        enabled: get('java.autobuild.enabled', true),
                    },
                    maxConcurrentBuilds: Number(get('java.maxConcurrentBuilds', 1)),
                    import: {
                        maven: { enabled: get('java.import.maven.enabled', true) },
                        gradle: { enabled: get('java.import.gradle.enabled', true) },
                    },
                    configuration: {
                        updateBuildConfiguration: get(
                            'java.configuration.updateBuildConfiguration',
                            'automatic',
                        ),
                        runtimes: [],
                    },
                    references: {
                        includeAccessors: get('java.references.includeAccessors', true),
                    },
                    symbols: {
                        includeSourceMethodDeclarations: get(
                            'java.symbols.includeSourceMethodDeclarations',
                            true,
                        ),
                    },
                    implementationsCodeLens: {
                        enabled: get('java.implementationsCodeLens.enabled', false),
                    },
                    referencesCodeLens: {
                        enabled: get('java.referencesCodeLens.enabled', false),
                    },
                    inlayHints: {
                        parameterNames: {
                            enabled: inlayOn ? paramHints : 'none',
                        },
                    },
                    server: {
                        launchMode: get('java.server.launchMode', 'Standard'),
                    },
                    jdt: {
                        ls: {
                            lombokSupport: {
                                enabled: get('java.jdt.ls.lombokSupport.enabled', true),
                            },
                            java: {
                                home: get('java.jdt.ls.java.home', '') || null,
                            },
                            vmargs: get(
                                'java.jdt.ls.vmargs',
                                '-XX:+UseParallelGC -XX:GCTimeRatio=4 -XX:AdaptiveSizePolicyWeight=90 -Dsun.zip.disableMemoryMapping=true -Xmx768m -Xms64m',
                            ),
                        },
                    },
                    trace: {
                        server: get('java.trace.server', 'off'),
                    },
                },
            },
        },
    };
}

export function activate(context) {
    console.log('≡≡≡≡≡≡≡≡≡≡≡≡≡≡≡≡≡ Java (JDT LS) ≡≡≡≡≡≡≡≡≡≡≡≡≡≡≡≡');
    window.showInformationMessage('Java Extension active — Eclipse JDT Language Server.');

    const registerJavaLsp = () => lsp.registerServer(['java'], buildServerConfig());

    const lspDisposable = registerJavaLsp();
    if (lspDisposable && typeof lspDisposable.dispose === 'function') {
        context.subscriptions.push(lspDisposable);
    } else {
        context.subscriptions.push({
            dispose: () => lsp.unregisterServer(['java']),
        });
    }

    const statusBar = window.statusBar?.registerItem?.({
        id: 'java-lsp-status',
        alignment: 'right',
        priority: 90,
        icon: 'code',
        label: '{Java}',
        when: "activeTabType == 'code' && editorLangId == 'java'",
        tooltip: 'Java Language Server (JDT LS)',
        command: 'java.lspActions',
    });
    if (statusBar) context.subscriptions.push(statusBar);

    const updateStatus = (label, options) => {
        statusBar?.update?.({
            label: options?.rawLabel ? label : `{Java} ${label}`.trim(),
            icon: options?.icon !== undefined ? options.icon : 'code',
            spin: options?.spin ?? false,
            color: options?.color,
            tooltip: options?.tooltip ?? 'Java Language Server (JDT LS)',
        });
    };

    const onLspStatusChanged = (ev) => {
        const detail = ev?.detail;
        if (!detail || detail.languageId !== 'java') return;
        if (detail.state === 'starting') {
            updateStatus('Starting…', {
                icon: 'sync',
                spin: true,
                tooltip: 'Starting Java Language Server…',
            });
        } else if (detail.state === 'stopped') {
            updateStatus('Off', {
                icon: 'debug-stop',
                spin: false,
                tooltip: 'Java Language Server Stopped (Click for options)',
            });
        } else if (detail.state === 'error') {
            updateStatus('Error', {
                icon: 'error',
                spin: false,
                color: 'var(--ms-error, #f14c4c)',
                tooltip: detail.detail || 'Java Language Server Error',
            });
        } else {
            updateStatus('{Java}', {
                rawLabel: true,
                icon: 'code',
                spin: false,
                tooltip: detail.detail || 'Java Language Server Ready',
            });
        }
    };

    if (typeof globalThis.window !== 'undefined' && typeof globalThis.window.addEventListener === 'function') {
        globalThis.window.addEventListener('ms-lsp-status-changed', onLspStatusChanged);
        context.subscriptions.push({
            dispose: () => globalThis.window.removeEventListener('ms-lsp-status-changed', onLspStatusChanged),
        });
    }

    const startServer = async () => {
        updateStatus('Starting…', { icon: 'sync', spin: true });
        try {
            const reg = registerJavaLsp();
            if (reg && typeof reg.dispose === 'function') context.subscriptions.push(reg);
            await lsp.startServer?.('java');
            try {
                globalThis.window?.dispatchEvent?.(
                    new CustomEvent('ms-lsp-start', { detail: { langs: ['java'] } }),
                );
            } catch {}
            updateStatus('{Java}', { rawLabel: true, icon: 'code', spin: false });
            window.showInformationMessage('Java language server starting…');
        } catch (e) {
            updateStatus('Error', {
                icon: 'error',
                spin: false,
                color: 'var(--ms-error, #f14c4c)',
                tooltip: e?.message || 'Failed to start Java LS',
            });
            window.showErrorMessage(`Failed to start Java LS: ${e?.message || e}`);
        }
    };

    const stopServer = () => {
        try {
            lsp.stopServer?.('java');
        } catch {}
        try {
            globalThis.window?.dispatchEvent?.(
                new CustomEvent('ms-lsp-stop', { detail: { langs: ['java'] } }),
            );
        } catch {}
        updateStatus('Off', { icon: 'debug-stop', spin: false });
        window.showInformationMessage('Java language server stopped.');
    };

    const restartServer = async () => {
        updateStatus('Starting…', { icon: 'sync', spin: true });
        try {
            try {
                lsp.stopServer?.('java');
                lsp.unregisterServer?.(['java']);
            } catch {}
            const reg = registerJavaLsp();
            if (reg && typeof reg.dispose === 'function') context.subscriptions.push(reg);
            await lsp.startServer?.('java');
            try {
                globalThis.window?.dispatchEvent?.(
                    new CustomEvent('ms-lsp-restart', { detail: { langs: ['java'] } }),
                );
            } catch {}
            updateStatus('{Java}', { rawLabel: true, icon: 'code', spin: false });
            window.showInformationMessage('Java language server restarted.');
        } catch (e) {
            updateStatus('Error', {
                icon: 'error',
                spin: false,
                color: 'var(--ms-error, #f14c4c)',
                tooltip: e?.message || 'Failed to restart Java LS',
            });
            window.showErrorMessage(`Failed to restart Java LS: ${e?.message || e}`);
        }
    };

    context.subscriptions.push(
        commands.registerCommand('java.startServer', startServer),
        commands.registerCommand('java.stopServer', stopServer),
        commands.registerCommand('java.restartServer', restartServer),
        commands.registerCommand('java.restartLanguageServer', restartServer),
        commands.registerCommand('java.lspActions', async () => {
            const picked = await window.showQuickPick?.(
                [
                    {
                        id: 'restart',
                        label: 'Restart Java Server',
                        leftIcon: 'refresh',
                        description: 'Restart Eclipse JDT language server',
                    },
                    {
                        id: 'start',
                        label: 'Start Java Server',
                        leftIcon: 'play',
                        description: 'Start or resume Java language server',
                    },
                    {
                        id: 'stop',
                        label: 'Stop Java Server',
                        leftIcon: 'debug-stop',
                        description: 'Stop active Java language server',
                    },
                    {
                        id: 'clean',
                        label: 'Clean Workspace Cache',
                        leftIcon: 'trash',
                        description: 'Stop server & reset JDT LS workspace cache',
                    },
                    {
                        id: 'log',
                        label: 'Open Server Log Info',
                        leftIcon: 'output',
                        description: 'See Output → “LSP: Java”',
                    },
                ],
                { placeHolder: 'Java Language Server (JDT LS)' },
            );
            if (!picked) return;
            const cmdMap = {
                restart: 'java.restartServer',
                start: 'java.startServer',
                stop: 'java.stopServer',
                clean: 'java.cleanWorkspace',
                log: 'java.openServerLog',
            };
            const cmdId = cmdMap[picked.id];
            if (cmdId) void commands.executeCommand(cmdId);
        }),
        commands.registerCommand('java.cleanWorkspace', async () => {
            try {
                lsp.stopServer?.('java');
                updateStatus('Off', { icon: 'debug-stop', spin: false });
                window.showInformationMessage(
                    'Java LS stopped. Delete ~/.cache/jdtls-workspace and reopen a .java file to re-import.',
                );
            } catch (e) {
                window.showErrorMessage(`Clean workspace failed: ${e?.message || e}`);
            }
        }),
        commands.registerCommand('java.openServerLog', () => {
            window.showInformationMessage(
                'See Output → “LSP: Java”. Set java.trace.server to messages/verbose for more detail.',
            );
        }),
    );

    console.log('[Extension: Java] Initialization complete.');
}

export function deactivate() {
    try {
        lsp.unregisterServer(['java']);
    } catch (_) {}
    console.log('[Extension: Java] Shutting down.');
}
