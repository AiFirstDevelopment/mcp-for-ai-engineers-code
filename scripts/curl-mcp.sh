#!/bin/bash
#
# Send one JSON-RPC request to the HTTP server with curl and print the whole response.
#
#   scripts/curl-mcp.sh <method> [params-json] [extra curl args...]
#
# It sends the 2026-07-28 headers (MCP-Protocol-Version, Mcp-Method, and Mcp-Name for the
# methods that name something) and the _meta envelope. MCP_METHOD and MCP_NAME override the
# headers, VERSION the protocol version, URL the address (http://localhost:8000/mcp), and TOKEN,
# when set, is sent as the bearer token (chapter 8).
set -euo pipefail
METHOD="$1"; PARAMS="${2:-}"; [ -n "$PARAMS" ] || PARAMS="{}"; shift; [ $# -gt 0 ] && shift
VERSION="${VERSION:-2026-07-28}"
BODY="$(node -e '
  const [method, params, version] = process.argv.slice(1)
  const p = JSON.parse(params)
  p._meta = { "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientInfo": { name: "curl", version: "1.0.0" }, "io.modelcontextprotocol/clientCapabilities": {}, ...p._meta }
  console.log(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: p }))
' "$METHOD" "$PARAMS" "$VERSION")"
NAME="${MCP_NAME-$(node -e 'const p = JSON.parse(process.argv[1]); console.log(p.name ?? p.uri ?? "")' "$PARAMS")}"
HEADERS=(-H "Content-Type: application/json" -H "Accept: application/json, text/event-stream"
  -H "MCP-Protocol-Version: $VERSION" -H "Mcp-Method: ${MCP_METHOD:-$METHOD}")
[ -n "$NAME" ] && HEADERS+=(-H "Mcp-Name: $NAME")
[ -n "${TOKEN:-}" ] && HEADERS+=(-H "Authorization: Bearer $TOKEN")
curl -s -i "${HEADERS[@]}" "$@" --data "$BODY" "${URL:-http://localhost:8000/mcp}"
echo
