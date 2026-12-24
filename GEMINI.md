# Verbindliche Arbeitsregeln für Pub Golf (C:\pub-golf)
1. **Sicherheit vorab:** Erstelle vor jeder Dateiänderung zuerst einen Git-Sicherungs-Commit (git add . ; git commit -m "Backup vor Update"), falls ungespeicherte Änderungen vorliegen.
2. **Kein Code-Verlust:** Lösche niemals bestehende Spiellogik und schreibe niemals Platzhalter- oder TODO-Kommentare wie // Original Code hier oder // TODO.
3. **Geheimhaltung:** Lies, ändere oder committe niemals die Datei config.js.
4. **Abschluss-Check:** Prüfe nach jeder Änderung an JS-Dateien die Syntax (cmd /c "node --input-type=module --check < app.js" usw.) und erstelle bei 0 Fehlern einen sauberen Abschluss-Commit (git add . ; git commit -m "Update abgeschlossen").
5. **Kontext-Index pflegen:** Aktualisiere nach jeder größeren Code-Änderung kurz die Datei `PROJECT_CONTEXT.md` mit den wichtigsten neuen Funktionen, State-Feldern und ungefähren Zeilennummern in `app.js`, `features.js` und `data.js`, damit zukünftige Chats sofort gezielt an die richtige Stelle springen können.
