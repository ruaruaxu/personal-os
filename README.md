# Personal OS

Two small web apps for running your own time and money. Fork them, change one file, and make them yours.

[Try it](https://personalos.wenruixu.com) in English or Chinese, on a computer or a phone.

![Time](assets/time-en.webp)

**Time** puts all-day events, to-dos and projects on one timeline. Deadlines catch fire as they approach.

![Money](assets/money-en.webp)

**Money** is a double-entry ledger in dollars and yuan. It draws where the money sits, tracks spending and investments, and forecasts cash from upcoming bills and pay.

## Make it yours

1. Fork this repository and delete `CNAME`, which points to my address.
2. Edit `shared/config.js`.

   ```js
   name: 'WenruiOS',   // your name for it
   color: '',          // your main color, such as '#0f766e'
   keepEdits: false,   // true keeps your edits in this browser
   ```

3. Open it with any static file server, or publish it with GitHub Pages.

   ```bash
   python -m http.server 8000
   ```

There is no framework, account or build step. To go further:

| To change | Edit |
| --- | --- |
| Projects, plans, notes and documents | `workspace` in `time/demo.js` |
| Calendar events and to-dos | `google` in `time/demo.js` |
| Accounts, spending and holdings | `money/demo.js`. `FORTUNE` is the net worth it adds up to. |
| Terms and school dates | `shared/terms.js` |
| Greetings, holidays and charms | `hello`, `scenes` and `charms` in `shared/joy.js` |
| Words in either language | `shared/en.js` |
| Balances, currency conversion and reports | `money/ledger.js` |

## Before you rely on it

This copy is a working sample with invented data. With `keepEdits` on, your changes live in one browser and nowhere else, so clearing its data erases them. There is no sign-in, sync or backup, and nothing connects to Google or a bank.

To use it every day, replace the in-memory server in `time/demo.js` and `money/server.js` with your own. Both answer a few `/api/` requests, so any small backend will do. Keep real plans and accounts out of a public repository.

## A few things to find

- The skyline follows the hour and the holiday. Add `?festival=spring` or `?hour=21` to see another day.
- Finish a task in Time, select the charm in Money, or click the net worth five times.

## Credits

Designed by [Wenrui Xu](https://wenruixu.com). Weather comes from [Open-Meteo](https://open-meteo.com). Bank names appear only as sample account labels.

The code is available under the [MIT License](LICENSE). The WenruiOS name and wordmark are not included, so please give your copy its own name.
