# WenruiOS

Two apps I designed to run my own time and money. This is the public copy at [personalos.wenruixu.com](https://personalos.wenruixu.com), filled with invented data and a joke fortune of $88,888,888.88.

![Time](assets/time-en.webp)

- **Time** turns all-day events from Google Calendar and to-dos from Google Tasks into one timeline beside your projects. In my own copy, changes sync back to Google. This copy uses sample items and connects to nothing.
- **Money** is a double-entry ledger in dollars and yuan. It tracks net worth, spending, investments and cards, and forecasts cash from upcoming bills and pay.

![Money](assets/money-en.webp)

## Look around

- The skyline changes with the hour and the holiday. Add `?festival=spring` or `?hour=21` to see another day.
- Finish a task in Time, or click the net worth in Money five times.
- The front page has a piano, a tennis rally and a ski run, because those are what I do when I close the laptop.

## Run it

Serve this folder with any static file server and open the address it prints.

```bash
python -m http.server 8000
```

Edits stay in the browser tab and reset on reload. Switch between Chinese and English at the top right.

## How it is made

Plain HTML, CSS and JavaScript, with no framework and no build step.

| Path | Contents |
| --- | --- |
| `time/index.html` | The Time app |
| `time/demo.js` | Invented plans and an in-memory stand-in for the server |
| `money/ledger.js` | Balances, currency conversion and reports |
| `money/wealth.js` | Cash forecast, budgets, assets and policies |
| `money/demo.js` | An invented ledger that always adds up to the same lucky number |
| `shared/i18n.js`, `shared/en.js` | The language switch and the English text |
| `shared/joy.js` | Holidays, evenings and small celebrations |
| `shared/play.js` | The piano, the tennis ball and the ski slope |
| `shared/terms.js` | A fictional academic calendar built around today |

My own copy adds sign-in, storage, backups and a bookkeeping interface for an AI assistant. Those parts stay private.

Weather comes from [Open-Meteo](https://open-meteo.com). Bank names appear only as sample account labels.

© Wenrui Xu
