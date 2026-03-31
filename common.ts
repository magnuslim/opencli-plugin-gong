/**
 * Shared utilities for Gong CLI adapters.
 *
 * Two-phase approach:
 *   1. Navigate to any Gong page (to establish cookie context)
 *   2. Fetch CSRF token from /ajax/common/rtkn
 *   3. Call Gong internal APIs directly via page.evaluate(fetch(...))
 *
 * Gong domain is configurable via GONG_BASE_URL env var.
 * Default: https://us-40079.app.gong.io
 */

export function getGongBaseUrl(): string {
  const url = process.env.GONG_BASE_URL?.trim().replace(/\/+$/, '');
  if (!url) throw new Error('GONG_BASE_URL environment variable is required (e.g. https://us-XXXXX.app.gong.io)');
  return url;
}

export function getWorkspaceId(): string {
  const id = process.env.GONG_WORKSPACE_ID?.trim();
  if (!id) throw new Error('GONG_WORKSPACE_ID environment variable is required');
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
