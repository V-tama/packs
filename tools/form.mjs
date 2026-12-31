// Answers a form "Add a pack": checks the pack, and adds it to packs.json once it is approved.
// Approved means: the label "approved" from someone with write access, or a form from such a person.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Problem, findPacks, github, keyOf, linkOf, parseEntry, plain} from './packs.mjs';

const MARK = '<!-- pack check -->';

// The answers in the text of a form, by heading. The first of each heading counts.
export function answers(body) {
  const out = {};
  for (const part of ('\n' + String(body ?? '').replace(/\r/g, '')).split('\n### ').slice(1)) {
    const [head, ...rest] = part.split('\n'), text = rest.join('\n').trim();
    out[head.trim()] ??= text === '_No response_' ? '' : text;
  }
  return out;
}

export async function run(event, repo, gh, today) {
  const {issue, action, sender} = event, at = `repos/${repo}/`, a = answers(issue.body);
  const can = async user => ['admin', 'write'].includes((await gh.call(`${at}collaborators/${encodeURIComponent(user)}/permission`).catch(() => null))?.permission);
  const say = async text => {
    const old = (await gh.call(`${at}issues/${issue.number}/comments?per_page=100`)).find(c => c.user?.type === 'Bot' && c.body?.startsWith(MARK));
    const body = JSON.stringify({body: MARK + '\n' + text});
    await (old ? gh.call(`${at}issues/comments/${old.id}`, {method: 'PATCH', body}) : gh.call(`${at}issues/${issue.number}/comments`, {method: 'POST', body}));
  };
  const file = async () => { const f = await gh.call(at + 'contents/packs.json'); return {sha: f.sha, list: JSON.parse(Buffer.from(f.content, 'base64').toString('utf8'))}; };
  const labeled = action === 'labeled';
  // Only a person with write access can approve, whoever managed to set the label
  const approved = labeled ? await can(sender.login) : sender.login === issue.user.login && await can(issue.user.login);
  try {
    const found = await findPacks(a['Link to the pack'] ?? '', gh);
    const fresh = (list, l) => { const has = new Set(list.packs.map(parseEntry).filter(Boolean).map(keyOf)); return l.filter(x => !has.has(keyOf(x))); };
    let now = await file(), add = fresh(now.list, found);
    if (!add.length) throw new Problem('This pack is in the list already.');
    const fan = /fan pack/i.test(a['Characters and art'] ?? '');
    const tags = (a['Tags'] ?? '').split(',').map(t => t.trim()).filter(t => /^[\w -]{1,30}$/.test(t) && t !== 'None').slice(0, 4);
    const rows = add.map(x => `| ${[plain(x.name).replaceAll('|', ' '), x.monsters, x.mb.toFixed(1) + ' MB', x.icon ? 'yes' : 'no'].join(' | ')} |`).join('\n');
    const about = `| Pack | Monsters | Size | Icon |\n| --- | --- | --- | --- |\n${rows}\n\n${fan ? 'Listed as a fan pack.\n\n' : ''}`;
    if (!approved) return void await say(`The check found no problems.\n\n${about}A person looks at it next. You do not have to do anything.`);
    for (let turn = 1; ; turn++) try {
      now.list.packs.push(...add.map(x => ({link: linkOf(x), ...(x.ref.includes('/') ? {branch: x.ref} : {}), tags, fan, added: today})));
      const content = Buffer.from(JSON.stringify(now.list, null, 2) + '\n').toString('base64');
      await gh.call(at + 'contents/packs.json', {method: 'PUT', body: JSON.stringify({message: `Add ${add.length === 1 ? 'a pack' : add.length + ' packs'} from form ${issue.number}`, content, sha: now.sha})});
      break;
    } catch (e) {
      // Someone else changed the list in the same moment
      if (e.status !== 409 || turn > 4) throw e;
      now = await file(); add = fresh(now.list, add);
      if (!add.length) break;
    }
    await say(`Added to the list. The game shows it under **Find packs** in about 5 minutes.\n\n${about}`);
    await gh.call(`${at}issues/${issue.number}`, {method: 'PATCH', body: JSON.stringify({state: 'closed', state_reason: 'completed'})});
  } catch (e) {
    if (!(e instanceof Problem)) throw e;
    await say(`${e.message}\n\nChange the pack or edit the form above. Editing the form runs this check again.`);
    if (labeled) await gh.call(`${at}issues/${issue.number}/labels/approved`, {method: 'DELETE'}).catch(() => {});
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await run(JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8')), process.env.GITHUB_REPOSITORY, github(process.env.GITHUB_TOKEN), new Date().toISOString().slice(0, 10));
