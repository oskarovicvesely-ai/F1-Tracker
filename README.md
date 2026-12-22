# F1 Tracker

Přehled aktuální F1 sezóny: kalendář závodů, odjeté závody a tabulky
jezdců i týmů. Statická stránka (`index.html`, `script.js`, `styles.css`)
čte `data/f1-data.json`, který denně aktualizuje GitHub Actions workflow
z formula1.com (záložně z eCal ICS feedu).

## Sezóna

Sezóna se volí automaticky: aktuální rok, v prosinci už rok následující
(zimní pauza ukazuje příští sezónu). Přepsat jde proměnnou prostředí
`F1_SEASON`, například `F1_SEASON=2027 python3 server.py`.

Před startem sezóny 2027 stránka ukazuje oficiální kalendář (24 závodů,
start 14. 3. 2027 v Bahrajnu, 10 sprintů) a potvrzenou sestavu jezdců
s 0 body. Jakmile formula1.com začne servírovat živá data, převezmou
přednost. Částečná data (například feed jen se zbývajícími závody)
nikdy nepřepíšou celý kalendář.

## Lokální spuštění

```sh
python3 server.py          # http://localhost:8000
python3 scripts/update_f1_data.py   # ruční aktualizace data/f1-data.json
```

Aktualizace na sezónu 2027 připravena s pomocí AI (Muse).
