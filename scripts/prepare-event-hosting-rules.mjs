import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const previousSpaSource = '</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json)$)([^.]+$)/>';
export const eventAwareSpaSource = '</^(?!\\/e(?:\\/|$))(?:[^.]+$|.*\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json)$)([^.]+$))/>';

/** Proposal only: do not accept an unreviewed rule layout or call AWS. */
export function planEventHostingRules(rules) {
  if (!Array.isArray(rules) || rules.length !== 35) throw new Error('Expected the reviewed 35-rule site baseline.');
  const fallback = rules.at(-1);
  if (![previousSpaSource, eventAwareSpaSource].includes(fallback.source) || fallback.target !== '/index.html' || fallback.status !== '200')
    throw new Error('Unexpected site fallback. Review the current rules before changing it.');
  const after = structuredClone(rules);
  after[34].source = eventAwareSpaSource;
  return { before: structuredClone(rules), after, preservedMarketingRules: 34 };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length !== 4) throw new Error('Usage: node scripts/prepare-event-hosting-rules.mjs CURRENT_RULES_JSON PROPOSAL_JSON');
    const raw = JSON.parse(await fs.readFile(process.argv[2], 'utf8'));
    const proposal = planEventHostingRules(Array.isArray(raw) ? raw : raw.app?.customRules ?? raw.customRules);
    await fs.writeFile(process.argv[3], JSON.stringify(proposal, null, 2) + '\n', { flag: 'wx' });
    console.log('Created rules proposal and rollback baseline. No cloud changes performed.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
