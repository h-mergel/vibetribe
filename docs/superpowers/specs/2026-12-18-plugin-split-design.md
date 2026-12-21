# VibeTribe – Aufteilung in VibeTribe Code und VibeTribe CI (Design)

- **Stand:** 2026-12-18, Revision 3 (nach Builder-Check und Review), Entwurf zur Freigabe
- **Bezug:** [Design-Spezifikation v1](2026-10-10-vibetribe-design.md), [GitLab-Pipelines](2026-12-05-gitlab-pipelines-design.md) (Verhalten bleibt gültig, nur der Ort ändert sich), ADR 0001, 0005, 0013 (wird durch ein neues ADR ersetzt)
- **Kennzeichnung:** **[Nutzer]** hat der Nutzer entschieden. **[Vorschlag]** ist ein Vorschlag aus dem Gespräch, den der Nutzer nicht verworfen hat. **[Claude]** hat Claude entschieden; der Builder darf es nur mit Begründung ändern. Was in §11 steht, ist dem Builder überlassen.

## 1. Warum

VibeTribe hat den Fokus verloren: Ein Plugin enthält heute Claude Code, opencode und GitLab-Pipelines. **[Nutzer]** Jedes Plugin soll eine klare Aufgabe haben:

- **VibeTribe Code:** Wer von meinen Coding-Agenten braucht mich, seit wann, und ein Druck öffnet die Session. Dazu Limits und Extra Usage.
- **VibeTribe CI:** Was ist in meinen Pipelines rot oder wartet, und ein Druck öffnet das Problem.

Der Nutzer braucht CI selbst; der Store-Eintrag ist ein Bonus, muss aber trotzdem gut gemacht sein und gut funktionieren. **[Nutzer]** Die starke Kopplung von GitLab an gemeinsame Dateien ist ein Versäumnis, das ohnehin behoben werden soll. **[Nutzer]**

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**

1. Zwei Stream-Deck-Plugins aus einem Repo: VibeTribe Code und VibeTribe CI. **[Nutzer]**
2. Geschnitten wird nach Aufgabe, nicht nach Anbieter. Anbieter (Claude, opencode, GitLab, später GitHub) sind Quellen innerhalb ihres Plugins, nie eigene Plugins, damit eine Übersicht alle Anbieter einer Aufgabe zeigt. **[Nutzer]**
3. Saubere Architektur ohne Overengineering. **[Nutzer]** Wiederverwendung über gemeinsame Bibliotheken, die jedes Plugin in seiner eigenen Composition Root zusammensteckt; kein Plugin-Framework mit Strategien. **[Vorschlag]**
4. Nach der Aufteilung erwähnt keine gemeinsame Datei mehr GitLab, Pipelines oder CI, und keine Datei von CI kennt Sessions, Claude oder opencode. **[Claude]**
5. Andere können weitere Stream-Deck-Geräte ergänzen. **[Nutzer]** Ein Gerät nur mit Tasten (XL, Mini, Neo, die Tasten des +) ist eine Zeile in der Gerätetabelle plus eine Belegung je Plugin, ohne Änderung an Domäne, Deck-Logik oder `render`. Neue Arten von Bedienelementen (Regler, Streifen) brauchen Arbeit in den Plugins und eine eigene Spec (§4.4). **[Claude, nach Review]**
6. GitLab verhält sich in VibeTribe CI für den Nutzer wie heute (Tasten, Farben, Atmen, Sprungziel, Takt, Fehleranzeigen, Token-Schutz, Windows und Mac), mit den Abweichungen in §6. **[Vorschlag: nur Trennung]**
7. Die Einrichtung des Nutzers zieht ohne Neueingabe mit: Adresse, Projekte, Token und gesehen-Marken gelten in CI weiter (§6.4). **[Claude]**

**Nicht-Ziele**

- GitHub oder ein anderer CI-Anbieter. Kommt in einer eigenen Spec auf der hier entstehenden Pipeline-Quellen-Schnittstelle. **[Vorschlag]**
- Stream Deck + oder ein anderes Gerät außer dem MK.2. Diese Spec schafft nur die Struktur dafür (§4.4); das Stream Deck + kommt in einer eigenen Spec, am besten mit dem Autor des Forks, der es am Gerät prüfen kann. **[Nutzer]**
- Eine allgemeine Anbieter-Schnittstelle für Sessions in Code. Claude und opencode bleiben, wie sie heute angebunden sind. **[Claude]**
- Eine Übergangsversion oder Migration für bestehende Store-Nutzer. Etwa 70 Downloads; ein Hinweis in den Release Notes und im README reicht. **[Nutzer]**
- Neue Funktionen in Code oder CI.
- Ein eigener Support-Kanal oder ein eigenes Repo für CI. Beide Plugins verweisen auf dasselbe GitHub-Repo. **[Nutzer]**
- Ein gemeinsamer Prozess, Hub oder Nachrichtenweg zwischen den Plugins.

**Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)**

1. Eine Plugin-Laufzeit, in die Anbieter als Strategien eingesteckt werden, oder Erweiterungspunkte für Anbieter, die es noch nicht gibt.
2. CI schleppt Hub, Port, Port-Datei, Reporter oder Hook-Setup mit.
3. Code verhält sich für Claude- und opencode-Nutzer anders als heute, außer dem Wegfall von GitLab.
4. Die Pipeline-Tasten des Nutzers sind nach dem Wechsel schlechter als heute (langsamer, öfter leer, schlechtere Fehleranzeige).

## 3. Ansätze

| Ansatz | Kern | Abwägung |
|---|---|---|
| **A (gewählt)** | Gemeinsame Bibliotheken, zwei schlanke Plugin-Pakete; CI ohne Hub, der Poller läuft im Plugin-Prozess | Größter Umbau, aber die Kopplung ist danach wirklich weg und jedes Plugin enthält nur, was es braucht. |
| B | CI startet den Hub mit eigenem Port und nur der GitLab-Quelle | Weniger Umbau, Debug-Seite und Doctor sofort da. CI trägt Port, HTTP und Session-Logik mit; die Mischung bleibt im Hub. |
| C | Ein Plugin-Paket, zwei Manifeste, die Composition Root entscheidet nach UUID | Am billigsten. Kopplung bleibt vollständig, jedes Plugin enthält den Code des anderen. |

**[Nutzer]** hat A gewählt („saubere Architektur, aber kein Overengineering“). B und C verschieben die Mischung nur und widersprechen dem Grund der Aufteilung.

## 4. Pakete

Der pnpm-Workspace bleibt. Ziel-Aufteilung **[Claude]**:

| Paket | Inhalt | Darf importieren |
|---|---|---|
| `core` | Session-Domäne wie heute, ohne Bild-Scheduler und ohne Atem-Rechnung (`BREATH_FPS`, `breathLevel`, `breathStepStart` gehen mit dem Scheduler nach `deck`) | nichts |
| `protocol`, `reporter`, `hub` | wie heute, ohne GitLab | wie heute |
| `render` | gemeinsame Kachel-Grundlagen (SVG, Theme, Glyphen, Metriken, Rahmen, Punktring, PNG, Titel) **und** die beiden Kachel-Familien als getrennte Einstiege | siehe unten |
| `infra` (neu) | Node-Hilfen ohne Domäne und ohne Stream Deck, die Hub und CI beide brauchen (§4.5) | nichts |
| `deck` (neu) | Deck-Grundlagen ohne Domäne (§4.2) | `infra`; nichts von `core`, `hub`, Anbietern |
| `plugin` → `plugin-code` | VibeTribe Code: Composition Root, Claude/opencode-Tasten, Setup, Sprung zu Sessions | `core`, `hub`, `render` (gemeinsam + Sessions), `deck`, `infra`, `protocol`, `reporter/setup` |
| `plugin-ci` (neu) | VibeTribe CI: Pipeline-Domäne, GitLab-Adapter, Token-Speicher, Pipeline-Tasten | `render` (gemeinsam + Pipelines), `deck`, `infra` |

`hub` darf zusätzlich `infra` importieren.

Abhängigkeiten zeigen weiter nur nach innen. Die beiden Plugin-Pakete importieren einander nie. Eine automatische Prüfung (Biome-Regel oder Test über die Importe) hält die Grenzen aus §4 fest. **[Claude]**

### 4.1 `render`

**[Claude]** `render` bleibt ein Paket, damit `pnpm tiles:measure`, Galerie und der Abgleich mit Claude Design an einer Stelle bleiben. Es bekommt drei Einstiege:

- `@vibetribe/render`: nur Gemeinsames. Kennt keine Session- und keine Pipeline-Typen.
- `@vibetribe/render/sessions`: Kacheln von Code (Home, Slot, Inbox, Limits, Extra, Status, Credits).
- `@vibetribe/render/pipelines`: Kacheln von CI (Pipeline-Live-Taste, Pipeline-Taste).

Die beiden Familien importieren einander nicht. **[Claude, nach Review]**

- Pro Familie geteilt werden `model.ts` (eigene Kachel-Typen und eigene `Tile`-Vereinigung), das Theme (heute importiert `theme.ts` `SessionState` aus `core`, `PIPELINE_COLOR` hängt an Session-Farben) und der `render()`-Verteiler (`render.ts`).
- Ins Gemeinsame wandern Zurück-Kachel (`back()`, `BackTile`, braucht auch CI), Gesundheitsrahmen (`healthFrame`, `DOWN`) und Punktring (`dotRing`), die heute in `home.ts` liegen.
- Gemeinsames und Pipelines-Einstieg importieren `core` nicht; nur der Sessions-Einstieg darf es. Die Grenzprüfung aus §4 deckt das ab.
- `packages/render/package.json` bekommt die zwei neuen Einträge unter `exports`.
- Die Status-Kachel verliert die fünfte Zeile (CI) und damit die Layout-Variante dafür.

### 4.2 `deck`

**[Claude]** Kandidaten, die heute in `plugin/src/deck`, `plugin/src/sdk` und `core` liegen und keine Domäne brauchen:

- Bild-Scheduler mit Budget von 10 Bildern pro Sekunde (heute `core/scheduler.ts`), **ohne** die Pipeline-Priorität und die Pipeline-Obergrenze: Jedes Plugin hat ein eigenes Budget (Elgato-Richtlinie gilt pro Plugin; zur Wirkung auf einem Gerät siehe §6.6). Dazu die Atem-Rechnung (`BREATH_FPS`, `breathLevel`, `breathStepStart`).
- Heute schon domänenfrei: `IndexBook`, `ShownFrames`, `PressTracker`, SDK-Oberfläche (`sdk/surface.ts`), `svgDataUrl`, Öffnen einer `https`-Seite mit Origin-Prüfung.
- Sicherungskopie der globalen Einstellungen (heute `gitlab/settings.ts`, `GitlabSettingsCopy`) als allgemeiner Baustein mit Schlüssel und Datei als Parameter.
- In `plugin-code` bleiben, weil sie Session-Typen tragen: `KeyRegistry` (Rollen-Vereinigung, zwei feste Bücher), `Motion`, `frame.ts`, `PressFeedback`. CI bekommt, was es davon braucht, als eigene schlanke Fassung, solange ein gemeinsamer Baustein nicht ohne Domäne geht. **[Claude, nach Review]**

Nur was **beide** Plugins wirklich nutzen, kommt nach `deck`. Was nur eines braucht, bleibt in dessen Paket. Code ohne zweiten Nutzer wird nicht vorsorglich verallgemeinert (Anti-Ziel 1).

### 4.3 Pipeline-Quelle in CI

**[Claude]** Heute steckt GitLab in `hub/src/gitlab` (API, Poller, Store, Typen) und `plugin/src/gitlab` (Controller, Einstellungen, Token-Speicher, Öffner). In `plugin-ci`:

- **Domäne** (ohne I/O, Zeit als Parameter, eigener Ordner mit denselben Regeln wie `core`): Einheiten (Projekt, Ref, Quelle), Lebensdauer, Retry, Dringlichkeit, gesehen-Marken, Slot-Tabelle der Pipeline-Tasten (heute `deck/pipeline-slots.ts`), Gesundheit (heute `gitlabHealth`, `gitlabNeedsToken` in `deck/status.ts`).
- **Adapter GitLab:** REST-Client, Poller mit Takt und Backoff, Speicher, Token-Speicher (DPAPI unter Windows, Keychain auf dem Mac), Drift-Prüfung.
- **Schnittstelle:** Die Domäne definiert, was sie von einer Pipeline-Quelle braucht, so schmal wie der GitLab-Fall es verlangt. Sie wird nicht auf einen gedachten GitHub-Fall hin erweitert; das macht die GitHub-Spec.
- Die Fehlerkonstanten, die GitLab heute aus `hub/src/oauth.ts` holt (`INVALID_RESPONSE`, `UNEXPECTED_RESPONSE`, `networkErrorMessage`), kommen nach `infra`; `hub` und CI importieren sie von dort.

### 4.4 Geräte als dritte Achse

**[Nutzer]** Andere sollen weitere Stream-Deck-Geräte ergänzen können, ohne die Plugins anzufassen. Anlass ist ein Fork mit Stream-Deck-+-Unterstützung (Regler, Touch-Streifen), dessen Änderungen quer durch `plugin/deck`, `actions`, `ids`, `compose` und `render` gehen. Aufgabe (Plugin), Anbieter (Quelle) und Gerät sind unabhängige Achsen.

- **Gerätetabelle in `deck` [Claude, nach Review]:** Ein Gerät ist eine Beschreibung, keine Strategie und keine Klasse. Die Tabelle enthält nur Gerätefakten: Stream Decks `DeviceType`, Modell-Kennung für Profile, Tastenraster, vorhandene Arten von Bedienelementen. Sie kennt keine Rollen.
- **Belegung je Plugin:** Jedes Plugin hält seine eigene Belegung pro Gerät neben seinen Rollen (heute `LAYOUT` und `PIPELINES_LAYOUT` in `bundled-profile.ts`), verknüpft über den Eintrag der Gerätetabelle. Das Erzeugen der mitgelieferten Profile liest Gerätetabelle und Belegung. Die `Profiles`-Einträge im Manifest jedes Plugins werden beim Build daraus erzeugt oder durch einen Test daran gebunden (das Plugin liest sein Manifest zur Laufzeit nie, DRM-Regel).
- **Gerätetyp nur an einer Stelle:** Außerhalb von Gerätetabelle und Belegung fragt kein Code nach dem Gerätetyp. Heute gibt es genau einen Vergleich zur Laufzeit (`tiles.ts:223` mit `BUNDLED_PROFILE_DEVICE_TYPE`) und MK.2-Konstanten in den Skripten (`MK2_MODEL`, `COLUMNS`, `ROWS`); sie lesen danach die Tabelle. `pnpm profile:layout` (`profile-layout.ts`, `profile-files.ts`) liest die Tabelle ebenfalls.
- **Kein Gerät in `render` und Scheduler:** Beide nehmen keinen Gerätetyp entgegen. Das ist heute schon so (der Scheduler arbeitet mit einem undurchsichtigen Kontext) und bleibt so. Wie ein Touch-Streifen gezeichnet und gesendet wird (`setFeedback` mit Layouts statt `setImage`), entscheidet die Spec für das Stream Deck +.
- **Eingaben:** Wie heute macht `deck` aus den SDK-Ereignissen kurz und lang (`PressTracker`), die Plugins entscheiden pro Rolle. Eine neue Eingabe-Abstraktion wird jetzt nicht gebaut.
- **Umfang dieser Spec:** Nur die Struktur. Das MK.2 ist das einzige eingetragene Gerät, und sein Verhalten und seine Profile bleiben, wie §5 und §6.7 sie beschreiben. Kein Code für Regler oder Streifen auf Vorrat (Anti-Ziel 1). Store-Medien und `tiles:measure` bleiben beim MK.2.
- **Erweitern:** `docs/development.md` bekommt einen kurzen Leitfaden „Ein Gerät hinzufügen“: Tabellenzeile, Belegung je Plugin, Tests, Geräteprüfung durch den Beitragenden. Das Format `.streamDeckProfile` ist nicht dokumentiert; Modell-Kennung und Seitenaufbau kommen aus einem echten Profil-Export vom Gerät. Beiträge kommen als Pull Request ins Repo.

### 4.5 `infra`

**[Claude, nach Builder-Check und Review]** Der GitLab-Code holt heute mehr aus `hub` und `protocol` als die Fehlerkonstanten. Was Hub und CI beide brauchen, wandert in ein kleines Paket `infra`:

- Dateien: `writeFileAtomic` (`hub/src/files.ts`), `backgroundFilePorts` (`hub/src/compose-shared.ts`).
- Log: `createFileLog`.
- Plattform und Ordner: `platformOf`/`Platform` (`hub/src/platform.ts`), `dataDirOf`, `macDataDirOf`.
- Prozesse: `execQuiet`, `keychainStatus` (Mac), `isProcessAlive`, `watchParent` (`plugin/src/parent.ts`).
- Prüf-Hilfen von Doctor und Drift: `CheckResult`, `ok`, `skipped`, `changed`, `isShapeError` (`hub/src/doctor/check.ts`).
- Fehlerkonstanten: `INVALID_RESPONSE`, `UNEXPECTED_RESPONSE`, `networkErrorMessage`.

`isObj` und `isFiniteNumber` bleiben in `protocol`, weil auch Reporter und Protocol sie nutzen; `infra` bekommt eigene Einzeiler, statt den Reporter an `infra` zu binden. `infra` kennt weder Stream Deck noch Sessions noch Pipelines. Auch hier gilt: nur was mindestens zwei Pakete wirklich nutzen.

## 5. VibeTribe Code nach der Aufteilung

- Behält UUID `dev.h2k.vibetribe`, den Namen „VibeTribe“ in der Store-Kategorie und den Store-Eintrag. Neuer Anzeigename „VibeTribe Code“. **[Claude]** Das mitgelieferte Profil heißt weiter „VibeTribe“ (Name nicht mehr aus dem Manifest abgeleitet), damit „Switch Profile → VibeTribe“ (§6.7) gültig bleibt. **[Claude, nach Review]** Store-Updates erreichen alle heutigen Nutzer wie gewohnt.
- Aktionen `dev.h2k.vibetribe.pipelines` und `dev.h2k.vibetribe.pipeline` fallen aus dem Manifest. Tasten, die ein Nutzer damit belegt hat, zeigt Stream Deck danach als unbekannt. **[Nutzer: keine Migration]**
- Kein GitLab-Code, kein GitLab-Schalter, keine GitLab-Felder im Property Inspector, keine CI-Zeile auf der Status-Taste, kein GitLab-Abschnitt auf der Debug-Seite, keine GitLab-Prüfung in `pnpm drift` und im Doctor.
- Das mitgelieferte Profil „VibeTribe Pipelines“ fällt weg, ebenso das Merken des Rücksprungziels beim Druck auf die Pipeline-Live-Taste (`#returnTo` in `deck.ts`). Die Zurück-Taste von Code geht immer ins vorige Profil.
- Die Zurück-Taste bekommt ein neues Symbol (§6.8).
- Code fasst die Dateien von GitLab (§6.4) nicht an und löscht sie nicht. **[Claude]**
- Sonst ändert sich für Claude- und opencode-Nutzer nichts (Anti-Ziel 3). Ohne die Pipeline-Konkurrenz um das Bildbudget atmen Claude-Tasten mindestens so gut wie heute.
- Neue Version 2.0.0.0 [Nutzer, 2026-12-18: Hauptversion, weil GitLab das Plugin verlässt]; Release Notes und README sagen, dass GitLab in VibeTribe CI umgezogen ist, mit Link. **[Nutzer]** Sie sagen außerdem: Das alte Profil „VibeTribe Pipelines“ bleibt installiert und kann gelöscht werden. Wer CI nicht installiert, behält einen verschlüsselten `read_api`-Token (Datei oder Keychain-Eintrag); das README sagt, wie man ihn entfernt. **[Claude, nach Review]**
- **Reihenfolge [Claude, nach Review]:** Vorab prüft der Nutzer, dass `gitlab-settings.json` mit aktueller Adresse und Projekten existiert (sonst startet CI mit `gitlab.com`, und das Eintragen der Adresse löscht den Token). Dann Code 2.0.0.0 lokal deployen, CI lokal deployen und abnehmen, danach Code 2.0.0.0 im Store veröffentlichen, zuletzt CI. Grund: Eine alte Code-Version neben CI löscht mit „Remove token“ oder einer Adressänderung den gemeinsamen Token, beide Poller überschreiben `pipelines.json` als Ganzes (gesehen-Marken springen zurück), und der Verkehr mit dem Token verdoppelt sich.

## 6. VibeTribe CI

### 6.1 Identität

- Neue UUID `dev.h2k.vibetribe-ci` (nicht `dev.h2k.vibetribe.ci`: das läge im Aktions-Namensraum von Code, und eine veröffentlichte UUID lässt sich nie ändern), Name „VibeTribe CI“, eigener Store-Eintrag unter demselben Maker-Konto, Version ab 1.0.0.0. **[Claude]**
- Support-URL und Repo-Link wie bei Code. **[Nutzer]** Der Name „VibeTribe“ steht im Store-Titel, damit eine Suche nach „vibetribe“ beide Plugins findet. **[Nutzer]**
- Aktionen: Pipeline-Live-Taste und Pipeline-Taste, Verhalten wie in der GitLab-Spec §4 und §6, dazu der Zurück-Modus der Live-Taste (§6.7). Neue Aktions-UUIDs unter der neuen Plugin-UUID. CI liefert ein eigenes Pipelines-Profil mit (§6.7).
- Plattformen wie Code: Windows und macOS.

### 6.2 Laufzeit ohne Hub

**[Vorschlag]** Der Poller läuft direkt im Plugin-Prozess. Kein HTTP-Server, kein Port, keine Port-Datei, kein Reporter, kein Hook-Setup (Anti-Ziel 2). Takt, Grenzen, Backoff, Origin-Bindung, `redirect: "error"` und alle Token-Regeln aus ADR 0013 und der GitLab-Spec gelten unverändert.

**[Claude, nach Review]** Was heute der Hub für GitLab leistet, bekommt CI als kleinen Baustein im Prozess:

- Ein Zustandshalter: aktuelle Ansicht, **ein** Quellen-Datensatz (`lastAt`, `error`, `markOk`/`markError`, Schwelle für „alt“ wie `hub.ts:39`), Änderungs-Listener für Deck und Property Inspector.
- Die Poll-Schleife mit Generations-Sperre (heute `hub/src/runtime.ts:293-386`): Ein alter Durchgang benutzt nie den alten Token weiter und überschreibt nie die Datei seines Nachfolgers. Die Tests aus `gitlab-hub.test.ts` ziehen mit.
- Tick- und Refresh-Schleife und `watchParent`: Ohne ihn pollt ein verwaister CI-Prozess weiter mit dem Token.

### 6.3 Einschalten

**[Claude]** Der Schalter „GitLab pipelines“ fällt weg: Wer CI installiert, will Pipelines. GitLab ist aktiv, sobald ein Token gespeichert ist; die Adresse ist ohne Eingabe `https://gitlab.com` wie heute. „Remove token“ legt die Quelle still. Ohne Token läuft kein Poller und es gibt keinen Netzverkehr; gelesen wird nur, ob ein Token da ist.

- **Wörter auf den Tasten:** „GitLab off“ fällt weg, es kommt kein neues Wort dazu. Ohne Token zeigen die Tasten „Set token“ wie heute; mit Token, aber ohne Projekte bleibt die Live-Taste leer wie heute.
- **Einstellungsformat:** Typ und Kopie (`GitlabSettings`, `gitlab-settings.json`) behalten das Feld `enabled`, damit das Format gleich bleibt. CI liest es nicht und schreibt immer `true`, auch wenn der Property Inspector Adresse oder Projekte ändert (heute schreibt die Seite `gitlab.enabled` selbst, und `gitlabSettingsOf` liest ein fehlendes Feld als `false`). Die Drift-Prüfung fragt `enabled` nicht mehr ab. War GitLab beim Nutzer aus, aber eingerichtet, fragt CI nach dem ersten Start ab. Die Regel `isDefault` (keine Kopie für eine leere Einrichtung) richtet sich danach nur noch nach Adresse und Projekten.
- Mit einer zweiten Quelle (GitHub) bekommt jede Quelle ihre eigene Einrichtung im Property Inspector; ein Schalter pro Quelle wird erst dann eingeführt, wenn er gebraucht wird.

### 6.4 Daten und Einrichtung

**[Claude]** CI benutzt dieselben Dateien wie heute, damit die Einrichtung des Nutzers ohne Neueingabe mitkommt:

- Token: `%USERPROFILE%\.vibetribe\gitlab-token` (DPAPI) beziehungsweise der Keychain-Eintrag auf dem Mac.
- Einheiten und gesehen-Marken: `pipelines.json` im VibeTribe-Datenordner (`%APPDATA%\vibetribe` beziehungsweise das Mac-Gegenstück).
- Einstellungskopie: `gitlab-settings.json` im selben Ordner. Weil Stream Deck die globalen Einstellungen pro Plugin führt, startet CI ohne GitLab-Teil; der bestehende Mechanismus (Kopie anwenden und zurückschreiben, eine Logzeile) übernimmt die Einrichtung beim ersten Start.

Beide Plugins teilen sich damit einen Datenordner, aber keine Datei: Nach der Aufteilung schreibt nur CI die GitLab-Dateien. Eine alte Code-Version mit GitLab neben CI würde Token und `pipelines.json` beschädigen; deshalb gilt die Reihenfolge aus §5, und die Release Notes von CI sagen „zuerst VibeTribe auf 2.0 aktualisieren“.

### 6.5 Gesundheit und Fehlersuche

- **[Vorschlag]** Keine eigene Status-Taste. Die Gesundheit zeigen der Rahmen der Pipeline-Live-Taste (alt, fehlend) und die Hinweise auf den Pipeline-Tasten („Set token“, „As of …“, „Not found“), wie heute.
- **[Claude, nach Review]** Im CI-Profil liegt die Live-Taste im Zurück-Modus; sie behält dort den Gesundheitsrahmen. So bleiben TLS-Fehler und bald ablaufender Token auch im CI-Profil sichtbar, wo heute die CI-Zeile der Status-Taste sie zeigt.
- **[Claude]** Keine Debug-Seite. Fehlersuche über ein eigenes Datei-Log von CI (`createFileLog` aus `infra`, Name `ci`, im selben Log-Ordner wie Code, feste Wörter, nie Token, Projektnamen oder URLs) und über `pnpm drift ci`.
- `pnpm drift` und Doctor von Code verlieren den GitLab-Teil. CI bekommt eine eigene Drift-Prüfung (heute `packages/plugin/scripts/gitlab-drift.ts`) mit denselben Grenzen (nur Zählungen und Status). Sie liest Adresse und Projekte aus `gitlab-settings.json`. Heute überspringt sie sich immer, weil sie die globalen Einstellungen nicht lesen kann; danach ruft sie GitLab wirklich mit dem Token des Nutzers auf (nur lesend, `read_api`, nur Zählungen und Status im Ergebnis). **[Nutzer]** `pnpm drift ci` fällt weiter unter „`pnpm drift` geht immer“ (AGENTS.md): Agenten dürfen es ohne Rückfrage ausführen.

### 6.6 Bildbudget

CI hat ein eigenes Budget von 10 Bildern pro Sekunde. Pipeline-Tasten atmen damit wie Session-Tasten in Code; die Sonderregel „nur der Rest nach Claude“ entfällt. **[Claude]**

Liegt die CI-Live-Taste im Code-Profil, bekommt ein Gerät Code-Bilder und CI-Bilder zugleich. Die alte Regel schützte Claude-Tasten genau davor. **[Claude, nach Review]** Das wird am Gerät abgenommen (§10). Ruckeln Claude-Tasten dann, bekommt CI eine niedrigere eigene Obergrenze; die Plugins werden dafür nicht gekoppelt.

Höchstens zwei Pipeline-Tasten atmen gleichzeitig, die dringendsten zuerst; die übrigen zeigen volle Stärke, und ein Bild pro Sekunde bleibt für Zustandswechsel frei, wie bei den Sessions. Sonst verbrauchen drei oder mehr rote Pipelines das ganze Budget, und Uhren bleiben stehen. **[Claude, nach Review]**

### 6.7 Navigation zwischen Code und CI

Der Nutzer arbeitet heute so: Die Pipeline-Live-Taste liegt im VibeTribe-Profil (oben rechts), ein Druck springt ins Pipelines-Profil, dessen Zurück-Taste führt ins VibeTribe-Profil zurück. Das soll so bleiben. **[Nutzer]**

Grenzen von Stream Deck: Ein Plugin kann nur in seine eigenen mitgelieferten Profile springen. Ohne Profilname geht der Sprung ins vorige Profil, und das überspringt Plugin-Profile.

- **Hinweg [Vorschlag]:** Die Live-Taste von CI liegt im Code-Profil (der Nutzer legt sie selbst dort ab; Code liefert keine CI-Taste mit). Ein Druck springt ins Pipelines-Profil von CI, wie heute.
- **Mitgeliefertes CI-Profil [Claude]:** Name „VibeTribe CI“ (nicht „VibeTribe Pipelines“: das alte Profil bleibt bei Nutzern installiert, und zwei gleichnamige Profile machen die Auswahl in „Switch Profile“ mehrdeutig). Oben links die Live-Taste von CI im Zurück-Modus (wie heute `dev.h2k.vibetribe.home` mit `{back:true}`), sie springt ins vorige Profil; die übrigen 14 Tasten sind Pipeline-Tasten. Eine Status-Taste gibt es nicht (§6.5). Für Nutzer ohne Code reicht das.
- **Rückweg für Nutzer mit Code [Vorschlag]:** Der Nutzer ersetzt in seiner Kopie des CI-Profils die Zurück-Taste durch die eingebaute Stream-Deck-Aktion „Navigation → Switch Profile“ mit dem festen Ziel „VibeTribe“. Weder Code noch CI müssen dafür etwas voneinander wissen. README beschreibt das.
- **[Gerät, 2026-12-18]** Der Nutzer hat es geprüft: „Switch Profile“ bietet das Plugin-Profil „VibeTribe“ als Ziel an und springt dorthin. Code bekommt deshalb kein neues Verhalten für die Zurück-Taste.
- **Ohne Code:** Das mitgelieferte CI-Profil nutzt „Switch Profile“ nicht, sondern die eigene Zurück-Taste (vorheriges Profil). Nur wer Code hat, legt „Switch Profile → VibeTribe“ selbst an. Der Nutzer legt sie in seine Kopie des CI-Profils. Vorher am Gerät prüfen, dass `switchToProfile` von einer Taste in einem fremden Plugin-Profil wirkt.

### 6.8 Symbol der Zurück-Taste

**[Nutzer]** Die Zurück-Tasten von Code und CI bekommen statt des waagrechten Pfeils (`back()` in `render/home.ts`) den Pfeil, der nach oben und dann nach links abbiegt (↰), wie Stream Decks eigene „Parent Folder“-Taste. Eigene Zeichnung im Stil der vorhandenen Glyphen, kein Bild von Elgato. Die Glyphe gehört ins Gemeinsame von `render`. Kachelprüfung nach Skill `tile-check`; für die Zurück-Kachel gibt es keine Claude-Design-Referenz. **[Claude, nach Review]**

## 7. Property Inspector

**[Claude]** Jedes Plugin hat eine eigene Seite. Code zeigt die heutigen Claude- und opencode-Teile ohne GitLab. CI zeigt Adresse, Projekte, Token speichern und entfernen und den Zustand, wie heute im GitLab-Abschnitt, ohne Schalter (§6.3). Der Router für Inspector-Nachrichten (`inspector-router.ts`) verliert in Code den GitLab-Zweig. Gemeinsame Gestaltung (CSS, Bausteine) darf aus einer Quelle in beide Seiten kopiert werden; eine gemeinsame Komponentenbibliothek ist nicht nötig.

## 8. Build, Paket, Auslieferung

**[Claude]**

- Jedes Plugin-Paket hat seinen eigenen `.sdPlugin`-Ordner, Bundler-Aufruf, Manifest, Bilder, Profile und UI. Gemeinsame Pakete werden in jedes Plugin gebündelt und nie veröffentlicht; sie haben keine eigene Version.
- Die Skripte im Wurzel-`package.json` (`plugin:build`, `plugin:pack`, `plugin:deploy`, `plugin:headless`, `deck:render`, `profile:layout`, `drift`, `e2e:live`) nehmen das Plugin als Argument (`code` oder `ci`), ohne Argument `code`. `pack.sh` und `deploy.sh` bekommen die UUID als Parameter statt fest verdrahtet.
- `deploy` bleibt eine Handlung mit Zustimmung des Besitzers (AGENTS.md). Für den Nutzer heißt das nach der Aufteilung: Code deployen, CI deployen, Stream Deck neu starten, Pipeline-Tasten neu legen (neue Aktions-UUIDs) oder das mitgelieferte Profil nehmen.
- Versionen getrennt, jede im Manifest ihres Plugins. Store-Texte, Medien und Listing je Plugin (`docs/marketplace/` mit einem Abschnitt oder einer Datei pro Plugin).
- Der öffentliche Export (`vibetribe-public`) enthält beide Plugins; die Ausschlussliste bleibt.
- GitHub Actions führt wie heute nur `pnpm check` aus, jetzt über alle Pakete; Bauen und Packen dort ist nicht Teil dieser Spec.
- **Stellen, die der Plan abdecken muss [nach Review]:** Pfade in `biome.json` und `.gitignore` (heute `packages/plugin/dev.h2k.vibetribe.sdPlugin/imgs`); UUID, Pfade und Test-Nahtstellen in `pack.sh` und `deploy.sh`; `build.mjs` bettet den Reporter ein, der Build von CI darf das nicht; `marketplace-media.ts` (Galeriebild 4 ist das Pipelines-Deck und zieht zu CI um); `bundled-profile.ts` baut heute beide Profile; eigene Plugin-, Kategorie- und Aktions-Icons für CI; die Export-Werkzeuge für das öffentliche Repo verweisen auf `packages/plugin`.
- Die Umbenennung `plugin` → `plugin-code` ist ein eigener, rein mechanischer Commit ohne Verhaltensänderung.

## 9. Dokumente

- Neues ADR „Two plugins split by job“: ersetzt die Ablehnung eines zweiten Plugins aus ADR 0013 und hält fest, dass CI ohne Hub läuft. ADR 0013 wird nicht umgeschrieben, nur sein Status verweist auf das neue ADR. **[Claude]**
- `AGENTS.md`, `docs/development.md`, `.claude/rules/` und die Agenten-Definitionen nennen beide Plugins, ihre Pakete, Grenzen und Befehle.
- README: ein Abschnitt pro Plugin oder je ein README; beide verweisen aufeinander.
- Die GitLab-Spec bleibt die Verhaltensbeschreibung für CI; ein Vermerk oben verweist auf diese Spec für den neuen Ort.

## 10. Tests und Abnahme

- Bestehende Tests ziehen mit ihrem Code um; Verhaltenstests für GitLab bleiben inhaltlich gleich. Tests, die nur die Kopplung prüften (Pipeline-Priorität im Scheduler, CI-Zeile, Trennung von `homeHealth` und GitLab, GitLab-Schalter), fallen weg oder werden ersetzt.
- Neue Tests: Importgrenzen aus §4; jede Zeile der Gerätetabelle ergibt mit der Belegung jedes Plugins ein Profil, das die Profilprüfung besteht; ein unbekannter Gerätetyp ergibt `no_profile`; die `Profiles`-Einträge der Manifeste passen zur Tabelle; CI startet ohne Einrichtung ohne Netz- und Token-Zugriff; die Einstellungskopie richtet CI beim ersten Start ein; `deck`-Bausteine mit den Fällen, die heute die Plugin-Tests abdecken.
- Snapshot-Dateien der Kacheln: Code-Kacheln bis auf die Status-Kachel (ohne CI-Zeile) und die Zurück-Taste (§6.8) unverändert; Pipeline-Kacheln bis auf den Wegfall von „GitLab off“ unverändert. `pnpm tiles:measure` grün für beide Familien.
- Alle Test-Grenzen aus AGENTS.md gelten unverändert (keine echten Ports, Ordner, Tokens, kein Netz).
- **Abnahme am Gerät** (eine Prüfung nach der anderen, mit Zustimmung des Besitzers): mehrere atmende Claude-Sessions und die atmende CI-Live-Taste im selben Profil, ohne verspätete oder ausgelassene Claude-Bilder (§6.6); Hin- und Rückweg zwischen Code- und CI-Profil (§6.7); ein angepasstes Code-Profil bleibt nach einem Update von Code erhalten; Code ohne GitLab mit allen Claude- und opencode-Tasten; CI übernimmt die bestehende Einrichtung ohne Neueingabe; Pipeline-Tasten zeigen denselben Zustand wie vorher; Druck öffnet den fehlgeschlagenen Job; beide Plugins laufen gleichzeitig ohne Störungen; Windows und, soweit verfügbar, Mac.

## 11. Dem Builder überlassen

- Genaue Grenze zwischen `deck` und den Plugin-Paketen, solange §4.2 gilt (nur Gemeinsames, nichts auf Vorrat).
- Ob die Pipeline-Domäne ein Ordner in `plugin-ci` oder ein eigenes Paket wird; die Regeln aus §4.3 gelten in beiden Fällen.
- Reihenfolge der Schritte. Empfehlung: zuerst innerhalb des heutigen Plugins entkoppeln (Bausteine nach `render`/`deck`, GitLab hinter eine Grenze), Tests grün; dann `plugin-ci` herauslösen; dann GitLab aus Code entfernen.
- Wie die Skripte das Plugin-Argument nehmen.
- Ob `plugin:headless` für CI nötig ist oder `deck:render` reicht.
- Ob die Store-Kategorie beider Plugins „VibeTribe“ heißt (wenn Stream Deck gleichnamige Kategorien zusammenführt) oder je eine eigene.
