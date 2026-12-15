#!/bin/bash
# Chapter 7's wire run: book_bike's form and its requestState, by hand over HTTP (npm run http first).
set -euo pipefail
C=scripts/curl-mcp.sh
ARGS='{"bike_id":"M-3","day":"2027-03-06","name":"Sam"}'
ANSWERS='{"booking":{"action":"accept","content":{"height_cm":172,"accept_deposit":true}}}'
META='"_meta":{"io.modelcontextprotocol/clientCapabilities":{"elicitation":{"form":{}}}}'
body() { tail -1; }

echo "### 1. tools/call book_bike: the server needs the person"
R1="$($C tools/call "{\"name\":\"book_bike\",\"arguments\":$ARGS,$META}" | body)"
echo "$R1"
STATE="$(node -e 'console.log(JSON.parse(process.argv[1]).result.requestState)' "$R1")"
echo
echo "### the requestState's payload, readable by anyone (signed, not encrypted)"
node -e 'console.log(Buffer.from(process.argv[1].split(".")[1], "base64url").toString())' "$STATE"
FORGED="$(node -e '
  const [v, b, m] = process.argv[1].split(".")
  const p = JSON.parse(Buffer.from(b, "base64url").toString()); p.p.args = "x"
  console.log([v, Buffer.from(JSON.stringify(p)).toString("base64url"), m].join("."))' "$STATE")"
retry() { $C tools/call "{\"name\":\"book_bike\",\"arguments\":$1,\"inputResponses\":$ANSWERS,\"requestState\":\"$2\",$META}" | body; }
echo
echo "### 2. retry with the payload changed"; retry "$ARGS" "$FORGED"
echo
echo "### 3. retry with the state, for another rider"; retry '{"bike_id":"M-3","day":"2027-03-06","name":"Mallory"}' "$STATE"
echo
echo "### 4. the state sent with another method (resources/read)"
$C resources/read "{\"uri\":\"handbook://refunds\",\"inputResponses\":$ANSWERS,\"requestState\":\"$STATE\"}" | body
echo
echo "### 5. retry as the server asked"; retry "$ARGS" "$STATE"
echo
echo "### 6. the same retry again"; retry "$ARGS" "$STATE"
