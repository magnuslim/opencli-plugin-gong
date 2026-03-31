/**
 * Shared utilities for Gong CLI adapters.
 *
 * Two-phase approach:
 *   1. Navigate to any Gong page (to establish cookie context)
 *   2. Fetch CSRF token from /ajax/common/rtkn
 *   3. Call Gong internal APIs directly via page.evaluate(fetch(...))
 *
 * Configuration: ~/.opencli/gong.env (env vars override file values)
 */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const ENV_FILE = join(homedir(), '.opencli', 'gong.env');

function parseDotEnv(content: string): Record<string, string> {
  return Object.fromEntries(
    content
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('#') && line.includes('='))
      .map(line => {
        const i = line.indexOf('=');
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      }),
  );
}

let _fileEnv: Record<string, string> | null = null;

function fileEnv(): Record<string, string> {
  if (_fileEnv) return _fileEnv;
  _fileEnv = existsSync(ENV_FILE) ? parseDotEnv(readFileSync(ENV_FILE, 'utf-8')) : {};
  return _fileEnv;
}

function resolve(key: string): string {
  return process.env[key]?.trim() || fileEnv()[key]?.trim() || '';
}

export function getGongBaseUrl(): string {
  const url = resolve('GONG_BASE_URL').replace(/\/+$/, '');
  if (!url) {
    throw new Error(
      `GONG_BASE_URL is not configured.\n` +
      `Create ${ENV_FILE} with:\n\n` +
      `  GONG_BASE_URL=https://us-XXXXX.app.gong.io\n` +
      `  GONG_WORKSPACE_ID=YOUR_WORKSPACE_ID\n`
    );
  }
  return url;
}

export function getWorkspaceId(): string {
  const id = resolve('GONG_WORKSPACE_ID');
  if (!id) {
    throw new Error(
      `GONG_WORKSPACE_ID is not configured.\n` +
      `Add it to ${ENV_FILE} or set it as an environment variable.`
    );
  }
  return id;
}

export function gongUrl(path: string, extraParams?: Record<string, string>): string {
  const base = getGongBaseUrl();
  const wsId = getWorkspaceId();
  const url = new URL(path, base);
  url.searchParams.set('workspace-id', wsId);
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      url.searchParams.set(k, v);
    }
  }
  return url.toString();
}

/** Navigate to Gong and wait for the app to load. */
export async function gotoGong(page: any, path: string, extraParams?: Record<string, string>): Promise<void> {
  const url = gongUrl(path, extraParams);
  await page.goto(url, { waitUntil: 'load' });
  await page.wait(5);
}

/** Check if the current page is a login/auth wall. */
export async function isLoginRequired(page: any): Promise<boolean> {
  return page.evaluate(`(function() {
    var url = window.location.href;
    return url.includes('/welcome') || url.includes('/login') || url.includes('/sso');
  })()`);
}

// ── API helpers ──────────────────────────────────────────────────────

/**
 * Fetch the CSRF token and call a Gong API endpoint from within the browser.
 * Returns parsed JSON response.
 */
export async function gongApiFetch(
  page: any,
  path: string,
  options: { method?: string; body?: any; queryParams?: Record<string, string> } = {},
): Promise<any> {
  const wsId = getWorkspaceId();
  const method = options.method || 'GET';
  const qp = { 'workspace-id': wsId, ...options.queryParams };
  const qs = Object.entries(qp).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const url = `${path}?${qs}`;

  // Ensure we're on a gong.io page before making API calls
  const currentUrl = await page.evaluate(`window.location.hostname`);
  if (!currentUrl || !currentUrl.includes('gong.io')) {
    throw new Error('Not on Gong domain. Navigation may have failed.');
  }

  // Escape body as a JSON string literal safe for embedding in evaluate()
  const bodyLiteral = options.body
    ? "'" + JSON.stringify(options.body).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"
    : 'undefined';

  const result = await page.evaluate(`(async function() {
    try {
      var rtknRes = await fetch('/ajax/common/rtkn', { credentials: 'include' });
      var rtkn = await rtknRes.json();
      var headers = {
        'x-requested-with': 'XMLHttpRequest',
        'content-type': 'application/json'
      };
      headers[rtkn.headerName] = rtkn.token;

      var res = await fetch('${url}', {
        method: '${method}',
        credentials: 'include',
        headers: headers,
        body: ${bodyLiteral}
      });

      if (!res.ok) {
        return { __error: true, status: res.status, message: 'HTTP ' + res.status };
      }

      return await res.json();
    } catch (e) {
      return { __error: true, status: 0, message: e.message || String(e) };
    }
  })()`);

  if (result && result.__error) {
    if (result.status === 401 || result.status === 403) {
      throw new GongAuthError();
    }
    throw new Error(`Gong API error: ${result.message}`);
  }

  return result;
}

/**
 * Fetch the call list from Gong's internal API.
 * Handles pagination via callsOffset.
 */
export async function fetchCallList(
  page: any,
  searchFilters: any[] = [],
  pageSize: number = 20,
  offset: number = 0,
): Promise<{ items: any[]; total: number }> {
  const callsSearchJson = JSON.stringify({
    search: { type: 'And', filters: searchFilters },
  });

  const data = await gongApiFetch(page, '/conversations/ajax/results', {
    method: 'POST',
    body: { pageSize, callsOffset: offset, callsSearchJson },
  });

  const items = data.callItemsStream || data.items || [];
  return {
    items,
    total: data.numOfTotalItemsThatPassedFilter || items.length,
  };
}

/**
 * Fetch the transcript for a single call.
 */
export async function fetchTranscript(
  page: any,
  callId: string,
): Promise<any> {
  return gongApiFetch(page, '/call/detailed-transcript', {
    method: 'GET',
    queryParams: { 'call-id': callId },
  });
}

// ── Lightweight error classes ─────────────────────────────────────────

export class GongAuthError extends Error {
  readonly code = 'AUTH_REQUIRED';
  readonly exitCode = 77;
  readonly hint: string;
  constructor(hint?: string) {
    super('Gong requires authentication. Please sign into Gong in Chrome first.');
    this.name = 'GongAuthError';
    this.hint = hint || 'Sign into Gong at app.gong.io in your Chrome browser.';
  }
}

export class GongEmptyError extends Error {
  readonly code = 'EMPTY_RESULT';
  readonly exitCode = 66;
  readonly hint: string;
  constructor(context: string, hint?: string) {
    super(`No results: ${context}`);
    this.name = 'GongEmptyError';
    this.hint = hint || 'Check your Gong access and try again.';
  }
}

/** Build a call URL from a call ID. */
export function callUrl(callId: string): string {
  return `${getGongBaseUrl()}/call?id=${callId}&workspace-id=${getWorkspaceId()}`;
}

// ── Shared formatters ────────────────────────────────────────────────

/** Format duration from seconds to "Xh Ym" or "Ym Zs". */
export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  const s = Math.floor(seconds % 60);
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** Format ISO-like date string "2026/03/30 13:00:00" to "Mar 30, 2026". */
export function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr.replace(/\//g, '-'));
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return dateStr;
  }
}

/** Extract the primary account name from crmData. */
export function getAccountName(crmData: any): string {
  if (!crmData?.accounts?.length) return '';
  return crmData.accounts[0].name || '';
}

/** Extract the primary deal/opportunity name from crmData. */
export function getDealName(crmData: any): string {
  if (!crmData?.accounts?.length) return '';
  for (const acct of crmData.accounts) {
    if (acct.opportunities?.length) {
      return acct.opportunities[0].name || '';
    }
  }
  return '';
}

/** Get the primary external participant name. */
export function getPrimaryParticipant(participants: any[]): string {
  if (!participants?.length) return '';
  const external = participants.find((p: any) => p.affiliation === 'NON_COMPANY');
  const p = external || participants[0];
  const extra = participants.filter((pp: any) => pp.affiliation === 'NON_COMPANY').length;
  let name = p.name || '';
  if (extra > 1) name += ` +${extra - 1}`;
  return name;
}
