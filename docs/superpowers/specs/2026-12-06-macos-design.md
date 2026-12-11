# VibeTribe – macOS als zweite Plattform (Design)

- **Stand:** 2026-12-06, Revision 3 (§6.8 an die Umsetzung angepasst: `save` löscht und legt ohne `-U` neu an, Muster für Token und Origin, allgemeines „Token not saved“, gesperrter Schlüsselbund beim Start); Revision 2 (nach kritischem Review durch Fable und zwei Nutzerentscheidungen), Entwurf zur Freigabe
- **Bezug:** [Design-Spezifikation v1](2026-10-10-vibetribe-design.md), vor allem §1.1 (Zielumgebung), §4.1 (Herkunft), §7 (Limits), §8.2 (Zentrale), §8.4 (Setup), §9 (Sprung), §11 (Tests); [GitLab-Pipelines](2026-12-05-gitlab-pipelines-design.md) §8 (Token); ADR 0001, 0005, 0008, 0009, 0011, 0013
- **Kennzeichnung:** **[Nutzer]** hat der Nutzer entschieden. **[Probe]** ist auf einem echten Mac gemessen (2026-12-06, macOS 26 / Darwin 25.6, arm64, Stream Deck 7.6.1, Claude Code 2.1.252). **[Claude]** hat Claude entschieden; der Builder darf es nur mit Begründung ändern. Was in §14 steht, ist dem Builder überlassen.

## 1. Warum

Der Nutzer will VibeTribe an einem eigenen Stream Deck am Mac nutzen, ohne Windows-Rechner. Gleichzeitig soll der Elgato Marketplace macOS anbieten: Wer kein Windows hat, soll VibeTribe genauso nutzen können. **[Nutzer]**

Das ersetzt den alten Mac-Plan (Plan 5: Mac-Agent als launchd-Dienst, der Mac-Sessions über Tailscale an einen Windows-Hub liefert). Plan 5 wird nicht gebaut. **[Claude, folgt aus dem Ziel]**

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**

1. Dasselbe Plugin `dev.h2k.vibetribe` läuft unter Windows und macOS; ein Store-Paket, im Manifest beide Plattformen. **[Claude]**
2. Auf dem Mac gleicher Funktionsumfang wie unter Windows ohne WSL: lokale Sessions mit Abzeichen `MAC`, Sprung in Claude-Desktop-Sessions, Remote-Sessions (`REM`), 5h-/Wochenlimit und Extra Usage, Pins und „gesehen“ aus Claude Desktop, Hook-Setup per Klick im Property Inspector, GitLab-Pipelines mit Token im Schlüsselbund. **[Nutzer: „Leute ohne Windows sollen VibeTribe nutzen können“; Umfang Claude]**
3. Ein Mac-Nutzer braucht nach der Installation aus dem Store nur den Klick „Set up hooks“, wie unter Windows.

**Nicht-Ziele (diese Version)**

- Sprung in Terminal-Sessions (Terminal.app, iTerm2, Ghostty …). Sie zeigen wie unter Windows „No link“. **[Nutzer, Option A]** Kandidat für später: Terminal-App nach vorne holen (ohne Tab).
- Mac-Sessions auf einem Windows-Deck (Plan 5, Tailscale). Wer beides hat, sieht Mac-Sessions dort weiter als `REM` über die Session-Liste des Kontos.
- Linux als Plugin-Plattform (Stream Deck gibt es dort nicht).
- Ein eigener macOS-Helfer (Swift, natives Addon, launchd-Dienst).
- Intel-Macs gezielt testen. Der Code ist plattformneutrales JavaScript, Stream Deck lädt die passende Node; Intel gilt als „sollte laufen“, nicht als geprüft.

**Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)**

1. Windows wird schlechter: anderes Verhalten, andere Bilder, neue Fehler, langsamerer Start.
2. Plattformweichen (`process.platform === …`) verstreut über Adapter und Domäne.
3. macOS zeigt dem Nutzer einen Berechtigungsdialog (Schlüsselbund „erlauben?“, Automation, Bedienungshilfen), um VibeTribe normal zu benutzen.
4. Ein OAuth-Token oder der GitLab-Token steht in einer Kommandozeile (`ps`), im Log, auf der Debug-Seite oder in einer Datei im Klartext.
5. Tests lesen oder schreiben den echten Schlüsselbund, `~/Library/Application Support/{Claude,vibetribe,com.elgato.StreamDeck}`, `~/.claude` oder `~/.vibetribe`, oder öffnen Links (`/usr/bin/open`).

## 3. Ansätze

| | Ansatz | Abwägung |
|---|---|---|
| **1 (gewählt)** | Plattform-Naht an den Composition Roots: neben `windowsHubConfig` ein `macHubConfig`, im Plugin eine Plattform-Verdrahtung; Mac-Adapter hinter den bestehenden Ports (`SessionSource`, `JumpOpener`, Token-Store, Credentials, Setup). Die Plattform wird genau einmal gewählt. | Kleinster Eingriff, passt zu ADR 0001 (Ports and Adapters) und zur Regel „eine Composition Root“. Ein Bundle enthält beide Plattformen (etwas größer). |
| 2 | Getrennte Bundles über `CodePathMac`/`CodePathWin` im Manifest | Bundle enthält nur Code der eigenen Plattform. Build, Smoke-Test und Paket doppelt; die Verdrahtung müsste trotzdem wie bei 1 geteilt werden. |
| — (gestrichen) | Plattformweichen verteilt in den Adaptern | Widerspricht der Architektur (§3.1 der v1-Spec) und Anti-Ziel 2. |

**[Nutzer]** hat Ansatz 1 gewählt.

## 4. Was der Nutzer sieht

- **Abzeichen `MAC`** auf Session-Tasten für Sessions dieses Macs, egal ob CLI oder Claude Desktop (wie `WIN`). `REM` bleibt für Sessions anderer Rechner. **[Claude]**
- **Status-Taste:** dieselben Zustände wie unter Windows; die Quelle der lokalen Sessions heißt `MAC` (statt `WIN`), `WSL` gibt es auf dem Mac nicht. Welche Zeilen die Taste auf dem Mac zeigt, regelt §6.10. Die Zeilenliste (`CLAUDE_STATUS_SOURCES`, `tiles.ts`) ist heute fest; sie kommt künftig über die Optionen der Composition Root, Windows bekommt genau die heutige Liste. **[Claude]**
- **Property Inspector:** Abschnitt „Hooks“ wie unter Windows. Der WSL-Abschnitt erscheint auf dem Mac nie (die Distribution wird gar nicht erst gesucht). Texte, die „Windows“ nennen, werden plattformneutral oder nennen die eigene Plattform. **[Claude]**
- **Anmelde-Taste** (`Sign in` auf 5h/Woche/Extra): öffnet wie heute die Anleitung (§9 der v1-Spec). Wo die v1-Spec unter Windows `claude auth login` in einer Konsole startet, öffnet der Mac Terminal.app mit diesem Befehl (§6.4).
- **Sprung:** Desktop-Sessions öffnen Claude Desktop an der richtigen Session; Remote-Sessions wie unter Windows; Terminal-Sessions „No link“.
- Kacheln, Farben, Texte und Profile sind auf beiden Plattformen gleich. Ausnahmen: das Wort `MAC` als neues Abzeichen (muss `pnpm tiles:measure` bestehen) und die Zeilen der Status-Taste (§6.10).
- **Schrift auf dem Gerät:** Stream Deck rastert das SVG selbst (`plugin/src/image.ts`) mit `FONT = "DejaVu Sans, Segoe UI, Arial, sans-serif"` (`render/src/theme.ts`). Windows nimmt Segoe UI, der Mac fällt auf Arial (andere Laufweiten). Alle Messungen laufen mit DejaVu über resvg. Deshalb ist „Kacheln auf dem Mac-Deck: Schrift, Abschneiden, Konturtext“ die erste Prüfung am Gerät nach Schritt 2 (§12). Passt es, bleibt `FONT` unverändert; passt es nicht, wird das eine eigene Entscheidung mit dem Nutzer (eine Änderung an `FONT` schreibt alle Snapshots neu). **[Claude]**

## 5. Architektur: die Plattform-Naht

- **Ein Plattform-Objekt, zuerst gewählt:** `plugin.ts` und `hub/src/main.ts` wählen als Erstes (vor der Logdatei) ein Plattform-Objekt `windows` oder `mac`. Es liefert alles Plattformabhängige, das heute verstreut in `plugin.ts`/`main.ts` steht: Datenordner (auch für das Log am Dateianfang, `plugin.ts:40`, `main.ts:5`), Hub-Config (`windowsHubConfig`/`macHubConfig`), `JumpOpener`, Token-Store, Setup (`windowsSetup` bzw. Mac-Variante), WSL-Teile (auf dem Mac: keine), Texte wie die Fehlermeldung in `main.ts:15`. Danach gibt es in `src/` keine weitere Plattformabfrage außer im Reporter (`detectHost`, Setup-Eingang). **[Claude, nach Review]**
- **Wahl:** `darwin` → `mac`; jede andere Plattform → `windows`, wie heute (Linux ist die Test- und WSL-Entwicklungsumgebung, dort läuft `windowsHubConfig` schon jetzt, z. B. im Bundle-Smoke-Test). `VIBETRIBE_PLATFORM=windows|mac` überschreibt die Wahl für Tests und Skripte. **[Claude, nach Review; ersetzt „andere Plattform bricht ab“]**
- **Funktionen bleiben rein parametrisiert:** `dataDirOf`, `desktopDirs` usw. fragen nie selbst `process.platform`; die Plattform kommt als Parameter oder über das Plattform-Objekt (Tests und WSL-Skripte rufen sie heute mit `env`/`home` und erwarten das Windows-Layout auf Linux). Exportnamen, die Tests und Skripte heute importieren (`dataDirOf`, `roamingDirOf`, `desktopDirs`, `wslDistro`, `FALLBACK_PORTS`, `backgroundFilePorts`, `readHubToken`, `WindowsHubOptions.findExe/runVersion`), bleiben erhalten. Ausnahme: `pipelinesFilePorts` ist entfallen (ohne Aufrufer); das Plugin nutzt `backgroundFilePorts(join(dataDir, "pipelines.json"))`.
- **Gemeinsames bleibt gemeinsam:** Was beide Configs gleich verdrahten (Usage-Ports, Remote, Background-Datei, Pins, Focus, Drift, Port-Datei), wird aus `windowsHubConfig` in eine gemeinsame Funktion gezogen, die die plattformspezifischen Teile als Parameter bekommt. Dabei bleibt die späte Bindung erhalten: `readCredentials` unter Windows liest WSL-Credentials erst, nachdem `wslSource` die Distribution gesetzt hat (`compose.ts:192-204, 242-250`).
- **Schalter ohne Konto (Smoke-Test):** `VIBETRIBE_NO_ACCOUNT=1` schaltet auf beiden Plattformen Login-Lesen (Schlüsselbund bzw. `.credentials.json`), die `claude`-Suche und damit Usage-, Remote- und Erneuerungs-Anfragen ab. Der Bundle-Smoke-Test setzt ihn, zusammen mit temporärem `HOME`/Datenordner und `VIBETRIBE_WSL_DISTRO=none`, und läuft auf Linux (Windows-Pfad) und in der macOS-CI (`VIBETRIBE_PLATFORM=mac`). Ohne den Schalter würde der Mac-Smoke-Test über `/usr/bin/security -a <user>` den echten Login lesen (unabhängig von `HOME`) und echte Endpunkte rufen. **[Claude, nach Review]**
- **`HostKind` bekommt `mac`**, `Badge` bekommt `MAC` (`core/src/types.ts`, `store.ts`, `render/src/model.ts` `OriginBadge`). `hostKindOf` (`hub/src/normalize.ts`) bildet `os = mac` auf `mac` ab statt auf `remote`. Ein Windows-Hub bekommt keine Mac-Events (es gibt keinen Transport). Prüfungen auf `=== "remote"` (`store.ts`) behandeln `mac` als lokal, das ist gewollt.
- **Host-ID `mac` (Protokolländerung):** Der Reporter meldet heute `source.host = "mac:<hostname>"` (`protocol/src/envelope.ts:85-89`). Die Zentrale schlüsselt Sessions nach `host/sessionId` und gleicht Snapshot und Hook-Events nur bei gleichem `host` ab (`core/src/store.ts:99`). Mit verschiedenen IDs erschiene jede Mac-Session doppelt. `hostId("mac", …)` liefert deshalb künftig fest `"mac"`, und `MacSessionSource.host = "mac"`. Der Hostname ändert sich auf dem Mac mit dem Netz und taugt nicht als Schlüssel. Es gibt keinen ausgelieferten Mac-Reporter, die Änderung bricht also nichts. Die v1-Spec (§8.3, `mac:<hostname>`) und `protocol/test/envelope.test.ts` werden angepasst. **[Claude, nach Review]** Folge: Das mitgelieferte Reporter-Bundle ändert sich; Setup vergleicht `reporter.mjs` byteweise, also sieht jeder Windows-Nutzer nach dem Update einmal „Update hooks“. Das ist bewusst so (sauberes Modell statt Übersetzung im Hub, ADR 0014) und steht in den Release Notes. Ein Fingerabdruck-Test (`packages/reporter/test/fingerprint.test.ts`) schlägt künftig bei jeder Bundle-Änderung fehl, bis sie bewusst übernommen wird. **[Nutzer]**
- **Was sich an bestehenden Tests ändern darf:** Erwartungen, die eine Plattformannahme festschreiben, ändern sich bewusst: `hub/test/hostkind.test.ts` (mac → remote), `hub/test/parse.test.ts` (nur Ziffern als `procStart`), `protocol/test/envelope.test.ts` (`mac:<hostname>`), `manifest.test.ts` (nur `windows`). Alle Erwartungen zu Windows-Verhalten und alle Snapshots bleiben unverändert; neue Snapshots (`MAC`, Mac-Status-Taste) kommen nur hinzu. **[Claude]**
- `core` bleibt ohne I/O; neu sind dort nur der Wert `mac` und das Abzeichen.
- Dateigrößen-Regel (300 Zeilen in `src`) gilt: `compose.ts` im Hub hat heute 300 Zeilen; die Mac-Config gehört in eine eigene Datei.

## 6. Bausteine pro Bereich

### 6.1 Pfade und Datenordner

| Zweck | Windows (unverändert) | macOS |
|---|---|---|
| Daten, Logs (`dataDirOf`) | `%APPDATA%\vibetribe`, Logs in `logs\` | `~/Library/Application Support/vibetribe`, Logs in `logs/` **[Claude: ein Ort wie unter Windows]** |
| Token, Port-Datei, Reporter, Node-Kopie | `%USERPROFILE%\.vibetribe` | `~/.vibetribe` (Token und `config.json` `0o600` wie heute; der Ordner bekommt keine neuen Rechte) **[Claude, nach Review]** |
| Claude Desktop | `Claude-Data`, MSIX, `%APPDATA%\Claude` | `~/Library/Application Support/Claude` **[Probe]** |
| Claude-Code-Sessions | `%USERPROFILE%\.claude\sessions` | `~/.claude/sessions` |
| Stream Deck | `%APPDATA%\Elgato\StreamDeck\{Plugins,ProfilesV3}` | `~/Library/Application Support/com.elgato.StreamDeck/{Plugins,ProfilesV3}` **[Probe]** |

- Pfade entstehen mit `join` der jeweiligen Plattform. `readSessionFile` in `hub/src/sessions/sources.ts:84` (`${dir}\\${pid}.json`) teilen sich Windows- und WSL-Quelle; dort wird ausdrücklich `win32.join` verwendet (nicht `join` aus `node:path`, das auf der Linux-CI `/` liefert und Windows-Tests ändern würde). Die Mac-Quelle liest mit `posix.join`. `credentialPaths` (`ports.ts:197`, `win32.join`) bleibt Windows-only. **[Claude, nach Review]**
- Background-Jobs (`background.json`), Pipelines (`pipelines.json`), GitLab-Kopie (`gitlab-settings.json`) und Usage-Cache liegen im Datenordner der Plattform.

### 6.2 Lokale Sessions (`sessions:mac`)

- Neue Klasse `MacSessionSource` (keine Wiederverwendung der FILETIME-basierten `WindowsSessionSource`): `name = "sessions:mac"`, `host = "mac"` (§5), `hostKind = "mac"`. Sie liest `~/.claude/sessions/<pid>.json` und prüft Lebendigkeit mit `isProcessAlive`. **[Claude]**
- **Parser:** `procStartOf` (`hub/src/sessions/parse.ts:21-27`) nimmt heute nur Ziffern an und würde den Mac-Wert verwerfen (keine einzige Mac-Session). Er nimmt künftig zusätzlich genau das `lstart`-Format an (`^[A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4}$`). Windows und WSL bekommen weiter nur Ziffern-Werte; ihre Quellen prüfen das Format ohnehin über FILETIME bzw. Ticks. **[Claude, nach Review]**
- **Prozess-Identität [Probe]:** `procStart` ist auf dem Mac ein Text im Format von `ps -o lstart=`, in UTC und im C-Locale (`Sun Dec  6 18:48:07 2026`). Er stimmte bei allen geprüften Sessions **exakt** mit `LC_ALL=C TZ=UTC /bin/ps -o lstart= -p <pid>` überein, auch bei einer CLI-Session, die mit `LANG=de_DE.UTF-8 LC_ALL=de_DE.UTF-8` gestartet wurde (`entrypoint=cli`). Die Quelle vergleicht deshalb Texte exakt, wie die WSL-Quelle (keine Toleranz).
- **`ps`-Aufruf:** gebündelt für alle lebenden, noch unbekannten pids (`/bin/ps -o pid=,lstart= -p a,b,c`), absoluter Pfad, `execFile` ohne Shell, Zeitlimit wie bei `windowsCreationTimes`. Die Umgebung des Kindprozesses setzt **`LC_ALL=C` und `TZ=UTC`**: mit deutscher Locale schreibt `ps` sonst `So.  6 Dez. …` **[Probe, Review]**, und ein aus der Shell gestartetes Stream Deck erbt `LANG`. Ausgabe nur am Zeilenende trimmen (das doppelte Leerzeichen vor einstelligen Tagen gehört dazu). Eine pid über dem System-Maximum lässt den ganzen Aufruf mit Exit 1 scheitern; deshalb filtert `isProcessAlive` vorher, und fehlende pids in der Ausgabe gelten als „unbekannt“.
- Die Datei trägt zusätzlich `pidDomain = "darwin"`. Der Builder darf sie als zusätzliche Prüfung nutzen; Pflicht ist sie nicht.
- Zwischenspeicher, `lastGood`, `UNRESOLVED_TTL_MS` und das Verhalten bei verschwundenen Dateien wie in der Windows-Quelle.

### 6.3 Login, Limits, Remote

- **[Probe]** Claude Code speichert den Login auf dem Mac im Schlüsselbund, nicht in `~/.claude/.credentials.json` (die Datei gibt es nicht). Eintrag: Klasse `genp`, Dienst `Claude Code-credentials`, Konto = macOS-Benutzername, `login.keychain-db`. Der Inhalt hat dasselbe JSON wie die Windows-Datei (`claudeAiOauth.{accessToken, refreshToken, expiresAt, …}`), `pickCredentials` passt unverändert.
- **[Probe]** Die ACL des Eintrags vertraut genau `/usr/bin/security` (Partition `apple-tool:`). Aus dem echten Plugin-Prozess lieferte `/usr/bin/security find-generic-password -s "Claude Code-credentials" -a <user> -w` den Wert in etwa 30 ms, **ohne Dialog**. Ein Zugriff über Security.framework (natives Addon) würde dagegen einen Dialog auslösen (Anti-Ziel 3).
- `readCredentials` auf dem Mac: `/usr/bin/security find-generic-password -s "Claude Code-credentials" -a <os.userInfo().username> -w` (absoluter Pfad, `execFile`, keine Shell, stdin geschlossen, Zeitlimit 5 s); stdout geht nur an `pickCredentials`, nie ins Log. Zusätzlich wird `~/.claude/.credentials.json` gelesen, falls vorhanden; `pickCredentials` wählt wie heute den Eintrag mit dem spätesten `expiresAt`. Fehlschlag: `null`, Logzeile nur mit Exit-Code. **[Claude]**
- **Hex-Ausgabe:** `-w` gibt den Wert als Hex aus, wenn er nicht druckbare oder Nicht-ASCII-Bytes enthält. Ist die Ausgabe eine reine Hex-Zeichenfolge gerader Länge und kein gültiges JSON, wird sie dekodiert und dann geparst. **[Claude, nach Review]**
- **Ein Leser, gedrosselt:** `readCredentials` läuft heute für Remote alle 20 s (`remote/poller.ts`), dazu Usage und Erneuerung. Auf dem Mac wird das Ergebnis des Schlüsselbunds deshalb 60 s zwischengespeichert (außer direkt nach einer Erneuerung), und nach einem Fehlschlag oder Zeitlimit liest VibeTribe den Schlüsselbund erst nach 5 min wieder. **[Claude, nach Review]**
- **Gesperrter Schlüsselbund [Probe, Nutzer]:** Bei gesperrtem Schlüsselbund zeigt `find-generic-password … -w` aus dem Plugin-Prozess einen macOS-Dialog mit Passwortfeld (auch `security show-keychain-info`). Deshalb prüft VibeTribe vor jedem Lesen den Sperrzustand ohne Dialog: `/usr/bin/osascript -l JavaScript -e <skript>` mit `SecKeychainCopyDefault` und `SecKeychainGetStatus` (Bit `1` = entsperrt; gemessen: offen `7`, gesperrt `2`, unter 1 s, kein Dialog, keine Automation-Berechtigung, weil keine Apple Events). Nur bei entsperrtem Schlüsselbund wird gelesen. Gesperrt, Fehler oder Zeitlimit (5 s) der Prüfung: kein Lesen, Ergebnis wie fehlende Credentials („Sign in“), eine Logzeile pro Wechsel, nächste Prüfung frühestens nach 60 s. Die Prüfung gehört zum gedrosselten Leser oben (sie läuft nur, wenn wirklich gelesen würde). Für den GitLab-Token (§6.8) gilt die Sperrprüfung ebenso, die 60-s-Drosselung aber nicht: Seine Zugriffe löst der Nutzer selbst aus, daher prüft der Token-Speicher den Sperrzustand vor jedem Zugriff neu.
- Token-Erneuerung (`claude -p /cost`, `TokenRefresher`) wie unter Windows; Claude Code schreibt den erneuerten Token selbst in den Schlüsselbund.
- Remote-Sessions, Usage, Extra: unverändert, sie brauchen nur `readCredentials`.

### 6.4 `claude`-CLI und Anmeldung

- **[Probe]** GUI-Prozesse bekommen von launchd nur `PATH=/usr/bin:/bin:/usr/sbin:/sbin`; das Plugin sieht `claude` dort nicht. (Startet man Stream Deck per `open` aus einem Terminal, erbt es dessen `PATH`: beim Testen nicht verwechseln.)
- Suche auf dem Mac, erster ausführbarer Treffer: `~/.local/bin/claude` (Standard-Installer, Symlink auf `~/.local/share/claude/versions/<v>` **[Probe]**), `~/.claude/local/claude`, `/opt/homebrew/bin/claude`, `/usr/local/bin/claude`. Kein Treffer: keine Login-Shell-Abfrage in dieser Version, Verhalten wie heute „claude not found“ (Erneuerung aus, `Sign in` öffnet die Anleitung). **[Claude: keine Shell, kein Hängen]**
- Die Suche ist synchron und schnell (nur `stat`), sie darf vor `connect()` laufen.
- **Anmeldung:** VibeTribe schreibt bei jedem Druck `~/.vibetribe/sign-in.command` atomar neu (`0o700`) und öffnet sie mit `/usr/bin/open -a Terminal <datei>`. Inhalt: `#!/bin/sh`, `unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN` (wie `refreshEnv` unter Windows, `usage/cli.ts:20-28`; Terminal startet die Datei mit der Umgebung der Login-Shell), dann `exec '<claude>' auth login`, der Pfad in einfachen Anführungszeichen mit `'\''`-Escaping. Kein AppleScript, deshalb keine Automation-Rückfrage. Die Datei hat dieselbe Vertrauensstufe wie `reporter.mjs` im selben Ordner. **[Claude, nach Review]** Ob Terminal die Datei ohne Rückfrage ausführt, ist eine Prüfung am Gerät (§12).

### 6.5 Sprung

- **[Probe]** Das SDK-`openUrl` lehnt `claude://` auf dem Mac ab: Stream Deck hält den Link für einen eigenen Deep Link (`ESDDeepLinksHandler::HandleLink … Unhandled command`). Wie unter Windows öffnet das Plugin selbst.
- Neuer Adapter `JumpOpener` für den Mac: `/usr/bin/open -b com.anthropic.claudefordesktop <url>` über `spawn` mit absolutem Pfad, ohne Shell, nur nach `isJumpUrl`. `-b` stellt sicher, dass kein anderes Programm, das `claude://` registriert hat, den Link bekommt. Ist Claude Desktop nicht installiert, endet `open` mit Fehler → `failed`. `jumpUrlFor`, `JumpResult`, Flash und „gesehen“ bleiben unverändert. Headless und Tests: nur Logging bzw. falsches `spawn` (Regel wie bei `createRundll32Opener`). **[Claude, nach Review]**
- `claude://` gehört auf dem Mac `Claude.app` (`com.anthropic.claudefordesktop`). **[Probe]** `open` mit `claude://claude.ai/code/local_<uuid>` und mit `claude://claude.ai/epitaxy/local_<uuid>` (eigene Session) endet mit Exit 0, Claude im Vordergrund. `isJumpUrl` erlaubt nur `epitaxy/local_…` und `code/session_…` (`jump/target.ts:12`). Dass der `epitaxy`-Link eine **andere** Session öffnet, ist die erste Prüfung am Gerät vor Schritt 4 (§12).
- Webseiten (`openWebPage`, Anleitung, `/debug`) gehen weiter über das SDK-`openUrl` (https).

### 6.6 Claude Desktop (Pins, gesehen)

- **[Probe]** Ordner `~/Library/Application Support/Claude`. Pins wie unter Windows in `claude_desktop_config.json` → `preferences.epitaxyPrefs["dframe-local-slice"].pinnedOrder`; Desktop-Sessions in `claude-code-sessions/<uuid>/<uuid>/local_<uuid>.json` mit `lastFocusedAt`, `cliSessionId`.
- **[Probe]** `hostSessionId` in `~/.claude/sessions/<pid>.json` ist die Desktop-ID `local_<uuid>`, wie unter Windows.
- `desktopDirs` bekommt eine Mac-Variante; `readDesktopPins`, `DesktopFocus`, `desktopSessionRoots` und `checkDesktop` bleiben unverändert, sofern sie nur `join` nutzen (vom Builder zu prüfen).

### 6.7 Hooks und Reporter-Setup

- Der Reporter erkennt den Mac schon (`detectHost` → `os: mac`), das Protokoll kennt `mac`.
- `install()` lehnt heute nur `linux` ohne WSL ab (`reporter/src/setup/install.ts:149`); `darwin` kommt schon durch und bekommt über `ensureToken` einen Token. Die eigentliche Arbeit steckt im fest verdrahteten `.exe`: `NODE_COPY` (`install.ts:125`), `node-${version}.exe` (`install.ts:161`), die Doku von `copyNode` (`install.ts:33`) und `windowsSetup`, das `platform: "win32"` fest übergibt (`plugin/src/setup/windows.ts:43, 54`). Wie unter Windows schreibt das Plugin den Reporter aus seinem Code nach `~/.vibetribe/reporter.mjs` und kopiert Stream Decks Node, weil deren Ordner die Version trägt (`…/com.elgato.StreamDeck/NodeJS/<ver>/node` **[Probe]**) und mit App-Updates wechselt.
- Kopie heißt `node-<version>` (ohne `.exe`), Rechte `0o755`. **[Probe]** Eine per `copyFileSync` aus dem Plugin erzeugte Kopie der Stream-Deck-Node (offizielle Node.js-Binary, Developer ID `HX7739G8FX`, hardened runtime, keine Quarantäne) startet. Die Regeln zum Behalten und Löschen alter Kopien gelten wie unter Windows; das Muster `NODE_COPY` wird plattformabhängig. Die Nutzer-Node (mise, nvm, Homebrew) wird nicht benutzt: sie liegt nicht im `PATH` des Plugins.
- Hook-Befehle in `settings.json`: Hooks nutzen `command` + `args` (`reporter/src/setup/settings.ts:77-82`), da gibt es kein Quotierungsproblem. Die Statusline setzt beide Pfade in doppelte Anführungszeichen (`settings.ts:156-158`): Leerzeichen gehen, `$`, Backtick und `"` im Benutzerordner nicht, und `slashes()` (`install.ts:50`) würde einen Backslash umschreiben. Für macOS-Benutzerordner ist das unrealistisch; Setup lehnt solche Pfade auf dem Mac mit Meldung ab, statt sie falsch zu schreiben. **[Claude, nach Review]**
- Das Windows-Muster `NODE_COPY` bleibt genau `.exe`. Das Mac-Muster `node-<version>` trifft auch eine liegengebliebene `node-….vibetribe.tmp` (`fsops.ts:29`); das ist harmlos.
- Kein Git-Bash-Thema auf dem Mac (`detectGitBash` gibt `null`).
- `SetupController` auf dem Mac: `findDistro` liefert sofort `null`, WSL-Knöpfe bleiben verborgen. Der Property Inspector bekommt die Plattform mitgeteilt: `SetupView.windows` (`setup/controller.ts:9`), „Set up Windows first.“ (`controller.ts:157`), `windows.ts:70-71` und `ui/vibetribe.html:70, 119` sprechen heute von Windows.

### 6.8 GitLab-Token im Schlüsselbund

- Neuer Token-Store hinter derselben Schnittstelle wie `GitlabTokenStore` (`save(origin, token)`, `load(origin)`, `clear()`). Heute hängen `plugin.ts:27,137` und der Controller (`gitlab/controller.ts:14,48`) an der konkreten Klasse; der Builder zieht die Schnittstelle heraus. Eintrag: Dienst `dev.h2k.vibetribe.gitlab`, Konto = GitLab-Origin (bindet den Token an den Server, wie heute der DPAPI-Inhalt). **[Claude]**
- **`clear()` ohne Origin:** Der Controller ruft `clear()` nach einem Adresswechsel, wenn schon die neue Origin in den Einstellungen steht (`controller.ts:149-154, 323-325`). Der Mac-Store löscht deshalb **alle** Einträge des Dienstes (`delete-generic-password -s <dienst>` entfernt einen Treffer pro Aufruf: wiederholen, bis keiner mehr da ist, höchstens 20-mal). Die Schnittstelle und der Windows-Controller bleiben unverändert. **[Claude, nach Review]**
- **Schreiben [Probe]:** `/usr/bin/security -i`, der Befehl `add-generic-password -s <dienst> -a "<origin>" -w "<token>"` geht über **stdin**; in `ps` steht nur `/usr/bin/security -i`. Mit einem Dummy-Wert geprüft. `save` löscht vorher alle Einträge des Dienstes (wie `clear()`) und legt dann **ohne `-U`** einen frischen Eintrag mit frischer Zugriffsliste an; bleibt ein alter Eintrag stehen, schreibt es nicht. Vor dem Schreiben prüft der Store den Token gegen ein strenges Muster (`^[\x21-\x7e]{1,512}$`, also druckbares ASCII ohne Leerraum, höchstens 512 Zeichen, und ohne `"`, `'` und `\`; GitLab-Tokens bestehen aus `[A-Za-z0-9_.-]`) und die Origin gegen `^https://[A-Za-z0-9.-]+(:\d{1,5})?$` (und `new URL(origin).origin === origin`); sonst ruft er `security` gar nicht auf und meldet `not_saved`. Der Property Inspector zeigt dafür, wie bei jedem anderen Fehlschlag (gesperrter Schlüsselbund, Schreibfehler, Vergleich), nur das allgemeine „Token not saved“; eine eigene Meldung für ein abgelehntes Zeichen gibt es nicht, das ist akzeptiert. **[Claude, bei der Umsetzung]** Die Origin ist immer die Ausgabe von `URL.origin` (`token-store.ts:143-150`) und steht ebenfalls in Anführungszeichen. **Erfolg** gilt erst, wenn ein anschließendes `find-generic-password … -w` denselben Wert liefert; stdout und stderr von `security -i` werden verworfen. Der Controller verlässt sich darauf, dass `not_saved` „nichts geschrieben“ heißt (`controller.ts:212-222`); scheitert der Vergleich, löscht der Store den Eintrag und meldet `not_saved`. **[Claude, nach Review]**
- **Lesen:** `/usr/bin/security find-generic-password -s <dienst> -a <origin> -w` (Hex-Ausgabe wie in §6.3); **Löschen:** `delete-generic-password`. **[Probe]** Ein so angelegter Eintrag vertraut `/usr/bin/security`, Lesen geht ohne Dialog. Beim Lesen und Löschen steht die Origin in argv; sie ist nicht geheim, das ist akzeptiert (in Logs bleibt sie weiter weg, wie beim heutigen Store).
- Der Token erscheint nie in argv, Log, Debug-Seite oder Stream-Deck-Einstellungen (Anti-Ziel 4 der GitLab-Spec gilt weiter).
- **Gesperrt beim Start:** Ist der Schlüsselbund beim Start des Plugins gesperrt (oder der Zustand unbekannt), liest der Store nichts; der Controller hält den Token für fehlend, der Property Inspector zeigt „No token saved.“ und die Pipeline-Tasten „Set token“, bis sich die GitLab-Einstellungen ändern oder das Plugin neu startet. Ein erneutes Lesen nach dem Entsperren gibt es in dieser Version nicht (README nennt die Grenze). **[Claude, bei der Umsetzung]**
- Grenze (dokumentieren): Jeder Prozess des Nutzers, der `/usr/bin/security` aufruft, kann den Eintrag lesen. Das ist dieselbe Schutzstufe wie beim Claude-Login selbst und entspricht DPAPI `CurrentUser` unter Windows.

### 6.9 Manifest, Build, Deploy, Werkzeuge

- `manifest.json`: `OS` bekommt `{ "Platform": "mac", "MinimumVersion": "13" }` (Stream Deck verlangt macOS 13 **[Probe]**). `Nodejs.Version` bleibt `24`, `Software.MinimumVersion` bleibt `7.1`. `manifest.test.ts` prüft beide Plattformen.
- `deploy.sh` ist heute WSL-only gebaut (`cmd.exe`, `wslpath`, Laufwerksprüfung, Zeilen 33-45; Test-Naht `VIBETRIBE_DEPLOY_APPDATA_WIN`). Mac-Zweig mit eigener Test-Naht (z. B. `VIBETRIBE_DEPLOY_PLUGINS_MAC`), Ziel `~/Library/Application Support/com.elgato.StreamDeck/Plugins/dev.h2k.vibetribe.sdPlugin`. Neustart der App bleibt Sache des Nutzers bzw. mit Zustimmung (`osascript -e 'quit app "Elgato Stream Deck"'`, meldet `-128`, beendet aber **[Probe]**; Start ohne geerbte Umgebung, z. B. aus dem Dock oder `env -i HOME=… USER=… open -a "Elgato Stream Deck"`).
- `profile-files.ts`: Mac-Pfad für `ProfilesV3`; die Sperre „App läuft“ prüft auf dem Mac den Prozess `/Applications/Elgato Stream Deck.app/Contents/MacOS/Stream Deck` **[Probe]**.
- `pnpm drift`: Mac-Variante für Desktop-Ordner, Pins, Desktop-Session-Dateien, Session-Dateien (Mac), Login (nur „Eintrag vorhanden, Feldnamen passen“, nie Werte), Format von `procStart` für lebende pids, Session-Liste, Usage, Port-Datei, Plugin-Ordner. WSL-Zeilen entfallen. `plugin/scripts/gitlab-drift.ts:19-58` liest den GitLab-Token heute über PowerShell und bekommt einen Schlüsselbund-Zweig.
- `e2e:live`, `windows-side`, `probe-dpapi` und andere reine Windows-Skripte: auf dem Mac mit klarer Meldung überspringen oder eine Mac-Variante, wo es billig ist (§14).
- `hub.mjs` (`hub/src/main.ts`) läuft auf beiden Plattformen über dieselbe Wahl (§5).

### 6.10 Status-Taste auf dem Mac

- Heute zeigt sie die feste Liste `WIN`, `WSL`, `REM`, `LIM` und mit GitLab `CI` als fünfte Zeile (`plugin/src/deck/tiles.ts:82-87`). Der Renderer zeichnet höchstens fünf Zeilen und hat Lagen für vier und fünf (`render/src/comfortable.ts:245-253`, `compact.ts:198-207`); `homeHealth` (`tiles.ts:225-229`) nutzt dieselbe Liste.
- Eine zusätzliche Zeile `MAC` für alle würde `CI` hinausschieben und die Windows-Bilder ändern (Anti-Ziel 1). Die Liste kommt deshalb pro Plattform aus der Composition Root (§4).
- **Mac: `MAC`, `REM`, `LIM`**, mit GitLab zusätzlich `CI`. **[Nutzer]** Es gibt keine WSL-Zeile auf dem Mac.
- Dafür braucht der Renderer eine neue Lage für drei Zeilen (comfortable und compact); die Lage für vier Zeilen (`MAC`, `REM`, `LIM`, `CI`) gibt es schon. Neue Snapshots kommen hinzu, `pnpm tiles:measure` und der Skill `tile-check` gelten (die Referenz-SVGs aus Claude Design haben keine 3-Zeilen-Lage: Abstände nach dem Muster der bestehenden Lagen, der Builder legt sie fest und zeigt sie dem Nutzer in der Galerie). Windows-Bilder bleiben unverändert.

## 7. Fehler

- Schlüsselbund nicht lesbar (Eintrag fehlt, gesperrt, Zeitlimit): wie fehlende Credentials heute → `Sign in` auf den Limit-Tasten, Logzeile mit Exit-Code.
- `ps` scheitert: betroffene pids gelten als „unbekannt“ (wie heute bei fehlender Creation Time), Quelle bleibt gesund, wenn die Datei-Liste lesbar ist.
- `open` startet nicht: `JumpResult = failed`, wie heute.
- Stream-Deck-Node fehlt oder Kopie startet nicht: Setup meldet den Fehler im Property Inspector, `settings.json` bleibt unverändert (Regel aus `install`).
- Unbekannter Wert in `VIBETRIBE_PLATFORM`: Logzeile, Wahl wie ohne Variable (§5).
- Schlüsselbund gesperrt oder Zeitlimit: wie fehlende Credentials, erneuter Versuch frühestens nach 5 min (§6.3).

## 8. Tests und CI

- Jeder Mac-Adapter bekommt Tests mit Fakes (falsches `spawn`/`execFile`, temporäre Ordner), wie die Windows-Adapter. Kein Test ruft `/usr/bin/security`, `/usr/bin/open` oder `ps` echt auf; kein Test liest den echten Schlüsselbund oder echte Mac-Ordner (Anti-Ziel 5). Die harten Regeln in `AGENTS.md` und `.claude/rules/testing.md` werden um die Mac-Pfade, den Schlüsselbund und `open` erweitert.
- Der Port-Guard (`test/real-ports-guard.mjs`) gilt unverändert.
- **Schriften [Probe]:** Unter macOS fehlt DejaVu am Linux-Pfad; resvg fällt auf Systemschriften zurück und misst japanische Titel breiter. Folge: `render/test/fuzz.test.ts` (comfortable, compact) ist auf dem Mac rot, vermutlich auch `pnpm tiles:measure`. `render/src/png.ts` sucht DejaVu deshalb zusätzlich an den üblichen Mac-Orten (`~/Library/Fonts`, `/Library/Fonts`, Homebrew), und `docs/development.md` nennt `brew install --cask font-dejavu`. Ohne DejaVu bleibt das heutige Verhalten. **[Claude]**
- CI: Matrix um `macos-latest` erweitern (`CI=true pnpm check`, mit installiertem DejaVu). `ubuntu-latest` bleibt.
- Bundle-Smoke-Test (`plugin/test/manifest.test.ts:196-258`): läuft auf Linux wie heute (Windows-Pfad) und in der macOS-CI mit `VIBETRIBE_PLATFORM=mac`, in beiden Fällen mit `VIBETRIBE_NO_ACCOUNT=1`, temporärem `HOME` und Datenordner (§5). Der Pfad des Logs, das der Test liest (`manifest.test.ts:245`), folgt der Plattform.
- Die CI auf macOS braucht DejaVu **vor** `pnpm check`: `HAS_DEJAVU` wird beim Import ausgewertet (`render/src/png.ts:13`).

## 9. Doku und Store

- README: Plattformen Windows und macOS; Setup-Abschnitt für den Mac; DPAPI-Hinweis um Schlüsselbund ergänzen; Roadmap-Punkt „agent for macOS“ ersetzen.
- `docs/marketplace/listing.md`, Store-Version mit Plattform Mac, neue Screenshots nur wo sich etwas sichtbar unterscheidet.
- `AGENTS.md` (Abschnitt Environment: Repo auch nativ auf dem Mac), `docs/development.md` (Mac-Befehle, `corepack pnpm`), betroffene `.claude/rules/`.
- v1-Spec: §1.1, §2.1, §4.1, §8.4, §9 verweisen auf dieses Dokument; Plan 5 als ersetzt markieren.
- ADR 0014 „macOS as a second platform“: Plattform-Naht an den Composition Roots, Schlüsselbund über `/usr/bin/security`, Plan 5 verworfen.

## 10. Reihenfolge der Umsetzung

Jeder Schritt mit eigenen Tests, `pnpm check` grün auf Linux und Mac. Gebaut wird auf dem Mac. Der Nutzer prüft am Windows-Deck zweimal: nach Schritt 2 (Umbau der Verdrahtung, größtes Risiko für Windows) und vor der Store-Version. Dazwischen sichern die Tests. **[Nutzer]**

0. Prüfung am Gerät: gesperrter Schlüsselbund (§6.3, §12). Ergebnis entscheidet, ob Schritt 2 wie beschrieben gebaut wird.
1. Fundament: Plattform-Objekt und `VIBETRIBE_PLATFORM`, `HostKind`/`Badge` `mac`, Host-ID `mac` im Protokoll, Pfad in `sources.ts`, gemeinsame Hub-Config herausziehen, Datenordner, `VIBETRIBE_NO_ACCOUNT`, DejaVu-Suche, CI-Matrix.
2. Manifest und Deploy auf den Mac; Plugin startet auf dem Mac (`macHubConfig` mit Remote und Limits über den Schlüsselbund), Status-Taste nach §6.10. Danach am Gerät: Kacheln (Schrift, Abschneiden), mitgelieferte Profile und `switchProfile`.
3. Lokale Mac-Sessions (`sessions:mac`, Abzeichen `MAC`).
4. Sprung (`/usr/bin/open`).
5. Hook-Setup auf dem Mac (Node-Kopie, Reporter, Property Inspector ohne WSL).
6. Claude Desktop: Pins und „gesehen“.
7. `claude`-CLI: Erneuerung und Anmeldung.
8. GitLab-Token im Schlüsselbund.
9. `pnpm drift` und Skripte, Doku, ADR, Store.

## 11. Erfolgskriterien

1. Auf einem Mac ohne Windows: Store-Paket installieren, „Set up hooks“, und eine neue Claude-Code-Session (CLI oder Desktop) erscheint mit `MAC` und dem richtigen Zustand.
2. Druck auf eine Desktop-Session öffnet genau diese Session in Claude Desktop.
3. 5h, Woche und Extra zeigen Werte ohne jeden macOS-Dialog.
4. Unter Windows sind Verhalten und Bilder unverändert: alle Snapshots und alle Tests zu Windows-Verhalten unverändert grün (die bewusst geänderten Plattform-Erwartungen nennt §5), Prüfung am Windows-Deck.

## 12. Prüfungen am Gerät (Mac)

In dieser Reihenfolge, jeweils einmal; die ersten drei hängen an Schritten von §10:

- **Vor Schritt 2 (erledigt 2026-12-06):** gesperrter Schlüsselbund zeigt beim Lesen einen Dialog; die JXA-Statusprüfung nicht (§6.3). Offen: einmal aus dem echten Plugin prüfen, dass die Statusprüfung dort ebenfalls ohne Dialog läuft, und nach einem Neustart des Macs.
- **Nach Schritt 2:** Kacheln auf dem Mac-Deck (Schrift Arial statt Segoe UI: Abschneiden, Konturtext, Abzeichen); die mitgelieferten `.streamDeckProfile` (unter Windows exportiert) installieren sich, `switchProfile` funktioniert.
- **Vor Schritt 4:** `open -b com.anthropic.claudefordesktop "claude://claude.ai/epitaxy/local_<uuid>"` springt zu einer **anderen** als der gerade offenen Session und setzt `lastFocusedAt`.
- Lokale Session mit Remote Control erscheint nur einmal. `LocalBridges` gleicht plattformneutral über `bridgeSessionId` ab (`remote/local-bridges.ts:20-24`) und funktioniert für `mac`, sobald die Host-ID stimmt (§5). Ob die Mac-Datei das Feld bei aktivem Remote Control trägt, ist ungeprüft; bis dahin ist ein Paar `MAC` + `REM` möglich.
- Hooks aus einer echten Session erreichen den Hub (`claude -p` in einem Wegwerf-Ordner, nur mit Zustimmung und `--spend-tokens`).
- `sign-in.command` öffnet Terminal ohne Rückfrage.
- GitLab-Token speichern, lesen, löschen über den Property Inspector.
- Plugin-Start nach einem Stream-Deck-Update (neue Node-Version → neue Kopie, alte bleibt nach den Regeln).

## 13. Risiken und Annahmen

- Claude Code ändert Dienstnamen oder Format des Schlüsselbund-Eintrags → `pnpm drift` meldet es (Login-Zeile).
- `procStart`-Format ändert sich (z. B. lokale Zeit statt UTC) → Sessions verschwinden als „nicht verifiziert“; `pnpm drift` vergleicht das Format für lebende pids.
- Elgato ändert den Speicherort der Node (`NodeJS/<ver>/node`) → Setup nutzt ohnehin `process.execPath`, nur der Pfad im Text ändert sich.
- Store-Prüfung für macOS kann eigene Anforderungen haben (z. B. Signatur, Größe) → früh mit einer Testversion klären.

## 14. Herkunft der Änderungen in Revision 2

Ein kritisches Review (Fable, 2026-12-06) hat Revision 1 gegen den Code geprüft. Daraus kommen: Host-ID `mac` statt `mac:<hostname>` (sonst jede Session doppelt), der angepasste `procStart`-Parser, `LC_ALL=C` beim `ps`-Aufruf, das Plattform-Objekt mit `VIBETRIBE_PLATFORM` statt „andere Plattform bricht ab“, der Schalter `VIBETRIBE_NO_ACCOUNT` für den Smoke-Test, die Status-Taste pro Plattform, Hex-Ausgabe, Drosselung und Lese-Prüfung beim Schlüsselbund, `clear()` des Mac-Token-Stores, `unset` im Anmelde-Skript, `open -b`, die Liste bewusst geänderter Tests und die korrigierten Aussagen zu `install()` und den Ordnerrechten. Nachgemessen am Mac: `procStart` ist auch bei einer CLI-Session mit deutscher Locale im C-Format.

## 15. Dem Builder überlassen

- Namen und Schnitt der neuen Dateien und Funktionen, solange §5 gilt.
- Ob `pidDomain` zusätzlich geprüft wird.
- Welche Windows-Skripte auf dem Mac eine Variante bekommen und welche nur übersprungen werden.
- Genaue DejaVu-Suchorte und die Installation in der CI.
- Texte im Property Inspector, solange sie nichts Falsches über die Plattform sagen.
