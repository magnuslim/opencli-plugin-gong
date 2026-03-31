/**
 * gong search <query> — Search Gong calls by keyword.
 *
 * Strategy: UI (for cookie context) + internal API (/conversations/ajax/results).
 */

import { cli, Strategy } from '@jackwener/opencli/registry';
import {
  gotoGong, isLoginRequired, GongAuthError, GongEmptyError,
  fetchCallList, callUrl, formatDuration, formatDate,
  getAccountName, getPrimaryParticipant,
} from './common.js';

cli({
  site: 'gong',
  name: 'search',
  description: 'Search Gong calls by keyword',
  domain: 'app.gong.io',
  strategy: Strategy.UI,
  browser: true,
  args: [
    { name: 'query', required: true, positional: true, help: 'Search keyword or phrase' },
    { name: 'limit', type: 'int', default: 20, help: 'Number of results to return' },
  ],
  columns: ['rank', 'title', 'duration', 'date', 'participant', 'company', 'url'],
  func: async (page: any, kwargs: any) => {
    const query = String(kwargs.query ?? '').trim();
    if (!query) throw new Error('Search query is required');
    const limit = Math.max(1, Math.min(kwargs.limit ?? 20, 100));

    await gotoGong(page, '/conversations');

    if (await isLoginRequired(page)) {
      throw new GongAuthError();
    }

    const searchFilters = [{
      type: 'SearchPhrase',
      text: query,
      searchScope: 'ANYONE',
      timing: null,
      attributes: null,
      negative: false,
      applyStemming: false,
    }];

    const { items } = await fetchCallList(page, searchFilters, limit);

    if (!items.length) {
      throw new GongEmptyError('gong search', `No results found for "${query}". Try different keywords.`);
    }

    return items.slice(0, limit).map((c: any, i: number) => ({
      rank: i + 1,
      title: c.title || '',
      duration: formatDuration(c.duration),
      date: formatDate(c.effectiveStartDateTime),
      participant: getPrimaryParticipant(c.participants),
      company: getAccountName(c.crmData),
      url: c.id ? callUrl(c.id) : '',
    }));
  },
});
