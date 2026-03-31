/**
 * gong calls — List recent calls from Gong.
 *
 * Strategy: UI (for cookie context) + internal API (/conversations/ajax/results).
 */

import { cli, Strategy } from '@jackwener/opencli/registry';
import {
  gotoGong, isLoginRequired, GongAuthError, GongEmptyError,
  fetchCallList, callUrl, formatDuration, formatDate,
  getAccountName, getDealName, getPrimaryParticipant,
} from './common.js';

cli({
  site: 'gong',
  name: 'calls',
  description: 'List recent Gong calls',
  domain: 'app.gong.io',
  strategy: Strategy.UI,
  browser: true,
  args: [
    { name: 'limit', type: 'int', default: 20, help: 'Number of calls to return (max 100)' },
  ],
  columns: ['rank', 'title', 'duration', 'date', 'participant', 'company', 'deal', 'url'],
  func: async (page: any, kwargs: any) => {
    const limit = Math.max(1, Math.min(kwargs.limit ?? 20, 100));

    await gotoGong(page, '/conversations');

    if (await isLoginRequired(page)) {
      throw new GongAuthError();
    }

    const { items } = await fetchCallList(page, [], limit);

    if (!items.length) {
      throw new GongEmptyError('gong calls', 'No calls found. Make sure you are logged into Gong in Chrome.');
    }

    return items.slice(0, limit).map((c: any, i: number) => ({
      rank: i + 1,
      title: c.title || '',
      duration: formatDuration(c.duration),
      date: formatDate(c.effectiveStartDateTime),
      participant: getPrimaryParticipant(c.participants),
      company: getAccountName(c.crmData),
      deal: getDealName(c.crmData),
      url: c.id ? callUrl(c.id) : '',
    }));
  },
});
