/**
 * gong call <id> — View a single Gong call's transcript.
 *
 * Strategy: UI (for cookie context) + internal API (/call/detailed-transcript).
 */

import { cli, Strategy } from '@jackwener/opencli/registry';
import { gotoGong, isLoginRequired, GongAuthError, fetchTranscript } from './common.js';

cli({
  site: 'gong',
  name: 'call',
  description: 'View Gong call details and transcript',
  domain: 'app.gong.io',
  strategy: Strategy.UI,
  browser: true,
  args: [
    { name: 'id', required: true, positional: true, help: 'Call ID (from the Gong URL)' },
  ],
  columns: ['speaker', 'time', 'text'],
  func: async (page: any, kwargs: any) => {
    const callId = String(kwargs.id).trim();
    if (!callId) throw new Error('Call ID is required');

    await gotoGong(page, '/conversations');

    if (await isLoginRequired(page)) {
      throw new GongAuthError();
    }

    const data = await fetchTranscript(page, callId);

    if (!data.monologues || data.monologues.length === 0) {
      return [{
        speaker: 'INFO',
        time: '',
        text: (data.callTitle || 'Call loaded') +
          ' — Transcript not available (call may still be processing).',
      }];
    }

    return data.monologues.map((m: any) => ({
      speaker: m.speakerName || 'Unknown',
      time: m.timestampStr || '',
      text: m.text || '',
    }));
  },
});
