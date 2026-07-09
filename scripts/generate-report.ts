#!/usr/bin/env node
/**
 * scripts/generate-report.ts
 *
 * Merges qa-artifacts/playwright-results.json (Playwright's JSON reporter
 * output) with qa-artifacts/test-cases.json (Stage 1 output) into a single
 * severity-triaged HTML report at qa-artifacts/report.html.
 *
 * Matching strategy: each generated Playwright test title is expected to
 * contain the test-case id, e.g. "TC-004: shows inline error for empty
 * shipping address". We extract the leading TC-xxx token to join the two
 * files. If that id exists under more than one storyId, we disambiguate
 * using the case's specFile against the Playwright-reported file path.
 * Tests without a recognizable id are still reported, under "Unmatched
 * tests".
 *
 * Usage:
 *   npx tsx scripts/generate-report.ts            # writes qa-artifacts/report.html
 *   npx tsx scripts/generate-report.ts --open      # also tries to open it
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import type { TestCase } from './types';
import { validateTestCases } from './validate-test-cases';

const ROOT = path.resolve(__dirname, '..');
const RESULTS_PATH = path.join(ROOT, 'qa-artifacts', 'playwright-results.json');
const CASES_PATH = path.join(ROOT, 'qa-artifacts', 'test-cases.json');
const OUT_PATH = path.join(ROOT, 'qa-artifacts', 'report.html');

const TC_ID_RE = /\b(TC-\d{3,})\b/;

interface FlatTest {
  title: string;
  file: string;
  status: string;
  retries: number;
  durationMs: number;
  error: string | null;
  attachments: { name: string; path: string }[];
}

interface ReportRow extends TestCase {
  testTitle: string | null;
  playwright: FlatTest | null;
}

function loadJson<T>(p: string, fallback: T): T {
  if (!fs.existsSync(p)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    console.error(`Failed to parse ${p}: ${(e as Error).message}`);
    return fallback;
  }
}

function flattenPlaywrightResults(results: any): FlatTest[] {
  const flat: FlatTest[] = [];
  function walkSuite(suite: any, filePath: string) {
    const file = suite.file || filePath;
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        const lastResult = (test.results || [])[test.results.length - 1] || {};
        flat.push({
          title: spec.title,
          file,
          status: lastResult.status || 'unknown',
          retries: (test.results || []).length - 1,
          durationMs: lastResult.duration || 0,
          error: lastResult.error ? lastResult.error.message : null,
          attachments: (lastResult.attachments || []).map((a: any) => ({ name: a.name, path: a.path })),
        });
      }
    }
    for (const child of suite.suites || []) {
      walkSuite(child, file);
    }
  }
  for (const suite of results.suites || []) {
    walkSuite(suite, suite.file);
  }
  return flat;
}

function main() {
  const results = loadJson<any>(RESULTS_PATH, null);
  const rawCases = loadJson<unknown[]>(CASES_PATH, []);

  let cases: TestCase[];
  try {
    cases = validateTestCases(rawCases);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }

  if (!results) {
    console.error(`No results found at ${RESULTS_PATH}. Run "npx playwright test" first.`);
    process.exit(1);
  }

  const flatTests = flattenPlaywrightResults(results);

  const casesById = new Map<string, TestCase[]>();
  for (const tc of cases) {
    const arr = casesById.get(tc.id) || [];
    arr.push(tc);
    casesById.set(tc.id, arr);
  }

  function resolveCase(matchedId: string, testFile: string): TestCase | undefined {
    const candidates = casesById.get(matchedId) || [];
    if (candidates.length <= 1) return candidates[0];
    const bySpec = candidates.find((c) => c.specFile && testFile.endsWith(c.specFile));
    if (bySpec) return bySpec;
    console.warn(
      `WARNING: ambiguous id "${matchedId}" across stories [${candidates.map((c) => c.storyId).join(', ')}] and no specFile matched file "${testFile}" -- defaulting to first match.`
    );
    return candidates[0];
  }

  const rows: ReportRow[] = [];
  const unmatched: FlatTest[] = [];

  for (const t of flatTests) {
    const match = t.title.match(TC_ID_RE);
    const tc = match ? resolveCase(match[1], t.file) : undefined;
    if (tc) {
      rows.push({ ...tc, testTitle: t.title, playwright: t });
    } else {
      unmatched.push(t);
    }
  }

  const executedKeys = new Set(rows.map((r) => `${r.storyId}::${r.id}`));
  for (const tc of cases) {
    if (!executedKeys.has(`${tc.storyId}::${tc.id}`)) {
      rows.push({ ...tc, testTitle: null, playwright: null });
    }
  }

  const priorityOrder: Record<string, number> = { P0: 0, P1: 1, P2: 2 };
  rows.sort((a, b) => (priorityOrder[a.priority] ?? 9) - (priorityOrder[b.priority] ?? 9));

  const unreviewed = rows.filter((r) => !r.reviewStatus || r.reviewStatus === 'pending_review');

  const summary: Record<string, { pass: number; fail: number; other: number }> = {
    P0: { pass: 0, fail: 0, other: 0 },
    P1: { pass: 0, fail: 0, other: 0 },
    P2: { pass: 0, fail: 0, other: 0 },
  };
  for (const r of rows) {
    const bucket = summary[r.priority] || (summary[r.priority] = { pass: 0, fail: 0, other: 0 });
    const status = r.playwright ? r.playwright.status : 'not_run';
    if (status === 'passed') bucket.pass += 1;
    else if (status === 'failed' || status === 'timedOut') bucket.fail += 1;
    else bucket.other += 1;
  }

  const p0Failing = rows.filter(
    (r) => r.priority === 'P0' && r.playwright && (r.playwright.status === 'failed' || r.playwright.status === 'timedOut')
  );
  const p1Failing = rows.filter(
    (r) => r.priority === 'P1' && r.playwright && (r.playwright.status === 'failed' || r.playwright.status === 'timedOut')
  );
  const unreviewedGating = unreviewed.filter((r) => r.priority === 'P0' || r.priority === 'P1');
  const readyForQa = p0Failing.length === 0 && p1Failing.length === 0 && unreviewedGating.length === 0;

  const rowsByStory = new Map<string, ReportRow[]>();
  for (const r of rows) {
    const arr = rowsByStory.get(r.storyId) || [];
    arr.push(r);
    rowsByStory.set(r.storyId, arr);
  }

  const html = renderHtml({ rowsByStory, unmatched, summary, readyForQa, p0Failing, p1Failing, unreviewedGating });
  fs.writeFileSync(OUT_PATH, html, 'utf8');
  console.log(`Report written to ${path.relative(ROOT, OUT_PATH)}`);
  if (unreviewedGating.length > 0) {
    console.log(
      `WARNING: ${unreviewedGating.length} P0/P1 case(s) have not been reviewed yet (run "npm run review"): ${unreviewedGating.map((r) => r.id).join(', ')}`
    );
  }
  console.log(readyForQa ? 'VERDICT: READY FOR QA' : 'VERDICT: NOT READY FOR QA');

  if (process.argv.includes('--open')) {
    try {
      const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
      execSync(`${opener} "${OUT_PATH}"`);
    } catch {
      // best-effort; not fatal
    }
  }

  process.exit(readyForQa ? 0 : 1);
}

function statusBadge(status: string): string {
  const map: Record<string, [string, string]> = {
    passed: ['PASS', '#1a7f37'],
    failed: ['FAIL', '#cf222e'],
    timedOut: ['TIMEOUT', '#cf222e'],
    skipped: ['SKIPPED', '#9a6700'],
    not_run: ['NOT RUN', '#57606a'],
    unknown: ['UNKNOWN', '#57606a'],
  };
  const [label, color] = map[status] || map.unknown;
  return `<span style="background:${color};color:#fff;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:600;">${label}</span>`;
}

function priorityBadge(priority: string): string {
  const map: Record<string, string> = { P0: '#cf222e', P1: '#bf8700', P2: '#57606a' };
  const color = map[priority] || '#57606a';
  return `<span style="background:${color};color:#fff;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:700;">${priority}</span>`;
}

function reviewBadge(reviewStatus?: string): string {
  const status = reviewStatus || 'pending_review';
  const map: Record<string, [string, string]> = {
    approved: ['approved', '#1a7f37'],
    pending_review: ['pending review', '#9a6700'],
    needs_changes: ['needs changes', '#bf3989'],
    rejected: ['rejected', '#57606a'],
  };
  const [label, color] = map[status] || map.pending_review;
  return `<span style="color:${color};font-size:12px;font-weight:600;">${label}</span>`;
}

function esc(s: unknown): string {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function renderCaseRows(rows: ReportRow[]): string {
  return rows
    .map((r) => {
      const status = r.playwright ? r.playwright.status : 'not_run';
      const errorBlock = r.playwright && r.playwright.error
        ? `<pre style="white-space:pre-wrap;background:#f6f8fa;padding:8px;border-radius:6px;font-size:12px;">${esc(r.playwright.error)}</pre>`
        : '';
      const attachments = r.playwright && r.playwright.attachments && r.playwright.attachments.length
        ? `<div style="font-size:12px;color:#57606a;">Artifacts: ${r.playwright.attachments.map((a) => esc(a.name)).join(', ')} (see playwright-report/ for trace/screenshots)</div>`
        : '';
      const reviewNote = r.reviewNotes
        ? `<div style="font-size:12px;color:#57606a;">review note: ${esc(r.reviewNotes)}</div>`
        : '';
      return `
      <tr>
        <td>${esc(r.id)}</td>
        <td>${priorityBadge(r.priority)}</td>
        <td>
          <div style="font-weight:600;">${esc(r.title)}</div>
          <div style="font-size:12px;color:#57606a;">source: ${esc(r.source)}</div>
        </td>
        <td>${reviewBadge(r.reviewStatus)}${reviewNote}</td>
        <td>${statusBadge(status)}</td>
        <td>${errorBlock}${attachments}</td>
      </tr>`;
    })
    .join('\n');
}

function renderHtml({
  rowsByStory,
  unmatched,
  summary,
  readyForQa,
  p0Failing,
  p1Failing,
  unreviewedGating,
}: {
  rowsByStory: Map<string, ReportRow[]>;
  unmatched: FlatTest[];
  summary: Record<string, { pass: number; fail: number; other: number }>;
  readyForQa: boolean;
  p0Failing: ReportRow[];
  p1Failing: ReportRow[];
  unreviewedGating: ReportRow[];
}): string {
  const generatedAt = new Date().toISOString();

  const summaryTable = ['P0', 'P1', 'P2']
    .map((p) => {
      const s = summary[p] || { pass: 0, fail: 0, other: 0 };
      return `<tr><td>${priorityBadge(p)}</td><td>${s.pass}</td><td>${s.fail}</td><td>${s.other}</td></tr>`;
    })
    .join('\n');

  const storySections = [...rowsByStory.entries()]
    .map(
      ([storyId, rows]) => `
  <h3>${esc(storyId)}</h3>
  <table>
    <thead><tr><th>ID</th><th>Priority</th><th>Description</th><th>Review</th><th>Status</th><th>Details</th></tr></thead>
    <tbody>${renderCaseRows(rows) || '<tr><td colspan="6">No test cases found.</td></tr>'}</tbody>
  </table>`
    )
    .join('\n');

  const unmatchedRows = unmatched
    .map((t) => `<tr><td>${esc(t.title)}</td><td>${statusBadge(t.status)}</td><td>${esc(t.file)}</td></tr>`)
    .join('\n');

  const verdictBanner = readyForQa
    ? `<div style="background:#dafbe1;border:1px solid #1a7f37;color:#1a7f37;padding:16px;border-radius:8px;font-weight:700;font-size:16px;">✅ READY FOR QA — all P0/P1 test cases are reviewed and passing.</div>`
    : `<div style="background:#ffebe9;border:1px solid #cf222e;color:#cf222e;padding:16px;border-radius:8px;font-weight:700;font-size:16px;">
        ❌ NOT READY FOR QA
        ${p0Failing.length ? `<div style="margin-top:8px;font-weight:400;">P0 failing: ${p0Failing.map((r) => esc(r.id)).join(', ')}</div>` : ''}
        ${p1Failing.length ? `<div style="margin-top:4px;font-weight:400;">P1 failing: ${p1Failing.map((r) => esc(r.id)).join(', ')}</div>` : ''}
        ${unreviewedGating.length ? `<div style="margin-top:4px;font-weight:400;">P0/P1 not yet reviewed (run "npm run review"): ${unreviewedGating.map((r) => esc(r.id)).join(', ')}</div>` : ''}
      </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>QA Loop Report</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; max-width: 960px; margin: 40px auto; padding: 0 16px; color: #1f2328; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #d0d7de; vertical-align: top; }
  th { background: #f6f8fa; font-size: 13px; text-transform: uppercase; letter-spacing: 0.03em; color: #57606a; }
  h1 { font-size: 22px; }
  h2 { font-size: 16px; margin-top: 32px; border-bottom: 1px solid #d0d7de; padding-bottom: 6px; }
  h3 { font-size: 14px; margin-top: 24px; color: #57606a; }
  .meta { color: #57606a; font-size: 13px; margin-bottom: 24px; }
</style>
</head>
<body>
  <h1>QA Loop Report</h1>
  <div class="meta">Generated ${esc(generatedAt)}</div>

  ${verdictBanner}

  <h2>Summary by priority</h2>
  <table>
    <thead><tr><th>Priority</th><th>Pass</th><th>Fail</th><th>Other</th></tr></thead>
    <tbody>${summaryTable}</tbody>
  </table>

  <h2>Test cases by story</h2>
  ${storySections}

  ${unmatched.length ? `
  <h2>Unmatched Playwright tests (no TC-xxx id found in title)</h2>
  <table>
    <thead><tr><th>Title</th><th>Status</th><th>File</th></tr></thead>
    <tbody>${unmatchedRows}</tbody>
  </table>` : ''}

  <p class="meta">Full traces, screenshots, and videos for failed tests are in <code>playwright-report/</code> (run <code>npx playwright show-report</code>).</p>
</body>
</html>`;
}

main();
