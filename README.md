# jakreknes

Statická aplikace používá nativní ES moduly. Stačí ji obsloužit přes HTTP bez sestavování.
Pro lokální spuštění použijte `python -m http.server 8000 --bind 127.0.0.1`.
Běžné spuštění se připojuje ke skutečnému API.

Vstupní modul `src/main.js` propojuje relaci, kalendář a plány. Volání serveru
jsou v `api.js`, práci s časem zajišťuje `time.js` a společné funkce rozhraní `ui.js`.

## Regresní kontroly

Testy používají smyšlená data. Prohlížeč načítá soubory přímo z repozitáře
přes zachycené požadavky. Všechna volání API se simulují.
Pro spuštění použijte Node.js 24 a Python 3.10+ s Playwrightem a Chromiem.

```sh
node --test tests/*.test.mjs
python -m pip install playwright
python -m playwright install chromium
python tests/regression.py
python tests/login.py
python tests/notifications.py
python tests/shell.py
python tests/activities.py
```

Pokud je v PATH dostupný chromium, test použije tuto instalaci.
