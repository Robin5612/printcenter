# Live-Betrieb

GitHub und die Sites-Quellverwaltung erhalten denselben Commit. Die Anwendung
läuft auf https://printcenter-robin.robin1999.chatgpt.site/ mit D1 und R2.
Nginx auf v2202608397611499388.supersrv.de leitet lediglich dorthin um.
Für Login und E-Mail-Links immer die HTTPS-Adresse verwenden.

Konfiguration über Sites: PUBLIC_APP_ORIGIN (HTTPS), EMAIL_ENCRYPTION_KEY
und PRINTCENTER_OWNER_EMAIL (beide als Secrets). Bei der ersten Anmeldung
werden alte Klartext-Zugänge und Lieferantenlinks invalidiert. Die einmalige
Einrichtung für Admin 1 erfolgt unter /backend/einrichten über das
angemeldete ChatGPT-Eigentümerkonto. Für Kunden neue Einrichtungslinks
im Backend versenden. Backups enthalten keine Passwort-Hashes.

Lokaler Test ohne externe Dienste: nach dem Build
`node --test tests/*.test.mjs` mit Node 22.13 oder neuer.
