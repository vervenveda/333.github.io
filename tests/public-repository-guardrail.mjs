import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(process.cwd());

const blockedPathPatterns = [
  /^sovereign-terminal(?:\/|$)/i,
  /^private(?:\/|$)/i,
  /^secrets?(?:\/|$)/i,
  /Private_Development_Documentation/i,
  /MAC_TERMINAL_COMMISSIONING/i,
  /FORENSIC_AUDIT_AND_ARCHITECTURE/i,
  /bootstrap-keychain/i,
  /approved-clients\.json$/i,
  /333-sovereign-terminal-preflight/i
];

const blockedContentPatterns = [
  {label:"333 terminal loopback port", re:/\b127\.0\.0\.1:18733\b/},
  {label:"333 terminal master-key service identifier", re:/khaemenes-333-network-master-key/},
  {label:"333 terminal account identifier", re:/333-network-terminal/},
  {label:"333 terminal local data path", re:/Library[\\/]Application Support[\\/]Khaemenes[\\/]333-Network/},
  {label:"333 terminal pairing API", re:/\/pair\b/},
  {label:"333 terminal snapshot API", re:/\/api\/[a-z0-9-]+\/snapshot/},
  {label:"333 terminal session header", re:/x-333-session/i},
  {label:"private development repository", re:/Private_Development_Documentation/},
  {label:"private architecture filename", re:/FORENSIC_AUDIT_AND_ARCHITECTURE/},
  {label:"private commissioning filename", re:/MAC_TERMINAL_COMMISSIONING/},
  {label:"PEM private key", re:/-----BEGIN (?:RSA |EC |OPENSSH |)?PRIVATE KEY-----/},
  {label:"cloud/provider credential assignment", re:/\b(?:api[_-]?key|client[_-]?secret|access[_-]?token|private[_-]?key|password)\s*[:=]\s*["'][^"'\n]{8,}["']/i}
];

const textExtensions = new Set([
  ".html",".htm",".js",".mjs",".cjs",".json",".md",".txt",".yml",".yaml",
  ".css",".svg",".xml",".toml",".ini",".conf",".sh",".command",".env",".example"
]);

const policyFiles = new Set([
  ".gitignore",
  "SECURITY.md",
  "tests/public-repository-guardrail.mjs",
  ".github/workflows/public-repository-guardrail.yml"
]);

function trackedFiles(){
  const out = execFileSync("git",["ls-files","-z"],{cwd:ROOT,encoding:"utf8"});
  return out.split("\0").filter(Boolean);
}

function isTextCandidate(file){
  const base=path.basename(file);
  if(base===".gitignore" || base===".env.example" || base==="BACKBONE_ENV.example") return true;
  return textExtensions.has(path.extname(file).toLowerCase());
}

const failures=[];
const files=trackedFiles();

for(const file of files){
  for(const re of blockedPathPatterns){
    if(re.test(file)){
      failures.push({file,reason:"blocked public path"});
      break;
    }
  }
  if(!isTextCandidate(file) || policyFiles.has(file)) continue;

  const abs=path.join(ROOT,file);
  let content;
  try{ content=fs.readFileSync(abs,"utf8"); }
  catch{ continue; }

  for(const rule of blockedContentPatterns){
    if(rule.re.test(content)){
      // SECURITY.md may name prohibited concepts generically, but should never
      // contain exact private implementation fingerprints. All rules above are
      // intentionally exact enough to remain fail-closed without blocking
      // ordinary public security guidance.
      failures.push({file,reason:rule.label});
    }
  }
}

if(failures.length){
  console.error("PUBLIC_REPOSITORY_GUARDRAIL=FAIL");
  for(const item of failures) console.error(`- ${item.file}: ${item.reason}`);
  console.error("Move private architecture or operational material to the restricted development repository before merging.");
  process.exit(1);
}

console.log(`PUBLIC_REPOSITORY_GUARDRAIL=PASS tracked_files=${files.length}`);
