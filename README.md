# Personal OS

*Time is money. Money is time.*

Two small web apps for running your own time and money. Fork them, change one file, and make them yours. Then let an assistant such as Codex or Claude keep them up to date.

[Try it](https://personalos.wenruixu.com) on a computer or a phone. It opens in English, and a button at the top switches to Chinese.

![Time](assets/time-en.webp)

**Time** works in days. It puts all-day events, to-dos and projects on one timeline, and deadlines catch fire as they approach. Keep meetings and anything else with a clock time in your calendar app, which can also remind you. The two are made to be used together.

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
| Banks, card faces and pictures of belongings | `money/showcase.js` and `money/card-art.js`. All of them are invented and drawn as SVG. |
| Terms and school dates | `shared/terms.js` |
| Greetings, holidays and charms | `hello`, `scenes` and `charms` in `shared/joy.js` |
| Words in either language | `shared/en.js` |
| Balances, currency conversion and reports | `money/ledger.js` |
| What an assistant can do | `agent/` |

## Let an assistant run it

With [Node](https://nodejs.org) 22 or newer, start it on your own computer. Add `--empty` to begin without the sample plans and entries.

```bash
node agent/server.mjs
```

Then connect your assistant once.

```bash
codex mcp add personal-os --url http://127.0.0.1:8787/mcp
claude mcp add --transport http personal-os http://127.0.0.1:8787/mcp
```

Now ask in your own words:

- "Lunch, 12.50, on the credit card."
- "Here is a photo of a receipt. Record it."
- "Move the paper deadline to Friday."
- "Where did my money go this month, and how does it compare with last month?"

It can record entries, plan and finish items, search, and analyze spending, savings and net worth. Reading is free. Every change comes with a preview, and the tools refuse to save without your confirmation. Nothing can be deleted this way.

The apps and the assistant share the same files in `my-data/`, which Git ignores. Only your computer can reach the server.

## Before you rely on it

The public site is a sample with invented data. Its edits disappear on reload, or stay in one browser with `keepEdits` on.

The local server saves to plain files, with no sign-in, sync or backup, so copy `my-data/` somewhere safe. Nothing connects to Google or a bank. Keep your real data out of a public repository.

## A few things to find

- The skyline follows the hour and the holiday. Add `?festival=spring` or `?hour=21` to see another day.
- Finish a task in Time, select the charm in Money, or click the net worth five times.

## Credits

Designed by [Wenrui Xu](https://wenruixu.com). Weather comes from [Open-Meteo](https://open-meteo.com). Bank names appear only as sample account labels.

The design and the code are available under [CC BY-NC 4.0](LICENSE): make your own copy for noncommercial use, and say where it comes from. The WenruiOS name and wordmark are not included, so please give your copy its own name.
