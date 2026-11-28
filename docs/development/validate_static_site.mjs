import fs from "node:fs";
import path from "node:path";

const project = process.argv[2];
if (!project) throw new Error("Project path is required");
const manifestPath = path.join(project, ".openai", "hosting.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
if (!manifest.project_id) throw new Error("Missing project_id");
if (manifest.static?.directory !== "dist") throw new Error("static.directory must be dist");

const indexPath = path.join(project, "dist", "index.html");
const html = fs.readFileSync(indexPath, "utf8");
if (!/<html\b[^>]*lang="zh-CN"/.test(html)) throw new Error("Missing Chinese language metadata");
if (!html.includes("GTO 四人德州扑克")) throw new Error("Missing page title");
if (!html.includes("reset_poker_table")) throw new Error("Missing WebMCP reset tool");
if (!html.includes("settleProfits")) throw new Error("Missing cumulative profit tracking");
if (!html.includes("bestHands") || !html.includes("highlightKeys")) throw new Error("Missing best-five highlighting");
if (!html.includes("g4-leaderboard") || !html.includes("localStorage")) throw new Error("Missing persistent history leaderboard");
if (!html.includes("madeCardKeys") || !html.includes("updatePlayerMadeHand")) throw new Error("Missing street-by-street made-hand highlighting");

const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
for (const [index, match] of scripts.entries()) {
  try { new Function(match[1]); }
  catch (error) { throw new Error(`Inline script ${index + 1} is invalid: ${error.message}`); }
}

const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/gi)].map(match => match[1]);
for (const ref of refs) {
  if (/^(?:https?:|data:|blob:|mailto:|tel:)/i.test(ref)) continue;
  const local = path.resolve(path.dirname(indexPath), ref.split(/[?#]/)[0]);
  if (!fs.existsSync(local)) throw new Error(`Missing local asset: ${ref}`);
}

console.log(`Validated index.html, ${scripts.length} inline scripts, and ${refs.length} asset references.`);
