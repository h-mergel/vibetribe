# VibeTribe – GitLab-Pipelines (Design)

> **Hinweis (2026-12-18):** GitLab lebt jetzt in VibeTribe CI; das Verhalten hier bleibt gültig, den neuen Ort beschreibt die [Aufteilungs-Spec](2026-12-18-plugin-split-design.md).

- **Stand:** 2026-12-05, Revision 2 (nach Builder-Check und Review), Entwurf zur Freigabe
- **Bezug:** [Design-Spezifikation v1](2026-10-10-vibetribe-design.md), vor allem §4.4 (gesehen), §5 (Eskalation), §6 (Aktionen, Profil, Slots), §8.2 (Zentrale), §10 (Fehler), §11 (Tests)
- **Kennzeichnung:** **[Nutzer]** hat der Nutzer entschieden. **[Vorschlag]** ist ein Vorschlag aus dem Gespräch, den der Nutzer nicht verworfen hat. **[Claude]** hat Claude entschieden (meist nach Builder-Check oder Review); der Builder darf beides nur mit Begründung ändern. Was in §13 steht, ist dem Builder überlassen.

## 1. Warum

Der Nutzer will den Zustand seiner GitLab-Pipelines auf einen Blick sehen und bei einem Problem mit einem Druck dorthin springen. **[Nutzer]** Das Vorbild ist die Live-Taste der Claude-Sessions: Probleme sind auf den ersten Blick erkennbar, ohne Browser und ohne Benachrichtigungen.

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**

1. Eine Pipeline-Live-Taste zeigt in unter einer Sekunde, ob etwas kaputt ist, wartet oder läuft. **[Nutzer]**
2. Ein Druck führt zum Problem: bei einer fehlgeschlagenen Pipeline direkt zum ersten fehlgeschlagenen Job. **[Vorschlag]**
3. Gezeigt werden für eingetragene Projekte der Hauptbranch **und** die eigenen Pipelines des Nutzers in diesen Projekten. **[Nutzer, Option 3; in v1 auf eingetragene Projekte begrenzt, Nutzer nach Review]**
4. Das Feature ist ausdrücklich einzuschalten. Ausgeschaltet läuft kein GitLab-Code, es gibt keinen Netzverkehr, es wird kein Token gelesen, und am Deck ändert sich nichts. **[Nutzer: „aktivierbares Feature, Plugin nicht zumüllen“; Regel in §8]**

**Nicht-Ziele (v1)**

- Pipelines starten, wiederholen oder abbrechen. Die Tasten lesen nur.
- Eigene Pipelines aus nicht eingetragenen Projekten (`GET /pipelines` über alle Projekte). Kandidat für später, wenn der Endpunkt auf den Zielservern verbreitet ist. **[Nutzer nach Review]**
- Merge Requests, Issues, Reviews, Deployments als eigene Objekte; Child- und Downstream-Pipelines als eigene Tasten.
- GitHub Actions oder andere CI-Systeme; keine allgemeine CI-Abstraktion auf Vorrat.
- Mehrere GitLab-Instanzen oder Konten gleichzeitig.
- Pipelines in der Claude-Inbox, auf der Claude-Live-Taste oder in den Session-Slots. **[Nutzer, Ansatz A ohne Vermischung]**

**Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)**

1. Das Claude-Profil oder die Claude-Tasten verhalten sich anders, nur weil das Feature existiert oder gestört ist: kein Rahmen an der Claude-Live-Taste wegen GitLab, kein Hinweis der Status-Taste wegen GitLab, keine verzögerten Claude-Bilder.
2. Ein kaputter Hauptbranch verschwindet von der Taste, bevor er repariert ist.
3. Grüne Pipelines füllen das Profil, sodass rote untergehen.
4. Der GitLab-Token taucht im Klartext in Log, Debug-Seite, Stream-Deck-Einstellungen oder Repo auf, oder er wird an einen anderen Host als den eingestellten GitLab-Server geschickt.
5. Das Feature blockiert oder verlangsamt den Hub, wenn GitLab langsam oder nicht erreichbar ist.

## 3. Ansätze

| | Ansatz | Abwägung |
|---|---|---|
| **A (gewählt)** | Feature in VibeTribe: GitLab als weitere Quelle im bestehenden Hub, zwei neue Aktionen, zweites mitgeliefertes Profil | Hub, Renderer, Bildbudget, Debug-Seite, Property Inspector kommen mit. VibeTribe wird breiter als „Claude-Plugin“; die Store-Beschreibung muss mitwachsen. |
| B | Eigenes Plugin aus demselben Monorepo | Saubere Trennung, eigene Store-Prüfung. Hub, Port, Einstellungen und Status doppelt; zwei Installationen. |
| C (gestrichen) | Allgemeiner CI-Baustein (GitLab, später GitHub) | Aufwand auf Vorrat ohne Bedarf. |

**[Nutzer]** hat A gewählt; ein unabhängiges Review hält A für vertretbar. Es bleibt **ein** Hub im Plugin-Prozess (ADR 0001, 0005); GitLab ist eine Quelle wie die Limit-Abfrage (ADR 0003) und die Remote-Sessions (ADR 0006).

## 4. Was der Nutzer sieht

### 4.1 Pipeline-Live-Taste (neue Aktion `dev.h2k.vibetribe.pipelines`)

Aufbau wie die VibeTribe-Live-Taste (`HomeTile`): sechs Punkte auf einem Kreis, oben der größere Punkt mit der dringendsten Pipeline (Branch-Einheit, §5), im Uhrzeigersinn die nächsten fünf nach Dringlichkeit; `+N` für Einheiten ohne Platz (wie die Inbox). **[Nutzer: Live-Taste wie bei Claude]** Ein eigenes Mittelzeichen unterscheidet sie von der Claude-Live-Taste (Zeichen im Kachel-Vertrag und in Claude Design).

| Punktfarbe | Bedeutung | Atmen |
|---|---|---|
| Rot (`error`-Farbe) | fehlgeschlagen, auch „Fix läuft“ (§5) | ja, bis gesehen |
| Bernstein (`needs_permission`-Farbe) | wartet auf einen manuellen Schritt (`manual`) | **nein [Nutzer]** |
| Blau (`working`-Farbe) | läuft oder steht an (`running`, `pending`, `created`, `preparing`, `waiting_for_resource`, `scheduled`) | nein |
| Ruhiges Grün (`done`-Farbe, ohne Rahmen) | grün (`success`) | nein |
| Grau (`no_signal`-Farbe) | abgebrochen oder übersprungen (`canceled`, `skipped`) | nein |

Farben und Atmen kommen aus dem bestehenden Zustandsmodell; neue Farben gibt es nicht. **[Vorschlag]**

- Kurz drücken: öffnet das Profil „VibeTribe Pipelines“. Im Profil ist die Taste `Back`.
- Lang drücken: nichts.
- **Platz [Claude]:** Der Nutzer zieht die Taste selbst auf seine Hauptseite, wie heute die VibeTribe-Taste. Das Claude-Profil bleibt unverändert (Anti-Ziel 1).
- **Rahmen [Claude]:** Störungen der GitLab-Quelle zeigt nur diese Taste (rot: Token fehlt, abgelehnt oder abgelaufen; bernstein: Daten veraltet). Ausgeschaltet zeigt die Taste „GitLab off“ und öffnet beim Druck nichts außer dem Profil.

### 4.2 Pipeline-Taste (neue Aktion `dev.h2k.vibetribe.pipeline`)

Eine Taste pro Branch-Einheit (§5), Aufbau wie der Session-Slot:

- Projektname (Pfad ohne Gruppe, gekürzt nach den Regeln des Slot-Titels)
- Branch oder `!42` für einen MR; bei eigenen Pipelines ein Abzeichen „du“ **[Vorschlag]**; bei Pipelines aus einem Zeitplan das Abzeichen „nightly“ o. ä. (§13)
- Zustand als Symbol und Wort (`Failed`, `Manual`, `Running`, `Passed`, `Canceled`); bei „Fix läuft“ zusätzlich ein blauer Punkt und ein Wort wie `Retrying` (§13)
- Uhr: seit wann der Zustand gilt
- Kurz drücken: Sprung (§6) und „gesehen“
- Lang drücken: „gesehen“ ohne Sprung **[Vorschlag, wie Session-Slot]**

### 4.3 Mitgeliefertes Profil „VibeTribe Pipelines“

Zweites Profil in `manifest.json` neben `profiles/VibeTribe`, gleiche Eigenschaften (`DeviceType` 0, `DontAutoSwitchWhenInstalled`, `AutoInstall: false`), erzeugt beim Build wie das erste (`scripts/bundled-profile.ts`). Belegung MK.2 **[Vorschlag]**: `Back` oben links, die Status-Taste an derselben Stelle wie im Claude-Profil, die übrigen 13 Tasten Pipeline-Tasten. **[Claude]** Das Profil bleibt in v1, obwohl das Review es streichen wollte: Ohne Profil führt der Druck auf die Live-Taste nirgendwohin (Ziel 2).

### 4.4 Status-Taste

- Neue Zeile `CI`, **nur wenn GitLab eingeschaltet ist** **[Claude]**; ausgeschaltet bleibt die Taste genau wie heute (vier Zeilen).
- Werte `ok`, `stale`, `down` wie die anderen Zeilen.
- **CI zählt nicht** für `homeHealth()` (Rahmen der Claude-Live-Taste) und nicht für `statusAlert()` (Hinweis der Status-Taste) **[Claude, Anti-Ziel 1]**. GitLab-Störungen erscheinen nur in der CI-Zeile und an der Pipeline-Live-Taste.
- Heute kennt die Status-Kachel genau vier Zeilen (`STATUS_SOURCES` in `packages/plugin/src/deck/tiles.ts`); beide Varianten müssen eine fünfte Zeile tragen (Messung mit `pnpm tiles:measure`).

## 5. Welche Pipelines, und wie lange sie bleiben

**Branch-Einheit [Claude]:** Eine Taste steht für eine Einheit aus Projekt (numerische ID), Ref und Quelle:

- Branch-Pipelines aus Push und Web: Einheit „Branch“.
- MR-Pipelines (`refs/merge-requests/N/head`, `…/merge`, `…/train`): Einheit „MR !N“, alle drei Varianten zusammen.
- Pipelines mit `source=schedule`: eigene Einheit „Branch (Zeitplan)“, damit ein nächtlicher Lauf das Rot eines Push-Laufs nicht löscht und umgekehrt.
- Tag-Pipelines: in v1 nicht gezeigt (Nicht-Ziel).
- Child- und Downstream-Pipelines (`source=parent_pipeline`, `pipeline`): nicht gezeigt; ihr Zustand steckt im Zustand der Eltern-Pipeline.

**Quellen [Nutzer, Option 3, v1 begrenzt]**

1. **Hauptbranch** jedes eingetragenen Projekts (Default-Branch).
2. **Eigene Pipelines** des Nutzers in den eingetragenen Projekten (`username=` des angemeldeten Nutzers). Eine Pipeline, die beides ist, erscheint einmal (als Hauptbranch).

**Lebensdauer [Nutzer, bestätigt]**

- Eine fehlgeschlagene Pipeline **atmet rot, bis sie gesehen ist** (per Taste geöffnet oder lang gedrückt).
- Danach **bleibt sie ruhig rot, bis eine neuere Pipeline derselben Einheit grün** ist. Gesehen beruhigt, entfernt aber nicht.
- **Fix läuft [Nutzer, 1a]:** Läuft in einer roten Einheit eine neuere Pipeline, bleibt die Taste rot und zeigt zusätzlich „Fix läuft“. Sprungziel bleibt die rote Pipeline. Wird die neuere grün, wird die Taste grün. Schlägt sie fehl, ersetzt sie die alte und atmet wieder rot. Eine neuere abgebrochene oder übersprungene Pipeline zählt als „noch nicht repariert“. Auf der Live-Taste zählt die Einheit als rot.
- **Retry [Claude, nach Review]:** Ein Retry fehlgeschlagener Jobs behält die Pipeline-ID. Verlässt eine rote Pipeline den Zustand `failed` (Retry läuft), gilt das als „Fix läuft“. Wird sie wieder `failed`, ist das ein neuer Fehlschlag: „gesehen“ hängt an **Pipeline-ID plus Zeitpunkt des Fehlschlags** (`finished_at` bzw. `updated_at` beim Übergang nach `failed`), also atmet sie wieder.
- **Neuer** heißt größere Pipeline-ID, nicht spätere Änderungszeit. **[Claude, nach Review]**
- **Manuelle Schritte [Nutzer]:** `manual` ist ruhiges Bernstein ohne Atmen und verschwindet wie grün, sobald eine neuere Pipeline der Einheit fertig ist. Ein Hauptbranch mit Deploy-Knopf atmet also nicht nach jedem Merge.
- **Ende eigener roter Pipelines [Nutzer, 2]:** Eine **eigene** rote Einheit verschwindet, wenn ihr Branch gelöscht ist, ihr MR gemergt oder geschlossen ist, oder spätestens **3 Tage, nachdem sie gesehen wurde**. Hauptbranches: rot bis grün.
- **In GitLab gelöscht:** Antwortet das Projekt, die gemerkte Pipeline aber mit 404, wird sie vergessen; die Einheit fällt auf die nächste bekannte zurück oder verschwindet bis zur nächsten Pipeline.

**Lebensdauer [Vorschlag]**

- Eine eigene grüne, manuelle oder abgebrochene Einheit verschwindet eine Stunde nach ihrem Ende. Läuft dieselbe Pipeline danach wieder (manueller Job, Retry) oder wurde sie seitdem geändert, kommt sie zurück; nach gelöschtem Branch oder geschlossenem MR nicht.
- Eine eigene laufende bleibt, solange sie läuft.
- Ein Hauptbranch bleibt sichtbar, solange sein Projekt eingetragen ist, auch grün.

**Gedächtnis [Claude]:** Gesehen-Marken und gemerkte rote Einheiten (Hauptbranch und eigene) liegen in `%APPDATA%\vibetribe\pipelines.json` neben `background.json` (versioniert; unlesbar oder unbekannte Version = leer, mit Log-Zeile). Sonst verschwände ein kaputter Main nach einem Neustart (Anti-Ziel 2).

**Dringlichkeit (Reihenfolge auf Live-Taste und Tasten) [Vorschlag, angepasst]:** rot ungesehen, rot gesehen, Bernstein, läuft, grün, grau. Innerhalb einer Stufe: Hauptbranch vor eigener Einheit, dann der ältere Zustandswechsel zuerst. Die Zuordnung zu Tasten folgt §6.3 der v1-Spec sinngemäß: Eine Einheit behält ihre Taste, solange sie sichtbar bleibt; was keinen Platz hat, zählt die Live-Taste als `+N`.

## 6. Sprung

- **Ziel:** Fehlgeschlagene Pipeline: `web_url` des ersten fehlgeschlagenen Jobs (`GET /projects/:id/pipelines/:pipeline_id/jobs?scope[]=failed`). Der Abruf läuft beim Druck. Gelingt er nicht in 2 s oder gibt es keinen fehlgeschlagenen Job (etwa ein fehlgeschlagener Bridge-Job), öffnet der Druck die `web_url` der Pipeline. Alle anderen Zustände: `web_url` der Pipeline.
- **Öffner [Claude, nach Review]:** `openWebPage` (`packages/plugin/src/web.ts`) lässt nur zwei feste Adressen zu und bleibt so. Neu ist ein eigener Öffner, der nur `https`-Adressen öffnet, deren Origin genau die eingestellte GitLab-Adresse ist; alles andere wird verworfen und geloggt (ohne die Adresse selbst, nur „nicht geöffnet: anderer Host“).
- **Gesehen** gilt, sobald der Browser-Aufruf abgesetzt ist.

## 7. Daten von GitLab

**Endpunkte** (REST v4; Doku am 2026-12-05 gelesen; das Verhalten der Instanz prüft der Builder an gitlab.com):

| Zweck | Aufruf |
|---|---|
| Eigener Nutzer, Token-Ablauf | `GET /user`; `GET /personal_access_tokens/self` für `expires_at` (fehlt der Endpunkt, keine Ablaufwarnung) |
| Projekt beim Eintragen | `GET /projects/:id` (ID oder URL-kodierter Pfad); gespeichert wird die numerische ID, Name und Default-Branch |
| Hauptbranch, aktueller Zustand | `GET /projects/:id/pipelines?ref=<default>&order_by=id&sort=desc&per_page=5` (nur `source` push/web/merge_request_event bzw. schedule für die Zeitplan-Einheit) |
| Hauptbranch, ist das Rot repariert? | `GET /projects/:id/pipelines?ref=<default>&status=success&order_by=id&sort=desc&per_page=1`, dann ID-Vergleich mit der roten |
| Eigene Pipelines | `GET /projects/:id/pipelines?username=<eigener Name>&updated_after=<now − 24 h>&order_by=id&sort=desc` |
| Gemerkte rote Pipeline nachfragen | `GET /projects/:id/pipelines/:pipeline_id` |
| Fehlgeschlagener Job beim Sprung | `GET /projects/:id/pipelines/:pipeline_id/jobs?scope[]=failed` |
| Ende eigener roter Einheit: Branch noch da? | `GET /projects/:id/repository/branches/:branch` (404 = gelöscht), höchstens alle 10 min je Branch |
| Ende eigener roter Einheit: MR offen? | `GET /projects/:id/merge_requests/:iid` (`state` `merged`/`closed`), höchstens alle 10 min je MR |

Branch-Namen und Pfade werden URL-kodiert; Projekte werden intern nur über die numerische ID angesprochen.

**Takt [Claude, nach Review]:**

- Abgefragt wird nur, wenn GitLab eingeschaltet ist (§8).
- Alle 30 s, solange eine Pipeline läuft oder ansteht; sonst alle 3 min. Ein Druck auf eine Pipeline-Taste fragt deren Einheit sofort neu ab (höchstens alle 30 s).
- Ein Durchgang hat ein Gesamtlimit von 20 s, einzelne Aufrufe 10 s; höchstens 4 Aufrufe gleichzeitig; nie zwei Durchgänge gleichzeitig.
- Höchstens 20 eingetragene Projekte. **[Claude]**
- Ein Durchgang ist gut, wenn der Nutzer bekannt ist und mindestens ein Projekt geantwortet hat: normaler Takt; den Fehler eines einzelnen Projekts zeigt dieses Projekt.
- Bei 429 gilt immer Backoff mit `Retry-After`. Hat nichts geantwortet, verdoppelt sich der Abstand bis 10 min; bei Netzfehlern und Timeouts beginnt er bei 30 s.

## 8. Einschalten, Einstellungen, Token

**Einschalten [Claude, nach Review; ersetzt alle früheren Regeln]:**

- Ein Schalter „GitLab“ im Property Inspector (`ui/vibetribe.html`), sichtbar an **jeder** VibeTribe-Aktion, nicht nur an den Pipeline-Aktionen. Darunter, nur wenn eingeschaltet: Adresse, Projekte, Token.
- **Aus** (Vorgabe): Die Quelle ist im Hub nicht registriert, kein Poller, kein Netz, kein Token gelesen, keine CI-Zeile. Pipeline-Tasten zeigen „GitLab off“.
- **An ohne gültigen Token:** Quelle registriert, CI `down`, kein Abruf außer `GET /user` nach dem Speichern eines Tokens.
- „Token entfernen“ ist an jeder VibeTribe-Aktion erreichbar und schaltet GitLab zugleich aus.

**Einstellungen:** Schalter, Adresse und Projekt-IDs liegen in den globalen Einstellungen (wie `preferPinned`). Die Adresse ist eine `https`-Origin (Vorgabe `https://gitlab.com`); alles andere wird abgelehnt. Beim Eintragen prüft das Plugin jedes Projekt und zeigt Name und Default-Branch oder den Fehler. Der Property Inspector zeigt den Verbindungszustand („angemeldet als `<name>`“, Token läuft ab am …, oder der Fehler), **nie** Teile des Tokens.

**Token [Claude, nach Review]:**

- Speicher: `%USERPROFILE%\.vibetribe\gitlab-token`, verschlüsselt mit Windows-DPAPI (`CurrentUser`). Im verschlüsselten Inhalt steckt neben dem Token die Origin, für die er gilt. Ändert der Nutzer die Adresse, wird der Token verworfen und muss neu eingegeben werden.
- Eingabe: Der Property Inspector schickt den Token einmal per `sendToPlugin`; das Plugin verschlüsselt, speichert und vergisst die Eingabe. Die Adresse aus dem Feld geht mit; ist sie ungültig, wird nichts gesendet, und passt sie nicht zur eingestellten, wird der Token abgelehnt. Der Builder bestätigt, dass das SDK-Log (`<Plugin>/logs`) Nutzdaten von `sendToPlugin` auf keiner Stufe mitschreibt; sonst braucht es einen anderen Weg.
- `plugin.ts` leitet heute jedes `sendToPlugin` an den `SetupController`; es braucht eine Weiche nach Nachrichtenart.
- DPAPI ohne native Node-Module über `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive`, Skript als Argument, Token und Blob über stdin/stdout, nie über Kommandozeile oder Umgebung. Entschlüsselt wird einmal beim Einschalten bzw. Start, asynchron; der Klartext bleibt nur im Speicher. Ist der Token gerade nicht lesbar (z. B. Zeitlimit unter Last), wird nach 30 s erneut gelesen, dann in doppelten Abständen bis höchstens alle 10 min.
- Scheitert DPAPI (z. B. Constrained Language Mode, AppLocker): „Token not saved“ im Property Inspector, GitLab bleibt `down`. **Nie** ein Klartext-Ersatz.
- Senden: Header `Authorization: Bearer <token>`, `redirect: "error"` (keine Umleitung mit Token). Nur an die gespeicherte Origin.
- Rechte: Ziel ist ein Personal Access Token nur mit `read_api`. Reicht das nicht, wird das kleinste ausreichende Recht in der README dokumentiert; `api` nur nach Rückfrage beim Nutzer.
- Ablauf: Läuft der Token in weniger als 7 Tagen ab, zeigt die Pipeline-Live-Taste einen bernsteinfarbenen Rahmen und die CI-Zeile `stale`, der Property Inspector das Datum.

## 9. Architektur

- **Hub:** Quelle `ci:gitlab` mit eigenem Poller (Muster `UsagePoller`/`RemotePoller`: Ports für Netz, Datei, Uhr, DPAPI). Eigener Speicher für Einheiten und Gesehen-Marken, getrennt vom Session-Store. `HubState` bekommt `pipelines` (Einheiten in Dringlichkeitsfolge, mit Zustand, Fix-läuft, gesehen, Sprungziel) und die Quelle in `sources`, nur wenn eingeschaltet.
- **Deck:**
  - Neue Rollen `pipelines` und `pipeline` in `keys.ts`. `KeyRegistry` indexiert heute nur `role === "slot"`; das wird erweitert.
  - Neue `DeckCommand`s, z. B. `open_pipeline` und `pipeline_seen`.
  - Zuordnung der Pipeline-Tasten: `SlotTable` (`packages/core/src/slots.ts`) ist auf `SessionView`, Pins und Reservierungen zugeschnitten. Gebaut wird eine zweite, einfachere Tabelle (Einheit behält Taste, Dringlichkeit füllt freie Tasten), kein Umbau der Session-Tabelle. **[Claude, nach Review]**
  - `Deck` (heute rund 300 Zeilen) wird nicht weiter aufgebläht; die Pipeline-Logik kommt in eigene Dateien.
  - **Bildbudget:** Das Budget von 10 Bildern pro Sekunde (core `planFrames`) gibt Claude-Tasten Vorrang. Pipeline-Tasten atmen nur mit dem Rest und fallen bei Knappheit zuerst auf feste Bilder zurück (Anti-Ziel 1). Neuer Inhalt einer Pipeline-Taste (erstes Bild, GitLab an/aus, neue Einheit) geht trotzdem raus, nach Claudes Zustands- und Atembildern: eine Taste bleibt nie leer oder veraltet, nur ihr Atmen wird gedrosselt.
- **Renderer:** neue Kacheln für Pipeline-Live-Taste und Pipeline-Taste im Paket `render`, beide Varianten, Beispiele in `scripts/samples.ts`, Messung mit `pnpm tiles:measure`, Status-Kachel mit fünfter Zeile. Danach das Claude-Design-System neu bauen.
- **Debug-Seite:** Abschnitt „GitLab“ mit Einheiten, letztem Durchgang, Fehlern, Takt; nie Token, Header oder vollständige Antworten.
- **Drift:** `pnpm drift` prüft, ob die eingestellte Instanz die genutzten Endpunkte kennt (ohne Token-Inhalt im Log).
- **ADR:** „GitLab-Pipelines als Quelle im Hub“: Abfrage statt Webhooks (der Hub läuft lokal ohne öffentliche Adresse), Opt-in, Trennung von der Claude-Gesundheit.

## 10. Fehler

| Fall | Anzeige | Verhalten |
|---|---|---|
| GitLab aus | Pipeline-Tasten „GitLab off“; keine CI-Zeile | nichts läuft |
| An, kein Token / 401 / 403 | Pipeline-Live-Taste roter Rahmen, CI `down`, Pipeline-Tasten „Set token“ | nach 401/403 nur noch `GET /user` alle 10 min, bis ein neuer Token gespeichert ist |
| Token läuft in < 7 Tagen ab | bernsteinfarbener Rahmen, CI `stale` | normal weiter |
| Projekt 404 | Taste des Projekts `Not found` | andere Projekte laufen weiter; seine Einheiten bleiben gemerkt und sichtbar, auch nach einem Neustart. Es wird im normalen Takt weiter gefragt, hält den 30-s-Takt aber nicht; schlägt schon das Nachschlagen nach dem Start fehl (404, kein Zugriff), höchstens alle 10 min |
| Ein Projekt antwortet nicht fehlerfrei, andere schon | seine Tasten nach 5 min `As of 14:32` (seine letzte gute Antwort, auch nach einem Neustart), bernsteinfarbener Rahmen an der Pipeline-Live-Taste | normaler Takt (§7); je eine Log-Zeile bei Beginn und Ende, nur mit Anzahl |
| Netz weg, 5xx, Timeout bei allen Projekten | Daten bleiben stehen, nach 5 min `As of 14:32`, CI `stale`, bernsteinfarbener Rahmen an der Pipeline-Live-Taste | Backoff (§7) |
| Firmen-Zertifikat auf eigenem Server | CI `down`, Hinweis „TLS error“ im Property Inspector | bekannte Grenze: Die Node-Laufzeit von Stream Deck nutzt nicht den Windows-Zertifikatsspeicher. Die README nennt das; eine Lösung ist nicht Teil von v1. |
| Umleitung | wie Netzfehler, Log „redirect refused“ | Token wird nie umgeleitet |

## 11. Tests und Grenzen

- vitest wie bisher: Poller und Takt, Einheiten-Bildung (MR-Varianten, Zeitplan, Tags), Lebensdauer (§5) inklusive Retry und „Fix läuft“, Dringlichkeit, Sprungziel und Origin-Prüfung des Öffners, Trennung von `homeHealth`/`statusAlert`, Bildbudget mit Claude-Vorrang, Renderer, Property-Inspector-Nachrichten und Weiche.
- DPAPI hinter einem Port; zusätzlich ein Vertragstest für das stdin/stdout-Protokoll des PowerShell-Aufrufs mit einem Fake-Prozess. Der echte DPAPI-Weg nur in einem manuell gestarteten Probe-Skript.
- GitLab-Antworten als Fixtures im Repo, ohne echte Namen oder Projekte des Nutzers (Platzhalter `h2k`).
- Tests berühren nie das Netz, nie die Ports 43710/37710/31710/25710, nie `%APPDATA%\Elgato`, `%APPDATA%\vibetribe`, `%USERPROFILE%\.vibetribe` oder echte Tokens.
- Kein Token, keine Projektnamen und keine Pipeline-URLs des Nutzers in Logs, Fixtures, Screenshots oder im öffentlichen Export.
- Store: Das Feature geht frühestens mit der Version nach der Freigabe von 1.0.1.0 in den Marketplace. Store-Text und README erklären, dass GitLab optional und ausgeschaltet ist.

## 12. Herkunft der Änderungen in Revision 2

Nach dem Builder-Check: Bedeutung von „aktiviert“, Gedächtnis über Neustarts, Platz der Live-Taste, Verhalten ohne `GET /pipelines`. Nach dem Review: ein Schalter statt vier Regeln, CI getrennt von der Claude-Gesundheit, eigener Öffner mit Origin-Prüfung, Token an Origin gebunden und ohne Umleitung gesendet, Retry-Regel und „neuer = größere ID“, Einheiten nach Quelle und MR-Varianten, angepasster Takt mit Grenzen, eigene Tasten-Tabelle, Bildbudget mit Claude-Vorrang, DPAPI-Fehlerfall, Token-Ablauf, TLS-Grenze. Vom Nutzer nach dem Review: `manual` ruhig; v1 nur eingetragene Projekte.

## 13. Dem Builder überlassen

- Mittelzeichen der Pipeline-Live-Taste und die Wörter auf den Kacheln (Kachel-Vertrag, beide Varianten messen)
- Aufteilung in Dateien im Hub, solange die Muster von `UsagePoller` gelten
- Genaue Formulierung der Hinweise und Fehlermeldungen (Englisch, ≤ 11 Zeichen für Status-Hinweise)
- Reihenfolge der Umsetzung (sinnvoll: Hub-Quelle mit Fixtures, dann Deck und Renderer, dann Property Inspector, Schalter und Token, dann Profil)
