// The form check against a pretend GitHub: node --test tools/form.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {answers, run} from './form.mjs';
import {github, linkOf, parseEntry} from './packs.mjs';

const body = (link, art = 'I made them, or may share them') => `### Link to the pack\n\n${link}\n\n### Characters and art\n\n${art}\n\n### Tags\n\nAnimals, Cute\n\n### Rules\n\n- [x] My pack`;
const pack = (m = {}, mons = {monsters: [{id: 'a', sprites: {idle: ['sprites/a.png#0,0,8,8']}}]}) => ({'manifest.json': JSON.stringify({format: 'vtam', formatVersion: 2, name: 'Forest | @all [x](y)`', contains: {monsters: 1}, ...m}), 'monsters.json': JSON.stringify(mons), 'sprites/a.png': 'png'});

function world({repos = {'ann/forest': pack()}, users = {boss: 'admin', helper: 'read'}, clash = 0} = {}) {
  const w = {list: {packs: []}, comments: [], closed: false, unlabeled: false};
  const answer = (status, x) => ({ok: status < 300, status, json: async () => x, arrayBuffer: async () => Uint8Array.from(Buffer.from(x)).buffer});
  const get = async (url, {method = 'GET', body} = {}) => {
    const u = new URL(url), l = decodeURIComponent(u.pathname).slice(1).split('/'), b = body && JSON.parse(body);
    if (u.host === 'raw.githubusercontent.com') { const x = repos[l[0] + '/' + l[1]]?.[l.slice(3).join('/')]; return x === undefined ? answer(404, '') : answer(200, x); }
    const name = l[1] + '/' + l[2], rest = l.slice(3).join('/');
    if (name === 'V-tama/packs') {
      if (l[3] === 'collaborators') return answer(200, {permission: users[l[4]] ?? 'none'});
      if (rest === 'contents/packs.json') {
        if (method === 'GET') return answer(200, {sha: 's', content: Buffer.from(JSON.stringify(w.list)).toString('base64')});
        if (clash-- > 0) return answer(409, {});
        w.list = JSON.parse(Buffer.from(b.content, 'base64')); return answer(200, {});
      }
      if (rest === 'issues/5/comments') return method === 'GET' ? answer(200, w.comments) : (w.comments.push({id: 1, user: {type: 'Bot'}, body: b.body}), answer(201, {}));
      if (rest === 'issues/comments/1') { w.comments[0].body = b.body; return answer(200, {}); }
      if (rest === 'issues/5') { w.closed = b.state === 'closed'; return answer(200, {}); }
      if (rest === 'issues/5/labels/approved') { w.unlabeled = true; return answer(200, []); }
    }
    const files = repos[name];
    if (!files) return answer(404, {});
    if (!rest) return answer(200, {full_name: name, private: false});
    if (l[3] === 'commits') return ['HEAD', 'a/b'].includes(l.slice(4).join('/')) ? answer(200, {sha: 'c'}) : answer(422, {});
    return answer(200, {tree: Object.entries(files).map(([path, x]) => ({type: 'blob', path, size: x.length}))});
  };
  w.go = (text, action = 'opened', who = 'ann', by = 'ann') => run({action, sender: {login: who}, issue: {number: 5, body: text, user: {login: by}}}, 'V-tama/packs', github('t', get), '2026-12-31');
  return w;
}

test('a form from a stranger is checked, not listed', async () => {
  const w = world(); await w.go(body('https://github.com/ann/forest'));
  assert.equal(w.list.packs.length, 0); assert.equal(w.closed, false);
  assert.match(w.comments[0].body, /no problems/); assert.match(w.comments[0].body, /`Forest {3}@all \[x\]\(y\)`/);
});
test('the label lists it, once, and closes the form', async () => {
  const w = world({clash: 1}); await w.go(body('https://github.com/ann/forest', "They are based on someone else's work (fan pack)"), 'labeled', 'boss');
  assert.deepEqual(w.list.packs, [{link: 'https://github.com/ann/forest', tags: ['Animals', 'Cute'], fan: true, added: '2026-12-31'}]); assert.ok(w.closed);
  await w.go(body('https://github.com/ANN/forest').replace('ANN', 'ann'), 'labeled', 'boss'); assert.equal(w.list.packs.length, 1); assert.match(w.comments[0].body, /already/); assert.ok(w.unlabeled);
});
test('a label from someone without write access does nothing', async () => {
  const w = world(); await w.go(body('https://github.com/ann/forest'), 'labeled', 'helper'); assert.equal(w.list.packs.length, 0);
});
test('an edit by someone else does not borrow the rights of the author', async () => {
  const w = world(); await w.go(body('https://github.com/ann/forest'), 'edited', 'helper', 'boss'); assert.equal(w.list.packs.length, 0);
});
test('a form from the owner is listed at once', async () => {
  const w = world(); await w.go(body('github.com/ann/forest'), 'opened', 'boss', 'boss'); assert.equal(w.list.packs.length, 1); assert.ok(w.closed);
});
test('folders and branches with a slash', async () => {
  const w = world({repos: {'ann/two': Object.fromEntries(['x', 'y z'].flatMap(d => Object.entries(pack()).map(([k, v]) => [d + '/' + k, v])))}});
  await w.go(body('https://github.com/ann/two/tree/a/b'), 'opened', 'boss', 'boss');
  assert.deepEqual(w.list.packs.map(x => [x.link, x.branch]), [['https://github.com/ann/two/tree/a/b/x', 'a/b'], ['https://github.com/ann/two/tree/a/b/y%20z', 'a/b']]);
  assert.deepEqual(parseEntry(w.list.packs[1]), {repo: 'ann/two', ref: 'a/b', at: 'y z'});
  assert.equal(linkOf({repo: 'a/b', ref: '', at: 'x'}), 'https://github.com/a/b/tree/HEAD/x');
});
for (const [name, repos, link, want] of [
  ['no repository', {}, 'https://github.com/ann/forest', /no public repository/],
  ['another site', {}, 'https://evil.example/ann/forest', /not a link/],
  ['nothing filled in', {}, '_No response_', /not a link/],
  ['no pack', {'ann/forest': {'readme.md': 'x'}}, 'ann/forest', /No packs/],
  ['progress', {'ann/forest': pack({contains: {progress: true}})}, 'ann/forest', /progress/],
  ['newer format', {'ann/forest': pack({formatVersion: 3})}, 'ann/forest', /newer format/],
  ['missing picture', {'ann/forest': {...pack(), 'sprites/a.png': undefined}}, 'ann/forest', /missing/],
  ['typing mistake', {'ann/forest': {...pack(), 'monsters.json': '{'}}, 'ann/forest', /typing mistake/],
  ['Git LFS', {'ann/forest': {...pack(), 'sprites/a.png': 'version https://git-lfs.github.com/spec/v1'}}, 'ann/forest', /LFS/],
]) test('refuses: ' + name, async () => {
  for (const r of Object.values(repos)) for (const k in r) if (r[k] === undefined) delete r[k];
  const w = world({repos}); await w.go(body(link), 'opened', 'boss', 'boss'); assert.match(w.comments[0].body, want); assert.equal(w.list.packs.length, 0); assert.equal(w.closed, false);
});
test('secret monsters are not counted', async () => {
  const w = world({repos: {'ann/forest': pack({}, {monsters: [{id: 'a'}, {id: 'b'}, {id: 'c', secret: true}]})}}); await w.go(body('ann/forest')); assert.match(w.comments[0].body, /\| 2 \| 0\.0 MB/);
});
test('the first answer of a heading counts', () => assert.equal(answers('### A\n\n1\n\n### A\n\n2').A, '1'));
