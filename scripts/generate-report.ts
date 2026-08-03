#!/usr/bin/env node
/**
 * scripts/generate-report.ts
 *
 * Merges one story's qa-artifacts/<storyId>/playwright-results.json
 * (Playwright's own JSON reporter output -- verbose, ANSI-coded, deeply
 * nested, meant for tooling rather than a person) with that same story's
 * qa-artifacts/<storyId>/test-plan.json (Stage 1 output) and produces two
 * human-facing artifacts beside them:
 *
 *   - qa-artifacts/<storyId>/summary.json -- a flat, clean summary (one small
 *     object per test case: id, title, priority, review status, result,
 *     duration, and -- only on failure -- a short ANSI-free error plus
 *     screenshot/trace paths). This is the file to read or to feed to another
 *     tool; nobody should need to read playwright-results.json directly.
 *   - qa-artifacts/<storyId>/report.html -- the same data as a browsable page
 *     with a READY FOR QA / NOT READY verdict banner.
 *
 * Everything is scoped to ONE story. Previously this merged every story's
 * plan against one shared results file, so a run for story B reported story
 * A's cases too (as "not_run", dragging the verdict down) -- the report now
 * only ever describes the story it was asked about.
 *
 * Matching strategy: each generated Playwright test title is expected to
 * contain the test-case id, e.g. "TC-004: shows inline error for empty
 * shipping address". We extract the leading TC-xxx token to join the two
 * files. Ids only need to be unique within a story, and we only ever load one
 * story here, so no cross-story disambiguation is needed. Tests without a
 * recognizable id are still reported, under "Unmatched tests".
 *
 * Usage:
 *   npm run report:generate -- --story CAR-17312
 *   npm run report:generate -- --story CAR-17312 --open   # also opens report.html
 *   npm run report:generate -- --all                      # every story, one report each
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import type { TestCase } from './types';
import { loadTestPlan } from './test-plan-store';
import {
  ROOT,
  discoverStoryIds,
  ensureDir,
  artifactsDir,
  knownStoriesHint,
  playwrightResultsPath,
  relHtmlReportDir,
  reportPath,
  resolveStoryId,
  summaryPath,
  testPlanPath,
} from './story-paths';

const TC_ID_RE = /\b(TC-\d{3,})\b/;

// Playwright's JSON reporter embeds ANSI color codes (\x1b[2m etc.) in every
// error message, meant for a terminal -- stripped here so both summary.json
// and the HTML report's error text are plain, readable strings.
function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, '');
}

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
        const attemptCount = (test.results || []).length;
        const lastResult = (test.results || [])[attemptCount - 1] || {};
        // A test with zero attempts never got to run at all (e.g. the suite
        // was interrupted before reaching it) -- report it the same as
        // "skipped" rather than a confusing "unknown" status with -1 retries.
        flat.push({
          title: spec.title,
          file,
          status: attemptCount === 0 ? 'skipped' : lastResult.status || 'unknown',
          retries: Math.max(attemptCount - 1, 0),
          durationMs: lastResult.duration || 0,
          error: lastResult.error ? stripAnsi(lastResult.error.message).trim() : null,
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

/**
 * Build summary.json + report.html for ONE story, from that story's own
 * test-plan.json and playwright-results.json. Returns the verdict so a
 * multi-story (--all) run can exit non-zero if any story isn't ready.
 */
function reportStory(storyId: string, open: boolean): boolean {
  const resultsPath = playwrightResultsPath(storyId);
  const results = loadJson<any>(resultsPath, null);

  // loadTestPlan already schema-validates on read; since only one story is
  // loaded here, a second pass over the same array can't catch anything new.
  let cases: TestCase[] = [];
  try {
    cases = loadTestPlan(storyId);
  } catch (e) {
    console.error(`${storyId}: ${(e as Error).message}`);
    process.exit(1);
  }

  if (cases.length === 0) {
    console.error(
      `No test cases found for story "${storyId}" (expected ${path.relative(ROOT, testPlanPath(storyId))}). ` +
      `Run Stage 1 (Test Planner) for it first.`
    );
    process.exit(1);
  }

  if (!results) {
    console.error(
      `No results found at ${path.relative(ROOT, resultsPath)}. ` +
      `Run "npm test -- --story ${storyId}" first.`
    );
    process.exit(1);
  }

  const flatTests = flattenPlaywrightResults(results);

  // Only one story is loaded, and ids are unique within a story, so a plain
  // id -> case map is enough -- no cross-story specFile disambiguation.
  const casesById = new Map<string, TestCase>();
  for (const tc of cases) {
    casesById.set(tc.id, tc);
  }

  function resolveCase(matchedId: string): TestCase | undefined {
    return casesById.get(matchedId);
  }

  const rows: ReportRow[] = [];
  const unmatched: FlatTest[] = [];

  for (const t of flatTests) {
    const match = t.title.match(TC_ID_RE);
    const tc = match ? resolveCase(match[1]) : undefined;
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
  // Same pass/fail/other split, grouped by testType instead of priority --
  // makes it obvious at a glance whether a whole coverage dimension (e.g. no
  // accessibility case ran at all) was skipped for this story, not just
  // whether P0/P1 passed.
  const summaryByTestType: Record<string, { pass: number; fail: number; other: number }> = {};
  for (const r of rows) {
    const bucket = summary[r.priority] || (summary[r.priority] = { pass: 0, fail: 0, other: 0 });
    const status = r.playwright ? r.playwright.status : 'not_run';
    const isPass = status === 'passed';
    const isFail = status === 'failed' || status === 'timedOut';
    if (isPass) bucket.pass += 1;
    else if (isFail) bucket.fail += 1;
    else bucket.other += 1;

    const ttKey = r.testType || 'positive';
    const ttBucket = summaryByTestType[ttKey] || (summaryByTestType[ttKey] = { pass: 0, fail: 0, other: 0 });
    if (isPass) ttBucket.pass += 1;
    else if (isFail) ttBucket.fail += 1;
    else ttBucket.other += 1;
  }

  const p0Failing = rows.filter(
    (r) => r.priority === 'P0' && r.playwright && (r.playwright.status === 'failed' || r.playwright.status === 'timedOut')
  );
  const p1Failing = rows.filter(
    (r) => r.priority === 'P1' && r.playwright && (r.playwright.status === 'failed' || r.playwright.status === 'timedOut')
  );
  const unreviewedGating = unreviewed.filter((r) => r.priority === 'P0' || r.priority === 'P1');

  // A P0/P1 case that didn't actually PASS can't clear the gate, whether it
  // failed, was skipped, or never ran at all. Checking only for `failed`
  // would call a suite that never executed "READY FOR QA" -- a `--list` run,
  // an interrupted suite, or a spec that was never generated all leave cases
  // in a non-failed, non-passed state, which is exactly the false confidence
  // this report exists to prevent. Rejected cases are deliberately excluded:
  // the engineer decided they shouldn't be tested at all.
  const notPassing = rows.filter(
    (r) =>
      (r.priority === 'P0' || r.priority === 'P1') &&
      r.reviewStatus !== 'rejected' &&
      (!r.playwright || r.playwright.status !== 'passed')
  );

  // The gating cases that aren't already surfaced as outright failures --
  // computed once and reused by the console output, summary.json and the HTML
  // banner, so the three can't drift.
  const neverPassed = notPassing.filter((r) => !r.playwright || r.playwright.status !== 'failed');

  const readyForQa = notPassing.length === 0 && unreviewedGating.length === 0;

  const rowsByStory = new Map<string, ReportRow[]>();
  for (const r of rows) {
    const arr = rowsByStory.get(r.storyId) || [];
    arr.push(r);
    rowsByStory.set(r.storyId, arr);
  }

  const outSummary = summaryPath(storyId);
  const outReport = reportPath(storyId);
  ensureDir(artifactsDir(storyId));

  const summaryJson = buildSummary({
    storyId, rowsByStory, unmatched, summary, summaryByTestType, readyForQa, p0Failing, p1Failing, unreviewedGating, notPassing,
    ranForSeconds: typeof results.stats?.duration === 'number' ? Math.round(results.stats.duration / 100) / 10 : undefined,
  });
  fs.writeFileSync(outSummary, JSON.stringify(summaryJson, null, 2) + '\n', 'utf8');
  console.log(`Summary written to ${path.relative(ROOT, outSummary)}`);

  const html = renderHtml({ storyId, rowsByStory, unmatched, summary, summaryByTestType, readyForQa, p0Failing, p1Failing, unreviewedGating, neverPassed });
  fs.writeFileSync(outReport, html, 'utf8');
  console.log(`Report written to ${path.relative(ROOT, outReport)}`);

  // Called out separately because "not failing" reads as fine until you
  // notice nothing actually ran.
  if (neverPassed.length > 0) {
    console.log(
      `WARNING: ${neverPassed.length} P0/P1 case(s) never passed (not run or skipped): ` +
      neverPassed.map((r) => `${r.id} (${r.playwright?.status ?? 'not_run'})`).join(', ')
    );
  }
  if (unreviewedGating.length > 0) {
    console.log(
      `WARNING: ${unreviewedGating.length} P0/P1 case(s) have not been reviewed yet ` +
      `(run "npm run review -- --story ${storyId}"): ${unreviewedGating.map((r) => r.id).join(', ')}`
    );
  }
  console.log(`${storyId} VERDICT: ${readyForQa ? 'READY FOR QA' : 'NOT READY FOR QA'}`);

  if (open) {
    try {
      const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
      execSync(`${opener} "${outReport}"`);
    } catch {
      // best-effort; not fatal
    }
  }

  return readyForQa;
}

function main() {
  const argv = process.argv.slice(2);
  const open = argv.includes('--open');
  const all = argv.includes('--all');

  let storyIds: string[];
  if (all) {
    storyIds = discoverStoryIds();
    if (storyIds.length === 0) {
      console.error('No stories found under qa-artifacts/. Run Stage 1 (Test Planner) for at least one story first.');
      process.exit(1);
    }
  } else {
    const storyId = resolveStoryId(argv);
    if (!storyId) {
      console.error(
        '--story <storyId> is required (each story has its own folder now, so there is no shared report to build).\n' +
        `${knownStoriesHint()}\n` +
        'Or pass --all to build one report per story.'
      );
      return process.exit(1);
    }
    storyIds = [storyId];
  }

  // --open on an --all run would fling open N tabs; only honor it for a
  // single-story run.
  const allReady = storyIds
    .map((id) => reportStory(id, open && storyIds.length === 1))
    .every(Boolean);

  process.exit(allReady ? 0 : 1);
}

interface SummaryCase {
  id: string;
  title: string;
  priority: string;
  testType: string;
  reviewStatus: string;
  result: string;
  expected: string;
  durationSeconds?: number;
  retries?: number;
  error?: string;
  screenshot?: string;
  trace?: string;
}

// First non-empty line only -- Playwright error messages are often a full
// multi-line assertion diff; the first line ("expect(x).toBe(y)" /
// "Timeout waiting for...") is what tells a reader what broke at a glance.
// The full text is still kept in `error` for anyone who needs it.
function errorHeadline(error: string): string {
  return error.split('\n').map((l) => l.trim()).find((l) => l.length > 0) || error.trim();
}

function toSummaryCase(r: ReportRow): SummaryCase {
  const pw = r.playwright;
  const out: SummaryCase = {
    id: r.id,
    title: r.title,
    priority: r.priority,
    testType: r.testType || 'positive',
    reviewStatus: r.reviewStatus || 'pending_review',
    result: pw ? pw.status : 'not_run',
    expected: r.expected,
  };
  if (pw) {
    out.durationSeconds = Math.round(pw.durationMs / 100) / 10;
    if (pw.retries) out.retries = pw.retries;
    if (pw.error) out.error = pw.error;
    const screenshot = pw.attachments.find((a) => a.name === 'screenshot');
    const trace = pw.attachments.find((a) => a.name === 'trace');
    if (screenshot) out.screenshot = path.relative(ROOT, screenshot.path);
    if (trace) out.trace = path.relative(ROOT, trace.path);
  }
  return out;
}

// The clean, flat, human-readable counterpart to playwright-results.json --
// no nested suites, no ANSI codes, no per-retry duplication (just a final
// result + a retry count), no internal Playwright config/worker metadata.
function buildSummary({
  storyId,
  rowsByStory,
  unmatched,
  summary,
  summaryByTestType,
  readyForQa,
  p0Failing,
  p1Failing,
  unreviewedGating,
  notPassing,
  ranForSeconds,
}: {
  storyId: string;
  rowsByStory: Map<string, ReportRow[]>;
  unmatched: FlatTest[];
  summary: Record<string, { pass: number; fail: number; other: number }>;
  summaryByTestType: Record<string, { pass: number; fail: number; other: number }>;
  readyForQa: boolean;
  p0Failing: ReportRow[];
  p1Failing: ReportRow[];
  unreviewedGating: ReportRow[];
  notPassing: ReportRow[];
  ranForSeconds?: number;
}) {
  const stories: Record<string, SummaryCase[]> = {};
  let totalPass = 0, totalFail = 0, totalOther = 0;
  for (const [storyId, rows] of rowsByStory) {
    stories[storyId] = rows.map(toSummaryCase);
  }
  for (const bucket of Object.values(summary)) {
    totalPass += bucket.pass;
    totalFail += bucket.fail;
    totalOther += bucket.other;
  }
  const totalCases = totalPass + totalFail + totalOther;
  return {
    storyId,
    generatedAt: new Date().toISOString(),
    ranForSeconds,
    verdict: readyForQa ? 'READY FOR QA' : 'NOT READY FOR QA',
    // Total counts up front -- "1 passed / 14 failed / 1 skipped" at a glance,
    // instead of having to add up the per-priority table yourself.
    totals: { cases: totalCases, pass: totalPass, fail: totalFail, other: totalOther },
    summaryByPriority: summary,
    summaryByTestType,
    failingP0: p0Failing.map((r) => r.id),
    failingP1: p1Failing.map((r) => r.id),
    unreviewedP0P1: unreviewedGating.map((r) => r.id),
    // Every P0/P1 case not observed passing (failed, skipped, or never run) --
    // the full set gating the verdict, not just the outright failures.
    notPassingP0P1: notPassing.map((r) => ({ id: r.id, result: r.playwright?.status ?? 'not_run' })),
    stories,
    // Omitted entirely (not just an empty array) when there's nothing to
    // report -- an empty "unmatchedTests: []" key in every summary.json is
    // noise for the common case where every test title matched a TC-id.
    ...(unmatched.length ? { unmatchedTests: unmatched.map((t) => ({ title: t.title, status: t.status, file: t.file })) } : {}),
  };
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

const TEST_TYPE_LABELS: Record<string, string> = {
  positive: 'Positive',
  negative: 'Negative',
  'data-integrity': 'Data integrity',
  'api-contract': 'API contract',
  accessibility: 'Accessibility',
  regression: 'Regression',
};

function testTypeBadge(testType?: string): string {
  const key = testType || 'positive';
  const label = TEST_TYPE_LABELS[key] || key;
  return `<span style="border:1px solid #d0d7de;color:#57606a;padding:1px 7px;border-radius:10px;font-size:11px;font-weight:600;white-space:nowrap;">${esc(label)}</span>`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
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

// Compact by default (id, type, priority, title, status, duration, a
// one-line failure reason) with everything else -- steps, expected result,
// source citation, full error text, attachment links, review notes -- tucked
// behind a native <details> toggle. A passing suite should read as a short,
// scannable list; a failing one should let you drill into exactly the case
// you care about without every row's full traceback pushed in your face at
// once.
function renderCaseRows(rows: ReportRow[], storyId: string): string {
  return rows
    .map((r) => {
      const pw = r.playwright;
      const status = pw ? pw.status : 'not_run';
      const duration = pw && pw.durationMs ? formatDuration(pw.durationMs) : '—';
      const headline = pw && pw.error ? esc(errorHeadline(pw.error)) : '';

      const stepsList = r.steps && r.steps.length
        ? `<ol style="margin:4px 0 0 18px;padding:0;">${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`
        : '';
      const fullError = pw && pw.error
        ? `<div style="margin-top:8px;"><strong style="font-size:12px;">Error</strong><pre style="white-space:pre-wrap;background:#f6f8fa;padding:8px;border-radius:6px;font-size:12px;margin:4px 0 0;">${esc(pw.error)}</pre></div>`
        : '';
      const retriesNote = pw && pw.retries
        ? `<div style="font-size:12px;color:#57606a;margin-top:4px;">Retried ${pw.retries} time${pw.retries > 1 ? 's' : ''} before this result.</div>`
        : '';
      const attachmentLinks = pw && pw.attachments && pw.attachments.length
        ? `<div style="font-size:12px;margin-top:8px;">Artifacts: ${pw.attachments
            .map((a) => `<a href="${esc(path.relative(path.dirname(reportPath(storyId)), a.path))}" target="_blank">${esc(a.name)}</a>`)
            .join(', ')}</div>`
        : '';
      const reviewNote = r.reviewNotes
        ? `<div style="font-size:12px;color:#57606a;margin-top:8px;">Review note: ${esc(r.reviewNotes)}</div>`
        : '';

      const details = `
        <details>
          <summary style="cursor:pointer;font-size:12px;color:#0969da;">details</summary>
          <div style="margin-top:8px;font-size:13px;">
            <div><strong style="font-size:12px;">Expected</strong><div>${esc(r.expected)}</div></div>
            ${stepsList ? `<div style="margin-top:8px;"><strong style="font-size:12px;">Steps</strong>${stepsList}</div>` : ''}
            <div style="margin-top:8px;font-size:12px;color:#57606a;">Source: ${esc(r.source)}</div>
            ${reviewNote}
            ${fullError}
            ${retriesNote}
            ${attachmentLinks}
          </div>
        </details>`;

      return `
      <tr>
        <td>${esc(r.id)}</td>
        <td>${testTypeBadge(r.testType)}</td>
        <td>${priorityBadge(r.priority)}</td>
        <td>
          <div style="font-weight:600;">${esc(r.title)}</div>
          ${headline ? `<div style="font-size:12px;color:#cf222e;margin-top:2px;">${headline}</div>` : ''}
          ${details}
        </td>
        <td>${reviewBadge(r.reviewStatus)}</td>
        <td>${statusBadge(status)}</td>
        <td style="white-space:nowrap;color:#57606a;font-size:12px;">${duration}</td>
      </tr>`;
    })
    .join('\n');
}

function renderHtml({
  storyId,
  rowsByStory,
  unmatched,
  summary,
  summaryByTestType,
  readyForQa,
  p0Failing,
  p1Failing,
  unreviewedGating,
  neverPassed,
}: {
  storyId: string;
  rowsByStory: Map<string, ReportRow[]>;
  unmatched: FlatTest[];
  summary: Record<string, { pass: number; fail: number; other: number }>;
  summaryByTestType: Record<string, { pass: number; fail: number; other: number }>;
  readyForQa: boolean;
  p0Failing: ReportRow[];
  p1Failing: ReportRow[];
  unreviewedGating: ReportRow[];
  neverPassed: ReportRow[];
}): string {
  const generatedAt = new Date().toISOString();

  let totalPass = 0, totalFail = 0, totalOther = 0;
  for (const s of Object.values(summary)) { totalPass += s.pass; totalFail += s.fail; totalOther += s.other; }
  const totalCases = totalPass + totalFail + totalOther;
  const passPct = totalCases ? Math.round((totalPass / totalCases) * 100) : 0;

  // One-line "1 passed / 14 failed / 1 skipped" strip plus a proportional bar
  // -- the thing a reader wants in the first second, before any table.
  const overviewStrip = `
  <div style="display:flex;align-items:center;gap:16px;margin:12px 0 24px;">
    <div style="font-size:13px;color:#57606a;white-space:nowrap;">
      <strong style="color:#1a7f37;">${totalPass} passed</strong> ·
      <strong style="color:#cf222e;">${totalFail} failed</strong> ·
      <strong style="color:#9a6700;">${totalOther} other</strong>
      &nbsp;(${totalCases} total, ${passPct}% passing)
    </div>
    <div style="flex:1;height:8px;border-radius:4px;overflow:hidden;background:#eaeef2;display:flex;">
      ${totalPass ? `<div style="width:${(totalPass / totalCases) * 100}%;background:#1a7f37;"></div>` : ''}
      ${totalFail ? `<div style="width:${(totalFail / totalCases) * 100}%;background:#cf222e;"></div>` : ''}
      ${totalOther ? `<div style="width:${(totalOther / totalCases) * 100}%;background:#9a6700;"></div>` : ''}
    </div>
  </div>`;

  const summaryTable = ['P0', 'P1', 'P2']
    .map((p) => {
      const s = summary[p] || { pass: 0, fail: 0, other: 0 };
      return `<tr><td>${priorityBadge(p)}</td><td>${s.pass}</td><td>${s.fail}</td><td>${s.other}</td></tr>`;
    })
    .join('\n');

  // Only lists testTypes that actually appear for this story -- an empty
  // "0/0/0" row for a dimension nobody wrote a case for is noise, not signal.
  // A dimension worth flagging (e.g. "no accessibility case exists yet") is
  // better raised in prose in the final report than as a zeroed table row.
  const testTypeOrder = ['positive', 'negative', 'data-integrity', 'api-contract', 'accessibility', 'regression'];
  const testTypeTable = testTypeOrder
    .filter((tt) => summaryByTestType[tt])
    .map((tt) => {
      const s = summaryByTestType[tt];
      return `<tr><td>${testTypeBadge(tt)}</td><td>${s.pass}</td><td>${s.fail}</td><td>${s.other}</td></tr>`;
    })
    .join('\n');

  // rowsByStory only ever holds the one story this report is about, but it
  // stays a map so the grouped rendering below needs no special-casing.
  const storySections = [...rowsByStory.entries()]
    .map(
      ([sectionStoryId, rows]) => `
  <h3>${esc(sectionStoryId)}</h3>
  <table>
    <thead><tr><th>ID</th><th>Type</th><th>Priority</th><th>Case</th><th>Review</th><th>Status</th><th>Duration</th></tr></thead>
    <tbody>${renderCaseRows(rows, sectionStoryId) || '<tr><td colspan="7">No test cases found.</td></tr>'}</tbody>
  </table>`
    )
    .join('\n');

  const unmatchedRows = unmatched
    .map((t) => `<tr><td>${esc(t.title)}</td><td>${statusBadge(t.status)}</td><td>${esc(t.file)}</td></tr>`)
    .join('\n');

  const verdictBanner = readyForQa
    ? `<div style="background:#dafbe1;border:1px solid #1a7f37;color:#1a7f37;padding:16px;border-radius:8px;font-weight:700;font-size:16px;">✅ READY FOR QA — ${esc(storyId)}: all P0/P1 test cases are reviewed and passing.</div>`
    : `<div style="background:#ffebe9;border:1px solid #cf222e;color:#cf222e;padding:16px;border-radius:8px;font-weight:700;font-size:16px;">
        ❌ NOT READY FOR QA
        ${p0Failing.length ? `<div style="margin-top:8px;font-weight:400;">P0 failing: ${p0Failing.map((r) => esc(r.id)).join(', ')}</div>` : ''}
        ${p1Failing.length ? `<div style="margin-top:4px;font-weight:400;">P1 failing: ${p1Failing.map((r) => esc(r.id)).join(', ')}</div>` : ''}
        ${unreviewedGating.length ? `<div style="margin-top:4px;font-weight:400;">P0/P1 not yet reviewed (run "npm run review"): ${unreviewedGating.map((r) => esc(r.id)).join(', ')}</div>` : ''}
        ${neverPassed.length ? `<div style="margin-top:4px;font-weight:400;">P0/P1 never passed (not run or skipped): ${neverPassed.map((r) => `${esc(r.id)} (${esc(r.playwright?.status ?? 'not_run')})`).join(', ')}</div>` : ''}
      </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>QA Loop Report — ${esc(storyId)}</title>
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
  ${overviewStrip}

  <div style="display:flex;gap:32px;flex-wrap:wrap;">
    <div style="flex:1;min-width:220px;">
      <h2>By priority</h2>
      <table>
        <thead><tr><th>Priority</th><th>Pass</th><th>Fail</th><th>Other</th></tr></thead>
        <tbody>${summaryTable}</tbody>
      </table>
    </div>
    <div style="flex:1;min-width:260px;">
      <h2>By test type</h2>
      <table>
        <thead><tr><th>Type</th><th>Pass</th><th>Fail</th><th>Other</th></tr></thead>
        <tbody>${testTypeTable}</tbody>
      </table>
    </div>
  </div>

  <h2>Test cases by story</h2>
  ${storySections}

  ${unmatched.length ? `
  <h2>Unmatched Playwright tests (no TC-xxx id found in title)</h2>
  <table>
    <thead><tr><th>Title</th><th>Status</th><th>File</th></tr></thead>
    <tbody>${unmatchedRows}</tbody>
  </table>` : ''}

  <p class="meta">Full traces, screenshots, and videos for failed tests are in <code>${esc(relHtmlReportDir(storyId))}/</code> (run <code>npx playwright show-report ${esc(relHtmlReportDir(storyId))}</code>).</p>
</body>
</html>`;
}

main();
