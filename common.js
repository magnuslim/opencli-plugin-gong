import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const ENV_FILE = join(homedir(), ".opencli", "gong.env");

function parseDotEnv(content) {
  return Object.fromEntries(
    content
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line && !line.startsWith("#") && line.includes("="))
      .map(line => {
        const i = line.indexOf("=");
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      }),
  );
}

let _fileEnv = null;

function fileEnv() {
  if (_fileEnv) return _fileEnv;
  _fileEnv = existsSync(ENV_FILE) ? parseDotEnv(readFileSync(ENV_FILE, "utf-8")) : {};
  return _fileEnv;
}

function resolve(key) {
  return process.env[key]?.trim() || fileEnv()[key]?.trim() || "";
}

function getGongBaseUrl() {
  const url = resolve("GONG_BASE_URL").replace(/\/+$/, "");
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
function getWorkspaceId() {
  const id = resolve("GONG_WORKSPACE_ID");
  if (!id) {
    throw new Error(
      `GONG_WORKSPACE_ID is not configured.\n` +
      `Add it to ${ENV_FILE} or set it as an environment variable.`
    );
  }
  return id;
}
function gongUrl(path, extraParams) {
  const base = getGongBaseUrl();
  const wsId = getWorkspaceId();
  const url = new URL(path, base);
  url.searchParams.set("workspace-id", wsId);
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      url.searchParams.set(k, v);
    }
  }
  return url.toString();
}
async function gotoGong(page, path, extraParams) {
  const url = gongUrl(path, extraParams);
  await page.goto(url, { waitUntil: "load" });
  await page.wait(5);
}
async function isLoginRequired(page) {
  return page.evaluate(`(function() {
    var url = window.location.href;
    return url.includes('/welcome') || url.includes('/login') || url.includes('/sso');
  })()`);
}
async function gongApiFetch(page, path, options = {}) {
  const wsId = getWorkspaceId();
  const method = options.method || "GET";
  const qp = { "workspace-id": wsId, ...options.queryParams };
  const qs = Object.entries(qp).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const url = `${path}?${qs}`;

  // Ensure we're on a gong.io page before making API calls
  const currentUrl = await page.evaluate(`window.location.hostname`);
  if (!currentUrl || !currentUrl.includes("gong.io")) {
    throw new Error("Not on Gong domain. Navigation may have failed.");
  }

  // Escape body as a JSON string literal safe for embedding in evaluate()
  const bodyLiteral = options.body
    ? "'" + JSON.stringify(options.body).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'"
    : "undefined";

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
async function fetchCallList(page, searchFilters = [], pageSize = 20, offset = 0) {
  const callsSearchJson = JSON.stringify({
    search: { type: "And", filters: searchFilters },
  });
  const data = await gongApiFetch(page, "/conversations/ajax/results", {
    method: "POST",
    body: { pageSize, callsOffset: offset, callsSearchJson },
  });
  const items = data.callItemsStream || data.items || [];
  return { items, total: data.numOfTotalItemsThatPassedFilter || items.length };
}
async function fetchTranscript(page, callId) {
  return gongApiFetch(page, "/call/detailed-transcript", {
    method: "GET",
    queryParams: { "call-id": callId },
  });
}
class GongAuthError extends Error {
  code = "AUTH_REQUIRED";
  exitCode = 77;
  hint;
  constructor(hint) {
    super("Gong requires authentication. Please sign into Gong in Chrome first.");
    this.name = "GongAuthError";
    this.hint = hint || "Sign into Gong at app.gong.io in your Chrome browser.";
  }
}
class GongEmptyError extends Error {
  code = "EMPTY_RESULT";
  exitCode = 66;
  hint;
  constructor(context, hint) {
    super(`No results: ${context}`);
    this.name = "GongEmptyError";
    this.hint = hint || "Check your Gong access and try again.";
  }
}
function callUrl(callId) {
  return `${getGongBaseUrl()}/call?id=${callId}&workspace-id=${getWorkspaceId()}`;
}
function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return "";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  const s = Math.floor(seconds % 60);
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
function formatDate(dateStr) {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr.replace(/\//g, "-"));
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return dateStr;
  }
}
function getAccountName(crmData) {
  if (!crmData?.accounts?.length) return "";
  return crmData.accounts[0].name || "";
}
function getDealName(crmData) {
  if (!crmData?.accounts?.length) return "";
  for (const acct of crmData.accounts) {
    if (acct.opportunities?.length) {
      return acct.opportunities[0].name || "";
    }
  }
  return "";
}
function getPrimaryParticipant(participants) {
  if (!participants?.length) return "";
  const external = participants.find((p) => p.affiliation === "NON_COMPANY");
  const p = external || participants[0];
  const extra = participants.filter((pp) => pp.affiliation === "NON_COMPANY").length;
  let name = p.name || "";
  if (extra > 1) name += ` +${extra - 1}`;
  return name;
}
export {
  GongAuthError,
  GongEmptyError,
  callUrl,
  fetchCallList,
  fetchTranscript,
  formatDate,
  formatDuration,
  getAccountName,
  getDealName,
  getGongBaseUrl,
  getPrimaryParticipant,
  getWorkspaceId,
  gongApiFetch,
  gongUrl,
  gotoGong,
  isLoginRequired
};
