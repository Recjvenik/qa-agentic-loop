#!/usr/bin/env node
/**
 * scripts/fetch-jira-story.ts
 *
 * Pulls a Jira issue live via the Jira Cloud REST API (v3) and writes it as
 * a Markdown file at inputs/<KEY>/<KEY>.md, in the same shape Stage 1 of the
 * qa-loop skill already reads from a pasted ticket or PDF export -- so the
 * rest of the loop doesn't need to know whether the story came from Jira
 * directly or a manual export.
 *
 * The per-story folder is what keeps stories isolated: Stage 1 reads only
 * inputs/<KEY>/, so one story's PRD/collection/test-data never leaks into
 * another story's test plan. Drop that story's PRD, Postman collection and
 * test-data.json into the same folder.
 *
 * Auth: Basic (email + API token), per Jira Cloud's REST API. Generate a
 * token at https://id.atlassian.com/manage-profile/security/api-tokens and
 * set JIRA_BASE_URL / JIRA_EMAIL / JIRA_API_TOKEN in .env (gitignored).
 *
 * Usage:
 *   npm run fetch:jira -- CAR-17366
 *   npx tsx scripts/fetch-jira-story.ts CAR-17366
 */

import fs from 'fs';
import path from 'path';
import { ROOT, ensureDir, inputsDir } from './story-paths';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

interface AdfNode {
  type: string;
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
}

// Jira stores rich text (description, comments) as Atlassian Document
// Format -- a JSON tree, not plain text or Markdown. This is a minimal
// walker covering the node types that actually show up in ticket
// descriptions/acceptance criteria; anything unrecognized is skipped rather
// than crashing the fetch.
function adfToMarkdown(node: AdfNode | undefined, listDepth = 0): string {
  if (!node) return '';

  if (node.type === 'text') {
    let text = node.text || '';
    for (const mark of node.marks || []) {
      if (mark.type === 'strong') text = `**${text}**`;
      else if (mark.type === 'em') text = `*${text}*`;
      else if (mark.type === 'code') text = `\`${text}\``;
      else if (mark.type === 'link' && mark.attrs?.href) text = `[${text}](${mark.attrs.href})`;
    }
    return text;
  }

  const children = (node.content || []).map((child) => adfToMarkdown(child, listDepth)).join('');

  switch (node.type) {
    case 'doc':
      return (node.content || []).map((child) => adfToMarkdown(child, listDepth)).join('\n\n');
    case 'paragraph':
      return children;
    case 'heading': {
      const level = Number(node.attrs?.level) || 1;
      return `${'#'.repeat(Math.min(level + 1, 6))} ${children}`;
    }
    case 'bulletList':
    case 'orderedList':
      return (node.content || [])
        .map((item, i) => {
          const marker = node.type === 'orderedList' ? `${i + 1}.` : '-';
          const indent = '  '.repeat(listDepth);
          return `${indent}${marker} ${adfToMarkdown(item, listDepth + 1)}`;
        })
        .join('\n');
    case 'listItem':
      return (node.content || []).map((child) => adfToMarkdown(child, listDepth)).join(' ');
    case 'codeBlock':
      return `\`\`\`\n${children}\n\`\`\``;
    case 'blockquote':
      return `> ${children}`;
    case 'rule':
      return '---';
    case 'hardBreak':
      return '\n';
    case 'table':
      // Tables in ADF are rare in ticket descriptions and awkward to
      // roundtrip faithfully -- rendered as a flat list of cell text
      // instead of a real Markdown table, good enough for Stage 1 to read.
      return children;
    case 'tableRow':
    case 'tableCell':
    case 'tableHeader':
      return children + (node.type === 'tableRow' ? '' : ' | ');
    default:
      return children;
  }
}

interface JiraIssueLink {
  type: { name: string };
  outwardIssue?: { key: string; fields: { summary: string; status: { name: string } } };
  inwardIssue?: { key: string; fields: { summary: string; status: { name: string } } };
}

interface JiraIssue {
  key: string;
  fields: {
    summary: string;
    description: AdfNode | null;
    status: { name: string };
    priority: { name: string } | null;
    issuetype: { name: string };
    labels: string[];
    assignee: { displayName: string } | null;
    reporter: { displayName: string } | null;
    created: string;
    updated: string;
    fixVersions: { name: string }[];
    parent?: { key: string; fields: { summary: string } };
    issuelinks: JiraIssueLink[];
  };
}

async function fetchIssue(baseUrl: string, email: string, token: string, key: string): Promise<JiraIssue> {
  const auth = Buffer.from(`${email}:${token}`).toString('base64');
  const fields = [
    'summary', 'description', 'status', 'priority', 'issuetype', 'labels',
    'assignee', 'reporter', 'created', 'updated', 'fixVersions', 'parent', 'issuelinks',
  ].join(',');

  const res = await fetch(`${baseUrl}/rest/api/3/issue/${key}?fields=${fields}`, {
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
  });

  if (res.status === 401) {
    throw new Error('Jira rejected the credentials (401) -- check JIRA_EMAIL/JIRA_API_TOKEN in .env.');
  }
  if (res.status === 404) {
    throw new Error(`Issue "${key}" not found, or this account doesn't have permission to view it (404).`);
  }
  if (!res.ok) {
    throw new Error(`Jira API returned ${res.status} ${res.statusText}`);
  }
  return res.json();
}

function renderMarkdown(issue: JiraIssue, baseUrl: string): string {
  const f = issue.fields;
  const links = (f.issuelinks || [])
    .map((link) => {
      const other = link.outwardIssue || link.inwardIssue;
      if (!other) return null;
      return `| ${other.key} | ${other.fields.summary} | ${other.fields.status.name} |`;
    })
    .filter(Boolean);

  return `# ${issue.key}: ${f.summary}

**Source:** ${baseUrl}/browse/${issue.key}
**Type:** ${f.issuetype.name} | **Status:** ${f.status.name} | **Priority:** ${f.priority?.name || 'None'}
**Assignee:** ${f.assignee?.displayName || 'Unassigned'} | **Reporter:** ${f.reporter?.displayName || 'Unknown'}
**Created:** ${f.created} | **Updated:** ${f.updated}
**Labels:** ${f.labels.length ? f.labels.join(', ') : 'None'}
**Fix Version(s):** ${f.fixVersions.length ? f.fixVersions.map((v) => v.name).join(', ') : 'None'}
${f.parent ? `**Parent:** ${f.parent.key} - ${f.parent.fields.summary}` : ''}

## Description

${adfToMarkdown(f.description ?? undefined) || '_No description._'}

${links.length ? `## Linked Issues\n\n| Key | Summary | Status |\n|---|---|---|\n${links.join('\n')}\n` : ''}
`;
}

async function main() {
  const key = process.argv[2];
  if (!key) {
    console.error('Usage: npm run fetch:jira -- <ISSUE-KEY>   (e.g. npm run fetch:jira -- CAR-17366)');
    process.exit(1);
  }

  const baseUrl = process.env.JIRA_BASE_URL;
  const email = process.env.JIRA_EMAIL;
  const token = process.env.JIRA_API_TOKEN;

  if (!baseUrl || !email || !token) {
    console.error(
      'Missing JIRA_BASE_URL / JIRA_EMAIL / JIRA_API_TOKEN in .env. ' +
      'Generate a token at https://id.atlassian.com/manage-profile/security/api-tokens and add all three to .env.'
    );
    process.exit(1);
  }

  try {
    const issue = await fetchIssue(baseUrl, email, token, key);
    const markdown = renderMarkdown(issue, baseUrl);

    // inputs/<KEY>/<KEY>.md -- the folder is this story's input sandbox.
    const storyInputs = inputsDir(issue.key);
    ensureDir(storyInputs);
    const outPath = path.join(storyInputs, `${issue.key}.md`);
    fs.writeFileSync(outPath, markdown, 'utf8');

    console.log(`Fetched ${issue.key}: "${issue.fields.summary}" -> ${path.relative(ROOT, outPath)}`);
    console.log(
      `Put this story's PRD / Postman collection / test-data.json in ${path.relative(ROOT, storyInputs)}/ too ` +
      `-- Stage 1 reads only that folder for ${issue.key}.`
    );
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}

main();
