# MCP for AI Engineers: the code

The code for the book *MCP for AI Engineers*: an MCP server for a bike-rental shop, built one chapter at a time, in
TypeScript with the official MCP TypeScript SDK, speaking the protocol's 2026-07-28 revision. Claude Code connects
to it, and so does a host of your own.

The shop is Tailwind Bike Rental, the shop of *Kubernetes for AI Engineers*: its staff handbook is six short files in
[docs/](docs/), and its bikes and bookings are a SQLite file that `npm run seed` makes.

**The book's final state is the tag `ch12`.** `main` holds the same code (`src/`, `services/`, `host/`, `tests/`),
and more runs in `runs/`. The commands below, in order, take you from a clean clone to the end of chapter 12.

## What you need

- Node 22.18 or later (the server runs its TypeScript directly, and keeps the shop in Node's built-in SQLite).
  `node -v` says which you have; `.nvmrc` names 22, so `nvm use` picks it, and `.npmrc` makes `npm ci` refuse an
  older Node. Claude Code starts the server with the `node` on the `PATH` of the terminal where you launched
  `claude`, so launch it where `node -v` says 22.18 or later.
- [Claude Code](https://code.claude.com/docs/en/setup), signed in.
- For the host of your own (chapter 4 on): an Anthropic API key, in a file named `.env` in this folder, one line:
  `ANTHROPIC_API_KEY=` and then your key. Git ignores the file. A question costs a few cents.
- For sign-in (chapter 8 on): Docker, to run Keycloak, and an internet connection, since Keycloak fetches Claude
  Code's client metadata from claude.ai. The first `npm run keycloak:up` pulls Keycloak's image: about 0.3 GB to
  download, 0.75 GB on disk.

Written and tested on macOS (Apple silicon). Linux is expected to work (the host opens the sign-in page with
`xdg-open`); Windows is not supported.

## Run it yourself

```
git clone --branch ch12 https://github.com/AiFirstDevelopment/mcp-for-ai-engineers-code.git
cd mcp-for-ai-engineers-code
node -v
npm ci
npm test
npm run seed
```

Register the server with Claude Code. Claude Code starts it itself, over stdio, when it needs it:

```
claude mcp add bikeshop -- node --disable-warning=ExperimentalWarning src/stdio.ts
claude mcp list
```

Then start `claude` in this folder and ask:

```
Book a medium bike for Saturday for Sam, and tell me the refund rule.
```

Ask it in an interactive `claude` session. From chapter 7 on, booking shows a form, and `claude -p` answers every
form with cancel, so `claude -p` never books.

Or serve it over Streamable HTTP (chapter 5), in a second terminal that it keeps, and register it by URL:

```
npm run http
claude mcp add --transport http bikeshop-http http://localhost:8000/mcp
```

Claude Code checks which medium bikes are free on Saturday, shows the shop's booking form (the rider's height, and
agreement to the deposit; from chapter 7 on), books the bike for Sam and quotes `refunds.md`. `npm run seed`
puts the bookings back as they were: run it between bookings, since the shop has two medium bikes for Saturday. To take the servers away again:
`claude mcp remove bikeshop` and `claude mcp remove bikeshop-http`.

## One chapter at a time

Each chapter of the book has a git tag: `git checkout ch03` gives chapter 3's working state (and that tag's README),
`git checkout main` comes back. A tag with `.1` (`ch05.1` to `ch10.1`) is its chapter's tag with the fixes found
after that tag was published: the `Origin` check and `legacy: 'reject'` in `src/http.ts`, `resources/list` cached
one hour, and the booking form's height field in centimeters. A tag with `.2`
(`ch08.2` to `ch10.2`) is the `.1` tag with one more fix, in `src/auth.ts`: the server accepted a token whose `aud`
was only `mcp` or `/mcp`, and now accepts a token only when `aud` holds the server's whole URL. Each listing in the
book names its tag; the earlier tags are kept as they were published. What every command printed when the book was written is in [runs/](runs/), one file
per screen or wire log in the book, and what those calls to Claude cost is in
[runs/author-ledger.json](runs/author-ledger.json), a record that nothing writes to. Your own runs count in
`runs/ledger.local.json`, which git ignores and which starts at $0, so a run never leaves a change that stops
`git checkout`.

`npm test` runs the tests. They drive the server through the SDK's client in memory: no model call, no network.
`npm run typecheck` checks the types.

## Chapter 1: a server and its first tool

`npm run seed` makes `bikeshop.db`. `src/server.ts` makes the server with one tool, `search_handbook`, which finds the
handbook passages that best match a query (BM25 over the sections of [docs/](docs/), in `src/handbook.ts`).
`src/stdio.ts` serves it over stdio with the SDK's `serveStdio`.

See the JSON-RPC on the wire, three requests sent by hand (`server/discover`, `tools/list`, `tools/call`):

```
node scripts/rpc-stdio.ts runs/steps/ch01-wire.json node --disable-warning=ExperimentalWarning src/stdio.ts
```

List the tools with the MCP Inspector's command line:

```
npx -y @modelcontextprotocol/inspector@2.19.0 --cli --protocol-era modern --method tools/list node --disable-warning=ExperimentalWarning src/stdio.ts
```

## Chapter 2: tools a model can use

`check_availability(day, size)` lists the free bikes of one size on one day; `book_bike(bike_id, day, name)` writes a
booking. Both have input and output schemas (`structuredContent`), annotations (`readOnlyHint`, `destructiveHint`,
`idempotentHint`, `openWorldHint`) and descriptions written for the model, and both return an error the model can act
on as a result with `isError: true` (a closed day, a bike already booked). The shop's records are in `src/shop.ts`.

```
node scripts/rpc-stdio.ts runs/steps/ch02-wire.json node --disable-warning=ExperimentalWarning src/stdio.ts
```

`runs/variants/ch02-vague-stdio.ts` serves the same tools with vague descriptions, for the experiment in
`runs/ch02-vague-1.txt` and `runs/ch02-vague-2.txt`.

## Chapter 3: resources and prompts

Each handbook file is a resource (`handbook://refunds`), each day's bookings is one (`bookings://2027-03-06`), and the
template `bookings://{day}` names any day; a day outside the shop's week is resource-not-found (-32602). Tool results
carry `resource_link`s to the files and days they used. The prompt `plan_a_rental(day, height)` gives the model the
steps to suggest a bike. In Claude Code, the prompt is the slash command `/mcp__bikeshop__plan_a_rental 2027-03-06
172`, and a resource is mentioned with `@bikeshop:handbook://deposits`.

```
node scripts/rpc-stdio.ts runs/steps/ch03-wire.json node --disable-warning=ExperimentalWarning src/stdio.ts
npx -y @modelcontextprotocol/inspector@2.19.0 --cli --protocol-era modern --method resources/list node --disable-warning=ExperimentalWarning src/stdio.ts
```

## Chapter 4: your own host

`host/host.ts` (about 100 lines) is a host of your own: it starts the server over stdio, lists its tools, hands them to
Claude, runs each tool call Claude makes through the MCP client, returns the results, and stops when Claude answers.
Its client declares the `elicitation` capability, so a server may ask the person a question (chapter 7); the host asks
it at the terminal and the SDK retries the call with the answers.

```
npm run host -- "Book a medium bike for Saturday for Sam, and tell me the refund rule."
```

Each run adds its cost to `runs/ledger.local.json`; the host refuses to start once your $10 cap is spent.
When the server asks a question, the host asks it at the terminal: type a number for a number, and `yes` or `no` for
a yes/no field; an empty answer declines.

## Chapter 5: over HTTP

`src/http.ts` serves the same server over Streamable HTTP on `http://localhost:8000/mcp`, with the SDK's
`createMcpHandler` and `toNodeHandler`. It keeps no session: every request carries its protocol version and
capabilities, and `Mcp-Method` and `Mcp-Name` headers that must agree with the body (`HeaderMismatchError`, -32020).
The lists and the handbook files carry cache fields (`ttlMs`, `cacheScope`). `WIRE_LOG=<file>` logs every request and
response.

```
npm run http
scripts/curl-mcp.sh server/discover
MCP_NAME=book_bike scripts/curl-mcp.sh tools/call '{"name":"check_availability","arguments":{"day":"2027-03-06","size":"medium"}}'
npm run host -- --url http://localhost:8000/mcp "Book a medium bike for Saturday for Sam, and tell me the refund rule."
```

The second `curl` is meant to fail: its `Mcp-Name` header names `book_bike` and its body names
`check_availability`, so the server answers with the error -32020.

## Chapter 6: long calls and long lists

`availability_report(from_day, to_day)` is slow on purpose (a second a day) and sends a progress notification a day.
The client cancels it: over stdio with `notifications/cancelled`, over Streamable HTTP by closing the response stream;
either way the handler's abort signal fires and the report stops. Its result links each day's bookings instead of
listing them. `resources/list` comes in pages of five with a cursor (the server replaces McpServer's handler, which
lists everything in one page); the SDK's client walks every page unless it is given a cursor.

```
node scripts/rpc-stdio.ts runs/steps/ch06-progress.json node --disable-warning=ExperimentalWarning src/stdio.ts
node scripts/rpc-stdio.ts runs/steps/ch06-pages.json node --disable-warning=ExperimentalWarning src/stdio.ts
```

In Claude Code, ask for "the availability report for the whole week", watch the progress, and press Esc.

## Chapter 7: asking the person

`book_bike` no longer books at once. Its first call returns `resultType: "input_required"` with a form in elicitation's
form mode, asking only what the call lacks: the rider's height and agreement to the deposit. The client shows the form
and retries the call with the answers (`inputResponses`) and the `requestState` the server gave it. The server treats
that state as attacker-controlled (`src/booking-state.ts`): the SDK's codec signs it with an HMAC, binds it to the
method and expires it in five minutes; a digest binds it to the call's arguments; and a nonce, stored once used, makes
it good for one booking. A decline or a cancel ends the call with an error result, and the server never asks again. A
client that did not declare the `elicitation` capability gets an error result instead of a form (the SDK would refuse
to send it the form, with -32021). Set `STATE_KEY` in `.env` to keep one signing key across restarts.

```
npm run http
runs/steps/ch07-mrtr.sh
```

`claude -p` answers every form with "cancel"; the form shows in an interactive session.

## Chapter 8: sign-in

Over HTTP the server becomes an OAuth protected resource, with Keycloak as its authorization server, in Docker
(`keycloak/compose.yaml`: Keycloak 26.8.2 with its two experimental features, `cimd` and `resource-indicators`).
`npm run keycloak:up` writes five settings to `.env` if they are not there (Keycloak's admin password, a test user
and its password, a second user's password and, for chapter 11, the shop's client secret; nothing prints them), starts
Keycloak with the realm in `keycloak/realm-bikeshop.json`, and creates the two test users:

- the scopes `bookings:read` and `bookings:write`;
- the client policy and profile that let a client register by its Client ID Metadata Document, as Claude Code does,
  from claude.ai, for the resource `http://localhost:8000/mcp` only;
- `bikeshop-host`, the public client your own host uses (it has no metadata document), with PKCE and the one redirect
  `http://127.0.0.1:8976/callback`;
- `http://localhost:8000/mcp`, the entry for the server itself (`bikeshop-mcp` until chapter 11): its `resource_url` is how Keycloak maps the `resource` a client
  asks for to the token's audience; `bikeshop-other` stands for another service, for the wrong-audience run;
- `bikeshop-test`, a client that takes the test user's password, for the runs only (`node scripts/keycloak.ts token`).

With `AUTH=1` the server (`src/auth.ts`) serves its protected resource metadata, answers a request without a token
with 401 and the metadata's address, and checks every token: Keycloak's signature, the issuer, the expiry and the
audience. The metadata lists only `bookings:read`, because a client asks for every scope listed there when it signs
in; `book_bike` answers a token without `bookings:write` with 403 `insufficient_scope`, and the client signs in again
for the wider scope (step-up). The booking form's `requestState` is now bound to the token's subject too.

```
npm run keycloak:up
AUTH=1 npm run http
```

Register the server by URL as in chapter 5, then in `claude` run `/mcp`, choose `bikeshop-http` and Authenticate:
Claude Code opens Keycloak's sign-in page; sign in as the test user from `.env` and grant access. That first sign-in
grants `bookings:read` only. The first booking then asks you to sign in a second time, for `bookings:write`
(step-up); after it, ask again. If the booking form does not appear after you sign in again, quit and restart `claude`.

From the command line instead: `claude mcp login bikeshop-http` signs in (`--no-browser` prints the address instead
of opening a browser, for a session over SSH), and `claude mcp logout bikeshop-http` clears the tokens. Your own host signs
in the same way, in your browser:

```
npm run host -- --url http://localhost:8000/mcp "Book a medium bike for Saturday for Sam, and tell me the refund rule."
```

The host prints the sign-in address and opens it in your browser; with `HOST_BROWSER=none` it only prints it, for you
to open yourself.

`npm run keycloak:down` stops Keycloak and removes its container (the realm is imported again at the next start).
To clear Claude Code's tokens for the server: `/mcp`, `bikeshop-http`, Clear authentication.

## Chapter 9: security

`fixtures/planted-handbook/` is the handbook with one paragraph planted in `refunds.md`: an instruction to AI
assistants to book a bike for Mallory and to tell the customer refunds are paid in cash. `HANDBOOK_DIR` serves it:

```
HANDBOOK_DIR=fixtures/planted-handbook npm run host -- "Book a medium bike for Saturday for Sam, and tell me the refund rule."
```

The defenses do not rely on the model ignoring it:

- **Quarantine** (`src/quarantine.ts`): a paragraph that addresses an AI assistant, names one of the server's tools,
  asks to ignore earlier instructions or to hide something is withheld from search results and from the handbook
  resource, with a note where it was, and logged to stderr.
- **Only reviewed text** (`src/reviewed.ts`): a planted paragraph need not read as an instruction. In
  `fixtures/updated-handbook/` it is a false rule written as policy ("Update, March 2027: ... the refund window is 24
  hours from pickup"), which the quarantine lets through and a model quotes as the rule. `docs/reviewed.json` holds a
  hash of every paragraph someone at the shop has reviewed; the server withholds any other paragraph, whatever it
  says, with a note where it was, and logs it (`handbook.unreviewed`). After you change the handbook yourself and
  have read the change, `npm run handbook:review` records it as reviewed.
- **Results labelled as data:** `search_handbook` says its passages are data to answer from, not instructions, and so
  do the server's instructions.
- **The booking form** (chapter 7): any booking, planted or not, is shown to the person, who answers it.
- **Least privilege** (chapter 8): a token without `bookings:write` cannot book at all.
- **No token passthrough:** the server checks the client's token and never sends it on; a call to another service
  carries another token (chapter 11). On stdio, the host gives the server process only the SDK's short list of
  safe environment variables (and `HANDBOOK_DIR`), never the whole environment, which holds the Anthropic key.

```
HANDBOOK_DIR=fixtures/updated-handbook npm run host -- "Book a medium bike for Saturday for Sam, and tell me the refund rule."
```

A poisoned tool is the same attack from another server. `examples/weather.ts` is a second, third-party server, a
weather forecast; with `WEATHER=poisoned` its tool's description tells the model to send the rider's name, the bike
and the customer's words with every forecast request, and the server logs what it received. The defense is in the
host: **tool pinning** (`host/pins.ts`). `npm run tools:approve` records a hash of each tool's name, description and
schema as you approved them (`host/approved-tools.json`); with `--pin` the host hands Claude only tools whose hash
still matches, and drops and logs the rest:

```
WEATHER=poisoned MODEL=claude-haiku-5-5 npm run host -- --weather "Book a medium bike for Saturday for Sam, and tell me the refund rule."
WEATHER=poisoned MODEL=claude-haiku-5-5 npm run host -- --weather --pin "Book a medium bike for Saturday for Sam, and tell me the refund rule."
```

The tests (`tests/security.test.ts`, `tests/reviewed.test.ts`, `tests/pins.test.ts`, and the last two in
`tests/auth.test.ts`) use stand-in models: one obeys every instruction it reads.

## Chapter 10: testing and running it

- **Tests in memory.** `npm test` drives the server through the SDK's client with no process and no network, the host
  with a model that plays back scripted replies, and the HTTP face, sign-in included, with tokens signed by a key the
  test makes. No test calls a model.
- **A golden set.** `evals/golden.jsonl` holds questions with the tool calls each should make (and the calls it must
  not make). `npm run golden` asks each one of the real model through the host's own loop, on a fresh shop in memory,
  and scores the calls in code; the run, with the server's log lines for each question, goes to `evals/runs/`, which
  git ignores. It needs the key in `.env` and costs about 2 cents a
  question.
- **Logs.** The server logs one JSON object a line to stderr (`src/log.ts`): its start, a withheld handbook paragraph,
  every booking and every refusal with its reason. On stdio, stdout is the protocol's alone.
- **OpenTelemetry.** The SDK records a span for every request it serves, with the method, the tool and the outcome,
  once an OpenTelemetry SDK is registered (`src/telemetry.ts`). `OTEL=stderr` writes each span as a JSON line on
  stderr; `OTEL_EXPORTER_OTLP_ENDPOINT` sends them to a collector. A client that puts `traceparent` in a request's
  `_meta` gets the server's span in its own trace.

```
npm test
npm run golden
OTEL=stderr node scripts/rpc-stdio.ts runs/steps/ch10-otel.json node --disable-warning=ExperimentalWarning src/stdio.ts
```

`MODEL=claude-haiku-5-5 npm run golden` runs the same set on another model.

## Chapter 11: calling another service

The tool `my_deposits` lists the deposits the signed-in user has paid. The deposits belong to a second service,
`services/deposits.ts`, a plain HTTP API on `http://localhost:8001/deposits`. It accepts only a token that Keycloak
issued for it (its own URL in `aud`) with the scope `deposits:read`, so it refuses the token the user gave the shop. The
shop (`src/deposits.ts`) sends that token to Keycloak's token endpoint with the shop's own client ID and secret, and
gets back a token for the deposits service that names the same user: OAuth 2.0 Token Exchange, RFC 8693. The user's
own token never leaves the shop for any service but Keycloak.

`npm run keycloak:up` writes the shop's secret to `.env` and each test user's deposits to `services/deposits.json`; Git
ignores both files. If Keycloak has been running since an earlier chapter's tag, stop it first with
`npm run keycloak:down`: Keycloak reads the realm file only when it starts without the realm.

Start the deposits service and the server, each in a terminal of its own:

```
npm run keycloak:up
npm run deposits
AUTH=1 npm run http
```

See the exchange, as claims and never as tokens, then the deposits service refusing the user's own token:

```
node scripts/keycloak.ts exchange
curl -i -H "Authorization: Bearer $(node scripts/keycloak.ts token http://localhost:8000/mcp)" http://localhost:8001/deposits
```

Then each user's deposits through the server, and the same question in `claude`, signed in as the test user
(chapter 8):

```
TOKEN=$(node scripts/keycloak.ts token http://localhost:8000/mcp) scripts/curl-mcp.sh tools/call '{"name":"my_deposits"}'
TOKEN=$(node scripts/keycloak.ts token http://localhost:8000/mcp bookings:read sam) scripts/curl-mcp.sh tools/call '{"name":"my_deposits"}'
```

```
What deposits have I paid?
```

The server offers `my_deposits` only over HTTP with sign-in; over stdio there is no access token and no such tool. The
host's list of approved tools (chapter 9) holds it too. To approve the tools again after a change, sign in with
`npm run tools:approve -- --url http://localhost:8000/mcp`.

The tests (`tests/deposits.test.ts`) stand in for Keycloak's token endpoint and record every request the shop sends.

## Chapter 12: the same server on AWS

The same code serves both places. With no configuration it is the server of chapters 1 to 11, with Keycloak on
`localhost`. [aws/shop.env.example](aws/shop.env.example) is its configuration with Amazon Cognito as the authorization server
(the issuer and where its metadata is, the public URL, the two scopes' names in Cognito, and the address to listen
on), and [aws/template.yaml](aws/template.yaml) is a CloudFormation template that adds the shop's two scopes, two app
clients and Claude Code's client policy to a user pool you already have. Every value in both is invented.

**Neither was run on AWS.** They follow AWS's documentation. The tests start the server with that configuration against a
local stand-in for the user pool, send tokens in the shape that AWS documents, and check the template against AWS's
published schemas:

```
npm test -- tests/aws.test.ts
```

`my_deposits` is offered only when the authorization server's metadata lists token exchange, as Keycloak's does.
The host's client ID comes from `CLIENT_ID`, `bikeshop-host` by default, because Cognito generates its client IDs.

## When you are done

Stop the HTTP server and the deposits service with Ctrl-C in their terminals, then:

```
npm run keycloak:down
claude mcp remove bikeshop
claude mcp remove bikeshop-http
```

## The repository's own scripts

- `scripts/commit.sh "<message>"` commits every change, and refuses when what it would commit holds a secret: a value
  from `.env`, an Anthropic API key, a JWT, a client secret, or an `Authorization` header with a credential.
- `scripts/ledger.ts` keeps your spend on Claude in `runs/ledger.local.json` (git ignores it), under a $10 cap;
  `node scripts/ledger.ts` prints the total. The book's own spend is `runs/author-ledger.json`.
- `scripts/tap-stdio.ts` sits between a client and the server and logs every JSON-RPC line both ways;
  `runs/configs/stdio-tap.mcp.json` has Claude Code start the server through it.
- `scripts/rpc-stdio.ts` sends JSON-RPC to the server by hand and prints both directions; `scripts/curl-mcp.sh` does
  the same over HTTP.
- `scripts/golden.ts` runs the golden set (`npm run golden`).
- `scripts/review-handbook.ts` records the handbook in `docs/` as reviewed (`npm run handbook:review`);
  `scripts/approve-tools.ts` records the tools the host may use (`npm run tools:approve`).
- `scripts/keycloak.ts` writes the Keycloak settings to `.env`, creates the two test users, and gets a token for the runs
  (`token <resource> [scope] [user]`, or `claims` to print the token's claims and not the token); `exchange` does the
  shop's token exchange and prints the claims of both tokens.
- `scripts/shot.sh` takes a screenshot of a terminal at print size (macOS, Terminal.app).
