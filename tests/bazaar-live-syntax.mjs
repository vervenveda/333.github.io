import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const file = "app/Bazaar_Art_Live_index.html";
const html = fs.readFileSync(new URL("../" + file, import.meta.url), "utf8");

let checked = 0;
let applicationFound = false;
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
  const [, attributes, source] = match;
  if (/(?:^|\s)src\s*=/i.test(attributes)) continue;
  const type = attributes.match(/(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const scriptType = (type?.[1] ?? type?.[2] ?? type?.[3] ?? "").trim().toLowerCase();
  if (scriptType && !["module", "text/javascript", "application/javascript"].includes(scriptType)) continue;
  const line = html.slice(0, match.index).split("\n").length;
  const filename = file + ":inline-script@" + line;
  if (scriptType === "module") {
    execFileSync(process.execPath, ["--input-type=module", "--check"], { input: source, stdio: ["pipe", "pipe", "pipe"] });
  } else {
    new vm.Script(source, { filename });
  }
  checked++;
  if (source.includes("function publishPost(kind)")) {
    applicationFound = true;
    assert.match(source, /\basync\s+function\s+publishPost\s*\(kind\)/, "The post publisher must remain asynchronous.");
  }
}
assert.ok(applicationFound, "The Bazaar application script was not found.");
assert.ok(checked > 0, "No executable inline scripts were checked.");
console.log("BAZAAR_LIVE_INLINE_SYNTAX=PASS scripts=" + checked);
