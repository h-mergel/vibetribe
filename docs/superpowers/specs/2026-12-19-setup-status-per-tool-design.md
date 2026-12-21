# Setup-Status pro Werkzeug (Design, kurz)

Stand: 2026-12-19, vom Owner freigegeben (Skizze im Chat).

## Warum

Ein Klick auf „Set up hooks“ richtet Claude Code **und** opencode ein, ebenso „Set up in WSL“. Die Einstellungsseite sagt das nicht: Überschrift „Claude Code hooks“, Status „Set up on Windows“, und „opencode in WSL“ sieht wie ein eigener Einrichtungsschritt aus, ist aber nur die Adresse für den Tastendruck. Wer nur opencode benutzt, findet keinen Knopf.

## Ziel

Pro Rechner ein Block mit einer Zeile pro Werkzeug und gemeinsamen Knöpfen:

```
Setup
  Windows                     (auf dem Mac: This Mac)
    Claude Code   Set up
    opencode      Set up      (Needs an update / Not set up / Not found)
    [ Update ]  [ Remove ]

  WSL (Ubuntu)
    Claude Code   Set up
    opencode      Not found
    [ Set up in WSL ]  [ Remove from WSL ]

opencode web address (WSL)
  [ http://localhost:4096 ]
```

## Entscheidungen

- Zustand je Werkzeug: Claude Code `missing | outdated | installed`; opencode dieselben drei oder `null` = „Not found“ (opencode hat auf diesem Rechner nie gelaufen).
- Der Gesamtzustand eines Rechners (Knöpfe, Alarm der Status-Taste) bleibt wie heute: Claude Code entscheidet; ist Claude Code eingerichtet und opencode da, aber ohne aktuelles Plugin, gilt „outdated“.
- WSL prüft opencode jetzt auch (vorher nur Claude Code). Folge: Ist Claude Code in WSL eingerichtet und opencode in WSL ohne aktuelles Plugin, zeigt die Status-Taste „needs an update“ wie unter Windows.
- Knöpfe heißen „Set up“ / „Update“ / „Remove“ (Windows, Mac) und „Set up in WSL“ / „Update in WSL“ / „Remove from WSL“.
- Die opencode-Adresse wird ein eigener Abschnitt „opencode web address (WSL)“, sichtbar wie heute nur mit WSL.
- Ein opencode-Pfad in WSL, der sich nicht lesen lässt (etwa ein Link über die Freigabe), zählt als „Not found“ und verdeckt den Stand von Claude Code nicht; neu gelesen wird beim nächsten Öffnen der Seite.
- Keine Kachel ändert sich, das Reporter-Bundle bleibt gleich (nur `@vibetribe/reporter/setup`).

## Nicht-Ziele

- Werkzeuge einzeln einrichten oder entfernen.
- Erkennen, ob opencode gerade läuft oder neu gestartet werden muss.
