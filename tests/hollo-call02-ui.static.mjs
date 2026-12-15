import assert from "node:assert/strict";
import fs from "node:fs";

const html=fs.readFileSync("app/HOLLO_333_direct_connect_index.html","utf8");

assert.match(html,/window\.addEventListener\('hollo:network-event',handleNetworkCallEvent\)/);
assert.match(html,/type==='incoming-call'/);
assert.match(html,/networkCallId/);
assert.match(html,/HOLLOConnection\.answer\(invite\.networkCallId\)/);
assert.match(html,/HOLLOConnection\.decline\(inv\.networkCallId\)/);
assert.match(html,/HOLLOConnection\.hangup\(networkCallId\)/);
assert.match(html,/callerNumber/);
assert.match(html,/callerName/);
assert.match(html,/call-answered/);
assert.match(html,/call-declined/);
assert.match(html,/call-ended/);
assert.ok(!html.includes('</script>\\n<script src="./hollo-network-adapter.js'));

console.log("HOLLO_CALL02_UI_STATIC=PASS");
