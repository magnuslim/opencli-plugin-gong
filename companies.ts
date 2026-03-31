/**
 * gong companies — List companies (accounts) mentioned in recent Gong calls.
 * gong company <name> — Search calls by company/account name.
 *
 * Strategy: UI (for cookie context) + internal API (/conversations/ajax/results).
 */

import { cli, Strategy } from '@jackwener/opencli/registry';
import {
  gotoGong, isLoginRequired, GongAuthError, GongEmptyError,
  fetchCallList, callUrl, formatDuration, formatDate,
  getAccountName, getPrimaryParticipant, getDealName,
} from './common.js';

// ── gong companies — unique companies from recent calls ───────────────

cli({
  site: 'gong',
  name: 'companies',
  description: 'List companies from recent Gong calls (deduplicated)',
  domain: 'app.gong.io',
  strategy: Strategy.UI,
  browser: true,
  args: [
    { name: 'limit', type: 'int', default: 20, help: 'Number of companies to return' },
  ],
  columns: ['rank', 'name', 'calls', 'last_call_date', 'last_call_title'],
  func: async (page: any, kwargs: any) => {
    const limit = Math.max(1, Math.min(kwargs.limit ?? 20, 100));

    await gotoGong(page, '/conversations');

    if (await isLoginRequired(page)) {
      throw new GongAuthError();
    }

    // Fetch a larger set to get good company coverage
    const { items } = await fetchCallList(page, [], 100);

    if (!items.length) {
      throw new GongEmptyError('gong companies', 'No companies found in recent calls.');
    }

    const companyMap: Record<string, { name: string; calls: number; last_call_date: string; last_call_title: string }> = {};

    for (const item of items) {
      const company = getAccountName(item.crmData);
      if (!company) continue;

      if (!companyMap[company]) {
        companyMap[company] = {
          name: company,
          calls: 0,
          last_call_date: item.effectiveStartDateTime || '',
          last_call_title: item.title || '',
        };
      }
      companyMap[company].calls++;
    }

    const sorted = Object.values(companyMap).sort((a, b) => b.calls - a.calls);

    if (!sorted.length) {
      throw new GongEmptyError('gong companies', 'No companies found in recent calls.');
    }

    return sorted.slice(0, limit).map((c, i) => ({
      rank: i + 1,
      name: c.name,
      calls: c.calls,
      last_call_date: formatDate(c.last_call_date),
      last_call_title: c.last_call_title,
    }));
  },
});

// ── gong company <name> — search calls for a specific company ─────────

cli({
  site: 'gong',
  name: 'company',
  description: 'Search Gong calls for a specific company/account',
  domain: 'app.gong.io',
  strategy: Strategy.UI,
  browser: true,
  args: [
    { name: 'name', required: true, positional: true, help: 'Company/account name to search for' },
    { name: 'limit', type: 'int', default: 20, help: 'Number of calls to return' },
  ],
  columns: ['rank', 'title', 'duration', 'date', 'participant', 'deal', 'url'],
  func: async (page: any, kwargs: any) => {
    const companyName = String(kwargs.name).trim();
    if (!companyName) throw new Error('Company name is required');
    const limit = Math.max(1, Math.min(kwargs.limit ?? 20, 100));

    await gotoGong(page, '/conversations');

    if (await isLoginRequired(page)) {
      throw new GongAuthError();
    }

    const searchFilters = [{
      type: 'LeadCompanyOrAccount',
      names: [companyName],
    }];

    const { items } = await fetchCallList(page, searchFilters, limit);

    if (!items.length) {
      throw new GongEmptyError('gong company', `No calls found for company "${companyName}".`);
    }

    return items.slice(0, limit).map((c: any, i: number) => ({
      rank: i + 1,
      title: c.title || '',
      duration: formatDuration(c.duration),
      date: formatDate(c.effectiveStartDateTime),
      participant: getPrimaryParticipant(c.participants),
      deal: getDealName(c.crmData),
      url: c.id ? callUrl(c.id) : '',
    }));
  },
});
