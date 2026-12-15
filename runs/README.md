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
- Chapter 8's sign-ins went through Keycloak's real pages, driven by Playwright (headless Chromium) with the
  generated test user from `.env`. Claude Code's call to open the browser was caught by a stand-in `open` command,
  which recorded the address; the address is also on the screen. Each `-browser.txt` file is what that driver saw
  (the page titles, the consent page's text, and the redirect, with its code removed). For the `iss` runs the driver
  rewrote the `iss` in Keycloak's redirect before the client saw it.
