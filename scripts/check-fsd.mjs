#!/usr/bin/env node
/** Check actual TypeScript import syntax against the project's FSD boundaries. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(project, 'web', 'src');
const args = process.argv.slice(2);
const reportIndex = args.indexOf('--report');
const reportPath = reportIndex >= 0 ? args[reportIndex + 1] : undefined;
if (reportIndex >= 0 && !reportPath) {
  console.error('Usage: node scripts/check-fsd.mjs [--report path/to/report.json]');
  process.exit(2);
}

let ts;
try {
  ts = createRequire(path.join(project, 'web', 'package.json'))('typescript');
} catch {
  console.error('TypeScript is unavailable. Run npm ci in web/ first.');
  process.exit(2);
}

const layers = ['app', 'pages', 'widgets', 'features', 'entities', 'shared'];
const slicedLayers = new Set(['pages', 'widgets', 'features', 'entities']);
const issues = [];
let importCount = 0;
let sliceCount = 0;

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return walk(absolute);
    return /\.(?:[cm]?[jt]sx?)$/.test(entry.name) ? [absolute] : [];
  });
}

function isTest(file) {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file) || /[/\\](?:__tests__|__mocks__)[/\\]/.test(file);
}

function placement(absolute) {
  const relative = path.relative(src, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  const parts = relative.split(path.sep);
  const rank = layers.indexOf(parts[0]);
  if (rank < 0) return null; // main.tsx is an application entry point.
  return { layer: parts[0], rank, slice: slicedLayers.has(parts[0]) ? parts[1] : null, parts };
}

function resolveImport(from, specifier) {
  let base;
  if (specifier.startsWith('@/')) base = path.join(src, specifier.slice(2));
  else if (specifier.startsWith('.')) base = path.resolve(path.dirname(from), specifier);
  else return null; // External package.
  base = base.split('?')[0];
  const candidates = [base, ...['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.css', '.json'].map((ext) => base + ext)];
  candidates.push(...['index.ts', 'index.tsx', 'index.js', 'index.jsx'].map((name) => path.join(base, name)));
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? base;
}

function addIssue(file, ast, node, message) {
  const { line } = ast.getLineAndCharacterOfPosition(node.getStart(ast));
  issues.push({ file: path.relative(project, file).split(path.sep).join('/'), line: line + 1, message });
}

function checkImport(file, ast, node, specifier) {
  const targetFile = resolveImport(file, specifier);
  if (!targetFile) return;
  importCount += 1;
  const from = placement(file);
  const to = placement(targetFile);
  if (!fs.existsSync(targetFile)) {
    addIssue(file, ast, node, `Unresolved internal import: ${specifier}`);
    return;
  }
  if (!from || !to) return;
  if (to.rank < from.rank) {
    addIssue(file, ast, node, `Upward dependency ${from.layer} -> ${to.layer}: ${specifier}`);
    return;
  }
  if (from.layer === to.layer && slicedLayers.has(from.layer) && from.slice !== to.slice) {
    addIssue(file, ast, node, `Cross-slice dependency in ${from.layer}: ${from.slice} -> ${to.slice}`);
    return;
  }
  const sameSlice = from.layer === to.layer && from.slice === to.slice;
  if (slicedLayers.has(to.layer) && !sameSlice) {
    const sliceRoot = path.join(src, to.layer, to.slice);
    const targetWithinSlice = path.relative(sliceRoot, targetFile).split(path.sep).join('/');
    if (!/^index\.[jt]sx?$/.test(targetWithinSlice)) {
      addIssue(file, ast, node, `Import the public API @/${to.layer}/${to.slice}, not ${specifier}`);
    }
  }
}

const files = walk(src).filter((file) => !isTest(file));
if (files.length === 0) issues.push({ file: 'web/src', line: 0, message: 'No frontend source files found' });

for (const file of files) {
  const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      checkImport(file, ast, node, node.moduleSpecifier.text);
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0])) {
      checkImport(file, ast, node, node.arguments[0].text);
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) {
      checkImport(file, ast, node, node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
}

for (const layer of slicedLayers) {
  const directory = path.join(src, layer);
  if (!fs.existsSync(directory)) continue;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
    sliceCount += 1;
    const hasIndex = ['index.ts', 'index.tsx', 'index.js', 'index.jsx'].some((name) => fs.existsSync(path.join(directory, entry.name, name)));
    if (!hasIndex) issues.push({ file: `web/src/${layer}/${entry.name}`, line: 0, message: 'Slice has no public index.ts API' });
  }
}

const report = { suite: 'fsd-import-boundaries', sourceFiles: files.length, internalImports: importCount, slices: sliceCount, passed: issues.length === 0, issues };
if (reportPath) {
  fs.mkdirSync(path.dirname(path.resolve(reportPath)), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
}
if (issues.length) {
  for (const issue of issues) console.error(`${issue.file}:${issue.line}: ${issue.message}`);
  console.error(`FSD check failed: ${issues.length} issue(s).`);
  process.exitCode = 1;
} else {
  console.log(`FSD check passed: ${files.length} source files, ${importCount} internal imports, ${sliceCount} slices.`);
}
