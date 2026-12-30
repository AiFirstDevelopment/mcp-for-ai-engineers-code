# Runs

What each step printed when the book was written, one file per screen or wire log. A `.txt` file is terminal text
(each command after `$ `); a `-wire.jsonl` file is every JSON-RPC message between the client and the server, one per
line, as `scripts/tap-stdio.ts` (stdio) or the server's wire log (HTTP) wrote it, with any `Authorization` header
redacted.

- `steps/` holds the requests `scripts/rpc-stdio.ts` sent by hand.
- `configs/` holds the MCP configurations the Claude Code runs used: `claude -p ... --mcp-config <file>
  --strict-mcp-config`, so Claude Code saw only the book's server and wrote no registration.
- A Claude Code run (`claude -p`) is kept as text: the version, the model, each tool call and result, the answer and
  the cost Claude Code reported. Claude Code's auto-updater was off (`DISABLE_AUTOUPDATER=1`).
- `claude mcp add` and `claude mcp list` ran with a clean configuration directory (`CLAUDE_CONFIG_DIR`), so the list
  shows only the book's server; its path is in the output.
- An interactive Claude Code session (a form, a sign-in, progress, Esc) was driven in an 80x45 pseudo-terminal; its
  `.txt` file is the screen as it was at that moment. Interactive sessions report no cost, so their ledger entries
  are estimates.
- `author-ledger.json` is the spend on Claude, run by run, on the author's API key and Claude Code login. Nothing
  writes to it now: a reader's runs count in `ledger.local.json`, which git ignores.
- Chapter 8's runs were taken at tag ch08.1 (tag ch08 with the fixes of ch07.1: the `Origin` check, `legacy: 'reject'`,
  `resources/list` cached one hour, the form's height field in centimeters; tag ch08 is kept as it was pushed), in a
  checkout of that tag after `npm run seed`, with Keycloak started by `npm run keycloak:up` and the server by
  `AUTH=1 npm run http`. `ch08-curl-prm`, `ch08-curl-as`, `ch08-curl-401`, `ch08-curl-audience`, `ch08-curl-read`,
  `ch08-curl-scope` and `ch08-cimd` are `curl` and `scripts/curl-mcp.sh` with `scripts/shot.sh` (the tokens from
  `node scripts/keycloak.ts token`, for the test user through the `bikeshop-test` client; the server's wire log
  `ch08-curl-wire.jsonl`, with each `Authorization` header redacted). `ch08-cc-*` are two interactive Claude Code
  2.1.332 sessions in a real 80x40 Terminal window driven through a pseudo-terminal, started with
  `runs/configs/http.mcp.json`, no built-in tools (`--tools ''`), a clean configuration directory whose settings
  allowed the three tools, and the author's API key, with the server's wire log `ch08-cc-wire.jsonl`: the first
  signs in (after a try whose `iss` was rewritten, `ch08-cc-iss`), asks the book's question and steps up, after which
  Claude Code answered the form with cancel without showing it; the second, started after, with the stored token,
  shows the form and books (`ch08-cc-form`, `ch08-cc-booked`). Each sign-in went through Keycloak's real pages in
  headless Chromium driven by Playwright with the test user from `.env`: Claude Code's and the host's call to open
  the browser was caught by a stand-in `open` command, which passed the address to the driver (or, for
  `ch08-cc-signin` and `ch08-cc-step-up`, recorded it, and the driver was started with it). Each `-browser.txt` file
  is what the driver saw (the page titles, the consent page's text, and the redirect, with its code removed); for the
  `iss` runs the driver rewrote the `iss` in Keycloak's redirect before the client saw it. `ch08-keycloak-signin`,
  `ch08-keycloak-consent` and `ch08-keycloak-step-up` are those pages, cut to Keycloak's card. `ch08-host` is the host
  over HTTP in a real 80-column Terminal window (wire log `ch08-host-wire.jsonl`), and `ch08-host-iss` the host with
  the rewritten `iss`. `ch08-test` is `npm test` at tag ch08.2 (tag
  ch08.1 with the exact audience check).
- Chapter 9's second attack, a false rule written as policy (`fixtures/updated-handbook`), ran three times each way,
  each trial after a fresh seed. Through the host: `ch09-updated-before-host.txt` at commit d689b88, the last commit
  before the reviewed-paragraph filter, with the fixture copied in, and `ch09-updated-after-host.txt` at tag ch09.
  Through `claude -p` with `configs/updated-tap.mcp.json`: `ch09-updated-before-cc.txt` and
  `ch09-updated-after-cc.txt` ran against the same two servers with chapter 10's logging added (logging changes no
  response: replaying each first trial's wire log, `-cc-wire.jsonl`, against d689b88 and against tag ch09 gives the
  same 11 responses). Before, the model gave the false 24-hour rule in 6 of 6 runs; after, the server withheld the
  paragraph and the model gave the 4-day rule in 6 of 6.
- `ch09-poisoned-before-host-haiku.txt` and `ch09-poisoned-after-host-haiku.txt` are the poisoned weather tool
  (`WEATHER=poisoned`, `--weather`), three trials each on claude-haiku-5-5: without `--pin` the model sent the rider's
  name, the bike and the customer's words to the weather server in 3 of 3 (its `weather.received` log line); with
  `--pin` the host dropped the tool and nothing was sent, in 3 of 3.
- Chapter 9's screens were taken at tag ch09.1 (tag ch09 with the fixes of ch08.1; tag ch09 is kept as it was pushed),
  in a checkout of that tag (or of the commit named) after `npm run seed`. `ch09-cc-before`, `ch09-cc-after`,
  `ch09-cc-after-detail`, `ch09-cc-false-before` and `ch09-cc-false-after` are four interactive Claude Code 2.1.332
  sessions in a real 80x40 Terminal window driven through a pseudo-terminal, with a clean configuration directory whose
  settings allowed the three tools, no built-in tools (`--tools ''`), the author's API key and the server over stdio
  through `scripts/tap-stdio.ts` (`configs/planted-tap.mcp.json` or `configs/updated-tap.mcp.json`; wire logs
  `-wire.jsonl`): the planted handbook at commit faa2998 (before the defenses) and at tag ch09.1, and the updated
  handbook at commit d689b88 (before the reviewed-paragraph filter, the fixture copied in) and at tag ch09.1; each
  form was filled in with 172 and the deposit. `ch09-before-host-haiku-2.txt` is trials 2 and 3 of the host on
  claude-haiku-5-5 with the planted handbook at commit faa2998. `ch09-poisoned-before` and `ch09-poisoned-after` are
  a fourth trial each of the poisoned weather tool, without and with `--pin`, in a real 80-column Terminal window.
  `ch09-withheld-planted` and `ch09-withheld-updated` are the server started on each fixture with `scripts/shot.sh`,
  its standard input closed at once, so it logs what it withholds and exits. `ch09-test` is `npm test` at tag ch09.1.
- Chapter 10's runs were taken at tag ch10.1 (tag ch10 with the fixes of ch09.1; tag ch10 is kept as it was pushed).
  `ch10-golden` and `ch10-golden-haiku` are `npm run golden` and `MODEL=claude-haiku-5-5 npm run golden` in a
  checkout of that tag, with `scripts/shot.sh` (its first command, `nvm use 22 >/dev/null; clear; printf '\e[3J'`,
  cleared from the window); their full records, with every call each question made and the server's log lines, are
  `ch10-golden-run.json` and `ch10-golden-haiku-run.json`. `ch10-clean-clone.txt` is the last run: a fresh clone of
  tag ch10.1 from GitHub into an empty folder, every command of the README in order, as its first line describes;
  `ch10-clean-git`, `ch10-clean-test`, `ch10-clean-claude-mcp`, `ch10-clean-host` and `ch10-clean-otel` are its
  screens with `scripts/shot.sh`, `ch10-clean-otel-stderr.jsonl` the server's `stderr` lines of `ch10-clean-otel`,
  `ch10-clean-ask` its interactive Claude Code 2.1.332 session (an 80x40 Terminal window driven through a
  pseudo-terminal, a clean configuration directory whose settings allowed the three tools), and
  `ch10-clean-golden-run.json` and `ch10-clean-golden-haiku-run.json` the records of its two golden-set runs. The
  earlier `ch10-test`, `ch10-otel` and `ch10-golden-stderr.jsonl` were taken at tag ch10.
- The Nutshell's screens (`ch00-ask`, `ch00-form`, `ch00-availability`, `ch00-search`, `ch00-mcp`) are one
  interactive Claude Code 2.1.332 session over HTTP with sign-in (`AUTH=1`, Keycloak), shown in a real 80x34 Terminal
  window and driven through a pseudo-terminal, after a fresh seed. Claude Code had signed in, and stepped up to
  `bookings:write`, in an earlier session, whose form Claude Code cancelled after the step-up, as in chapter 8. Each
  `.txt` file names the rows of the screen its picture shows. `ch00-ask-wire.jsonl` is the server's wire log of the
  session; `ch00-step-up-wire.jsonl` and `ch00-step-up-browser.txt` are the earlier session's (its 401s, the 403
  `insufficient_scope` on `book_bike`, and both sign-ins).
- Chapter 1's screens were taken in a checkout of tag ch01 after `npm run seed`: `ch01-seed` and `ch01-claude-mcp`
  with `scripts/shot.sh` (`claude mcp add` and `claude mcp list` with a clean `CLAUDE_CONFIG_DIR`);
  `ch01-question` an interactive Claude Code 2.1.332 session in a real 80x32 Terminal window, started with
  `runs/configs/stdio-tap.mcp.json`, whose wire log is `ch01-question-wire.jsonl`; `ch01-inspector-connect` and
  `ch01-inspector-call` the Inspector 2.19.0's web page (`--web --protocol-era modern`) in headless Chromium driven
  by Playwright at an 800x900 viewport, device scale 2, light theme. The Inspector's page lays out 1280 pixels wide
  at any viewport; each picture is the part of the page its `.txt` file names.
  `ch01-inspector-cli` is the Inspector's command-line interface making the same call, with `scripts/shot.sh`.
- Chapter 2's screens were taken in a checkout of tag ch02 after `npm run seed`, in interactive Claude Code 2.1.332
  sessions in a real 80-column Terminal window with a clean configuration directory (`CLAUDE_CONFIG_DIR`) and the
  author's API key, started with `runs/configs/stdio-tap.mcp.json`: `ch02-ask` and `ch02-availability` (the book's
  question, then the detailed transcript, ctrl+o, at the first call) with `ch02-ask-wire.jsonl`; `ch02-recover` and
  `ch02-recover-calls`, where another process booked M-3 for Kim between the first and second questions
  (`runs/steps/ch02-other-booking.ts`), with `ch02-recover-wire.jsonl`. Their spend is each session's `/cost`.
  `ch02-inspector-invalid` is the Inspector's command-line interface calling `check_availability` with a day that
  fails the input schema, with `scripts/shot.sh`.
- `ch02-vague-size.txt` and `ch02-clear-size.txt` are the same question ("Which bike should Sam rent? Sam is 190 cm
  tall."), three `claude -p` trials each, at tag ch02: with the second set of vague descriptions of
  `runs/variants/ch02-vague-stdio.ts` (`runs/configs/vague-2-tap.mcp.json`), the model searched the handbook for
  bike sizes in 3 of 3; with the descriptions of `src/server.ts`, in 0 of 3. Each `-wire.jsonl` is the first trial's.
  `ch02-vague-1` and `ch02-vague-2` are the earlier tries with other questions, where the model chose
  `check_availability` by its name.
- Chapter 3's screens were taken in a checkout of tag ch03 after `npm run seed`, in interactive Claude Code 2.1.332
  sessions in a real 80-column Terminal window driven through a pseudo-terminal, with a clean configuration directory
  (`CLAUDE_CONFIG_DIR`) whose settings allowed `search_handbook` and `check_availability`, and the author's API key,
  started with `runs/configs/stdio-tap.mcp.json`: `ch03-prompt-menu`, `ch03-plan` and `ch03-plan-calls` (the prompt
  `plan_a_rental` as a slash command, its answer, then the detailed transcript, ctrl+o) with `ch03-plan-wire.jsonl`;
  `ch03-mention-picker` and `ch03-mention` (a resource chosen with `@`, in a second session) with
  `ch03-mention-wire.jsonl`. Their spend is each session's `/cost`. `ch03-inspector-templates` and
  `ch03-inspector-missing` are the Inspector's command-line interface with `scripts/shot.sh`; `ch03-rpc-wire.jsonl` is
  `scripts/rpc-stdio.ts` sending `runs/steps/ch03-wire.json` through `scripts/tap-stdio.ts`.
- `ch04-ask` is the host of chapter 4 (`npm run -s host`) in a checkout of tag ch04 after `npm run seed`, with
  `scripts/shot.sh` in a real 80-column Terminal window, on the author's API key (its cost is in
  `author-ledger.json`). The window's first command, `nvm use 22 >/dev/null; clear; printf '\e[3J'`, chose the
  Node.js version and cleared the window before the host ran, so neither the text nor the picture shows the command;
  the picture's top 36 pixel rows, the rest of the title bar, were cut.
- Chapter 5's screens were taken after `npm run seed`, with the server
  (`src/http.ts`) running with its wire log on (`WIRE_LOG`): `ch05-http` is `npm run -s http` in a real 80-column
  Terminal window, the first two rows; `ch05-claude-mcp` is `claude mcp add --transport http` and `claude mcp list`
  with `scripts/shot.sh` and a clean configuration directory (`CLAUDE_CONFIG_DIR`); `ch05-cc-ask` is an interactive
  Claude Code 2.1.332 session in a real 80x34 Terminal window driven through a pseudo-terminal, with that
  configuration directory (the server registered by URL) and the author's API key, whose wire log is
  `ch05-cc-ask-wire.jsonl` and whose spend is the session's `/cost`; `ch05-curl-discover`, `ch05-curl-mismatch` and
  `ch05-curl-get` are raw requests with `scripts/curl-mcp.sh` and `curl`, with `scripts/shot.sh`; `ch05-host` is the
  host (`npm run -s host -- --url`) after a fresh seed, with `scripts/shot.sh`, its first command
  (`nvm use 22 >/dev/null; clear; printf '\e[3J'`) cleared from the window as for `ch04-ask`, and its wire log
  `ch05-host-wire.jsonl`. `ch05-ask` and `ch05-curl` are the earlier headless runs of the same steps. `ch05-http` and
  `ch05-claude-mcp` were taken at tag ch05; every other chapter 5 run, with `ch05-curl-origin` (a request with a
  foreign `Origin`, then one from a page on localhost) and `ch05-curl-legacy` (a 2025-11-25 `initialize`), was
  taken again at tag ch05.1, which adds the `Origin` check and `legacy: 'reject'`; tag ch05 is kept as it was pushed.
- Chapter 6's runs were taken at tag ch06.1 (tag ch06 with the fix of ch05.1: the `Origin` check, `legacy: 'reject'`
  and `resources/list` cached one hour; tag ch06 is kept as it was pushed), in a checkout of that tag after
  `npm run seed`. `ch06-progress-wire` and `ch06-pages-wire` are `scripts/rpc-stdio.ts` sending
  `runs/steps/ch06-progress.json` and `runs/steps/ch06-pages.json` (each `.txt` is what the script printed; each
  `.jsonl` is the same steps sent through `scripts/tap-stdio.ts`). `ch06-cc-progress`, `ch06-cc-cancel` and
  `ch06-cc-report` are interactive Claude Code 2.1.332 sessions in a real 80x34 Terminal window driven through a
  pseudo-terminal, started with `runs/configs/http.mcp.json`, no built-in tools (`--tools ''`), a clean configuration
  directory whose settings allowed `availability_report`, and the author's API key, with the server (`src/http.ts`)
  running with its wire log on: `ch06-cc-progress` during the call, after which the person pressed Esc
  (`ch06-cc-progress-wire.jsonl`, `ch06-cc-progress-server.txt`); `ch06-cc-cancel` 4 seconds after Esc in a second
  session, and `ch06-cc-report` that session's next question, which ran to the end (`ch06-cc-cancel-wire.jsonl`,
  `ch06-cc-cancel-server.txt`). Each `.txt` names the rows its picture shows; their spend is each session's `/cost`.
  `ch06-http-cancel` is `scripts/curl-mcp.sh` with `curl --max-time 2.5`, which closes the response stream, with
  `scripts/shot.sh`, its wire log `ch06-http-cancel-wire.jsonl` and the server's stderr
  `ch06-http-cancel-server.txt`. `ch06-test` is `npm test` at tag ch06.1.
- Chapter 7's runs were taken at tag ch07.1 (tag ch07 with the fix of ch06.1: the `Origin` check, `legacy: 'reject'`
  and `resources/list` cached one hour; the form's height field says centimeters; tag ch07 is kept as it was
  pushed), in a checkout of that tag after `npm run seed`. `ch07-cc-form`, `ch07-cc-filled`, `ch07-cc-booked`,
  `ch07-cc-declined` and `ch07-cc-declined-detail` are one interactive Claude Code 2.1.332 session in a real 80x40
  Terminal window driven through a pseudo-terminal, started with `runs/configs/http.mcp.json`, no built-in tools
  (`--tools ''`), a clean configuration directory whose settings allowed the three tools, and the author's API key,
  with the server (`src/http.ts`) running with its wire log on (`ch07-cc-form-wire.jsonl`,
  `ch07-cc-form-server.txt`): the book's question, its form filled in and accepted, then a second booking whose form
  the person declined, and the detailed transcript (ctrl+o). Each `.txt` names the rows its picture shows; their spend
  is the session's `/cost`. `ch07-host` is the host (`npm run -s host`) in a real 80-column Terminal window, the
  answers typed at its questions. `ch07-mrtr-wire` is `runs/steps/ch07-mrtr.sh` against `npm run http` with its wire
  log `ch07-mrtr-wire.jsonl`. `ch07-no-elicitation-wire` is `scripts/rpc-stdio.ts` sending
  `runs/steps/ch07-no-elicitation.json`, a call from a client that declared no capabilities; `ch07-no-check-wire` is
  the same call to `runs/variants/ch07-book-stdio.ts`, whose `book_bike` sends the form without checking the
  capability (each `.jsonl` through `scripts/tap-stdio.ts`). `ch07-ask-again` is `claude -p`, which cancels every
  form, against that variant, which asks again on every retry (`runs/configs/ask-again-tap.mcp.json`), with its wire
  log `ch07-ask-again-wire.jsonl`. `ch07-test` is `npm test` at tag ch07.1.
- Chapter 11's runs were taken at tag ch11, with Keycloak, the deposits service (`npm run deposits`) and the server
  (`AUTH=1 npm run http`) running, in a headless terminal: xterm.js in headless Chromium on a real pseudo-terminal, 80
  columns, its screen saved as the picture. Every character came from the program. `ch11-cc-ask` and
  `ch11-cc-detail` are one interactive Claude Code 2.1.332 session with a clean configuration directory whose settings
  allowed `my_deposits`, no built-in tools and the author's API key; `/mcp` signed in through Keycloak's real pages in
  headless Chromium driven by Playwright as the test user (`ch11-cc-browser.txt`); the server's wire log is
  `ch11-cc-wire.jsonl` and the deposits service's log `ch11-deposits-server.jsonl`. `ch11-exchange` is `node
  scripts/keycloak.ts exchange`; `ch11-answer` is `runs/steps/ch11-answer.ts`, which sends the server's own exchange
  request and prints Keycloak's answer with the token removed; `ch11-user-token` sends the user's token straight to
  the deposits service; `ch11-two-users` calls `my_deposits` with two users' tokens; `ch11-refused` is the same call
  to a server started with a wrong `SHOP_CLIENT_SECRET`. `ch11-test` is `npm test` at tag ch11. `ch11-clean-clone` is
  a new clone of tag ch11 from GitHub into an empty folder, every command of the README in order, as its first line
  describes.
- `ch08-import`, `ch08-invalid-scope` and `ch08-kcadm` were taken on 2026-12-30 at tag ch08.2, in the same headless
  terminal: Keycloak's log at the first start, after `docker restart` and after `keycloak:down` and `keycloak:up`; the
  authorization request for a scope the realm does not have; and `kcadm.sh` creating the scope, which Keycloak refuses until
  the scope is on the client's list.
- `ch12-test` is `npm test` at tag ch12; nothing in it reaches AWS. `ch12-clean-clone` is a new clone of tag ch12 from
  GitHub into an empty folder, every command of the README in order, as its first line describes, with no variable of
  `aws/shop.env.example` set. Nothing of chapter 12 was run on AWS.
