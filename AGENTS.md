# Guide for assistants

This repository holds two web apps, Time and Money. People use them, and ask you to keep them up to date or to change how they look.

## Keeping the data

Use the `personal-os` MCP tools. If they are missing, ask the user to run `node agent/server.mjs` and connect it as the README describes. Do not edit files in `my-data/` by hand.

1. Read first. `money_accounts` and `time_items` return the exact IDs and keys. Ask when a name matches more than one.
2. Preview with a `prepare` tool, and show every field, the before and after, and any possible duplicate.
3. Wait for a clear yes to that preview. A request to record something is not a yes.
4. Save with the matching `_confirmed` tool and the unchanged arguments, then report the status it returns.

From a photo of a receipt, record the total as one entry on the printed date, put the shop and items in the memo, and check for a duplicate. Ask about anything you cannot read.

Paying a credit card is `repay`, never `expense`. When a save cannot be confirmed, read again before retrying. Nothing can be deleted, so mark items done or tell the user where to remove them.

Time works in days and sends no reminders. When something has a clock time, or the user wants to be reminded, suggest their calendar app and offer to add it there if you have access.

## Answering questions about money

Use `money_analyze` and `money_search`. They only read. State the period and currency, and say when a month is unfinished. Describe what the ledger shows, and leave investment advice out.

## Changing the apps

Start with `shared/config.js`. The README lists where everything else lives. There is no build step. Serve the folder, reload, and check a phone width as well. Keep both languages in step through `shared/en.js`. Never commit `my-data/`.
