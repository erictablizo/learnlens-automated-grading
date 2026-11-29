#!/usr/bin/env node
/**
 * frontend/tsxsyntax.js                                          2026-11-24
 * ==========================================================================
 * Syntax-only check of .tsx / .ts files. Parses each one and reports parse
 * diagnostics; it does NOT resolve imports or check types.
 *
 *     node tsxsyntax.js src/app/\(dashboard\)/admin/page.tsx
 *     node tsxsyntax.js $(git diff --name-only HEAD~1 -- 'src/**')
 *
 * WHY SYNTAX ONLY. A full `tsc --noEmit` needs every import to resolve, so
 * it cannot be pointed at two or three changed files in isolation - and
 * `npm run build` is a five-minute image rebuild that fails on the first
 * one of these. This parses in well under a second and catches the whole
 * class of error that has actually bitten this project:
 *
 *   * {/ * comment * /} between JSX ATTRIBUTES - valid only in children
 *     position, TS1005. Shipped in admin/page.tsx on 2026-11-24 and would
 *     have failed the frontend build.
 *   * a JSX comment opened and never closed (LoginForm, last week)
 *   * an unbalanced brace in a wrapper
 *
 * It will NOT catch a wrong prop name, a bad type or a missing import -
 * `npm run build` is still the authority. This is the cheap gate in front
 * of it, not a replacement.
 */
const path = require("path");
const fs   = require("fs");

let ts;
try {
  ts = require(path.join(__dirname, "node_modules", "typescript"));
} catch {
  try { ts = require("typescript"); }
  catch {
    console.error("  Cannot find typescript. Run this from the frontend/ folder.");
    process.exit(2);
  }
}

const files = process.argv.slice(2).filter(f => /\.(tsx?|jsx?)$/.test(f));
if (!files.length) {
  console.error("  usage: node tsxsyntax.js <file.tsx> [more...]");
  process.exit(2);
}

let bad = 0, checked = 0;
for (const f of files) {
  if (!fs.existsSync(f)) { console.log(`  NO FILE   ${f}`); bad++; continue; }
  const src  = fs.readFileSync(f, "utf8");
  const kind = f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf   = ts.createSourceFile(f, src, ts.ScriptTarget.ES2020, true, kind);
  const diags = sf.parseDiagnostics || [];
  checked++;
  if (!diags.length) {
    console.log(`  ok        ${f}`);
  } else {
    bad++;
    console.log(`  SYNTAX    ${f}`);
    for (const d of diags.slice(0, 8)) {
      const { line, character } = sf.getLineAndCharacterOfPosition(d.start);
      const text = ts.flattenDiagnosticMessageText(d.messageText, " ");
      console.log(`            line ${line + 1}:${character + 1}  TS${d.code}: ${text}`);
      const srcLine = src.split("\n")[line];
      if (srcLine !== undefined) console.log(`              | ${srcLine.trim().slice(0, 100)}`);
    }
  }
}
console.log(`\n  ${checked - bad}/${checked} parsed cleanly`);
process.exit(bad ? 1 : 0);
