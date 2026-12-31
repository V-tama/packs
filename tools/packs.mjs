// Reads links and packs the way the game does.
import {inflateRawSync} from 'node:zlib';

export const FORMAT = 2, MAX = 5e8, LOOK = 1e8, MANY = 20;
export class Problem extends Error {}

// {repo, rest}: rest is the branch and the path, not told apart yet
export function parseLink(text) {
  let t = String(text).trim();
  if (!/^https?:\/\//i.test(t)) t = 'https://' + (/^(www\.)?github\.com\//i.test(t) ? '' : 'github.com/') + t;
  let host, parts;
  try { const u = new URL(t); host = u.hostname.replace(/^www\./, ''); parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { return null; }
  const [owner = '', name = '', ...more] = parts, repo = name.replace(/\.git$/i, '');
  if (host !== 'github.com' || !/^[\w-]+$/.test(owner) || !/^[\w.-]+$/.test(repo) || /^\.+$/.test(repo)) return null;
  return {repo: owner + '/' + repo, rest: ['tree', 'blob', 'raw'].includes(more[0]) ? more.slice(1) : []};
}

// An entry of packs.json as {repo, ref, at}, or null when the game would skip it
export function parseEntry(x) {
  const l = typeof x?.link === 'string' && parseLink(x.link);
  if (!l) return null;
  const ref = x.branch || l.rest[0] || '', rest = l.rest.join('/');
  if (rest && rest !== ref && !rest.startsWith(ref + '/')) return null;
  return {repo: l.repo, ref, at: rest.slice(ref.length + 1).replace(/(^|\/)manifest\.json$/, '')};
}
export const keyOf = x => (x.repo + '/').toLowerCase() + x.at;

const encode = p => p.split('/').map(encodeURIComponent).join('/');
export const linkOf = x => `https://github.com/${x.repo}` + (x.ref || x.at ? `/${/\.vtam$/i.test(x.at) ? 'blob' : 'tree'}/${encode(x.ref || 'HEAD')}${x.at ? '/' + encode(x.at) : ''}` : '');

// The names of the files in a zip, and a way to read one
export function readZip(b) {
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Problem('The file is not a .vtam file.');
  const files = new Map();
  for (let i = b.readUInt32LE(end + 16), n = b.readUInt16LE(end + 10); n--;) {
    if (b.readUInt32LE(i) !== 0x02014b50) throw new Problem('The file is damaged.');
    const name = b.readUInt16LE(i + 28);
    files.set(b.toString('utf8', i + 46, i + 46 + name), {how: b.readUInt16LE(i + 10), size: b.readUInt32LE(i + 20), at: b.readUInt32LE(i + 42)});
    i += 46 + name + b.readUInt16LE(i + 30) + b.readUInt16LE(i + 32);
  }
  const read = path => {
    const f = files.get(path);
    if (!f) return null;
    const from = f.at + 30 + b.readUInt16LE(f.at + 26) + b.readUInt16LE(f.at + 28), part = b.subarray(from, from + f.size);
    return f.how ? inflateRawSync(part, {maxOutputLength: 5e7}) : part;
  };
  return {files, read};
}

// Every picture that the monsters of a pack ask for, without the part of the sheet
export const pictures = monsters => [...new Set((monsters?.monsters ?? []).flatMap(m => Object.values(m?.sprites ?? {}).flat()).filter(p => typeof p === 'string').map(p => p.split('#')[0]))];

// Secret monsters are not counted. has: is this file in the pack. Throws a Problem, or gives what to show about the pack.
export function judge(manifest, monsters, size, has) {
  if (manifest?.format !== 'vtam') throw new Problem('There is no v-tama pack at this link.');
  if (manifest.formatVersion > FORMAT) throw new Problem('The pack is in a newer format than this check knows.');
  if (size > MAX) throw new Problem('The pack is larger than 500 MB, which the game refuses.');
  if (manifest.contains?.progress) throw new Problem('The file is a backup with your own progress in it. Export the pack without progress.');
  const missing = pictures(monsters).filter(p => !has(p));
  if (missing.length) throw new Problem(`${missing.length} pictures are missing, such as ${plain(missing[0])}.`);
  const name = manifest.name || manifest.pack?.title;
  if (!name) throw new Problem('The pack has no name. Add one in the game under "About this file", or as "name" in manifest.json.');
  return {name, text: manifest.description || manifest.pack?.text || '', monsters: Array.isArray(monsters?.monsters) ? monsters.monsters.filter(m => !m?.secret).length : 0, icon: !!manifest.icon, mb: size / 1e6};
}

// Words written by strangers, for a comment: no links, mentions, pictures or formatting
export const plain = t => '`' + String(t).replace(/[`\r\n]+/g, ' ').trim().slice(0, 300) + '`';

export function github(token, get = fetch) {
  const call = async (path, how = {}) => {
    const r = await get('https://api.github.com/' + path, {...how, headers: {accept: 'application/vnd.github+json', authorization: 'Bearer ' + token, 'user-agent': 'v-tama-packs', ...how.headers}});
    if (!r.ok) throw Object.assign(new Error(`GitHub answered ${r.status} to ${how.method ?? 'GET'} ${path}`), {status: r.status});
    return r.status === 204 ? null : r.json();
  };
  const raw = async (repo, sha, path, max) => {
    const r = await get(`https://raw.githubusercontent.com/${repo}/${sha}/${encode(path)}`);
    if (!r.ok) throw new Problem(`${plain(path)} could not be read.`);
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length > max) throw new Problem(`${plain(path)} is too large.`);
    if (b.subarray(0, 40).toString().startsWith('version https://git-lfs')) throw new Problem(`${plain(path)} is kept in Git LFS, which the game cannot read.`);
    return b;
  };
  return {call, raw};
}
const json = (b, path) => { try { return JSON.parse(b.toString('utf8')); } catch { throw new Problem(`${plain(path)} has a typing mistake in it.`); } };

// All packs behind a link: [{repo, ref, at, name, ...}]. Throws a Problem that can be shown.
export async function findPacks(link, gh) {
  const l = parseLink(link);
  if (!l) throw new Problem('This is not a link to a GitHub repository.');
  let sha, ref = '', at = '';
  const info = await gh.call('repos/' + l.repo).catch(e => { if (e.status === 404) return null; throw e; });
  if (!info || info.private) throw new Problem('There is no public repository at this link.');
  const repo = info.full_name;
  // A branch name can have slashes in it
  for (let n = l.rest.length ? 1 : 0; !sha; n++) {
    if (n > Math.min(6, l.rest.length)) throw new Problem('This branch is not in the repository.');
    const name = l.rest.slice(0, n).join('/');
    const c = await gh.call(`repos/${repo}/commits/${encode(name) || 'HEAD'}`).catch(e => { if (e.status === 409) throw new Problem('This repository is empty.'); if ([404, 422].includes(e.status)) return null; throw e; });
    if (c) { sha = c.sha; ref = name; at = l.rest.slice(n).join('/'); }
    else if (!l.rest.length) throw new Problem('This repository is empty.');
  }
  at = at.replace(/(^|\/)manifest\.json$/, '');
  const tree = await gh.call(`repos/${repo}/git/trees/${sha}?recursive=1`);
  if (tree.truncated) throw new Problem('This repository has too many files. Use a link to the folder of one pack.');
  const all = tree.tree.filter(x => x.type === 'blob' && (!at || x.path === at || x.path.startsWith(at + '/')));
  const files = all.filter(x => /\.vtam$/i.test(x.path)), dirs = [];
  for (const x of all.filter(x => /(^|\/)manifest\.json$/.test(x.path) && x.size < 1e6).slice(0, 60)) {
    const m = json(await gh.raw(repo, sha, x.path, 1e6), x.path);
    if (m?.format === 'vtam') dirs.push({root: x.path.slice(0, -13), m});
  }
  if (!files.length && !dirs.length) throw new Problem('No packs were found at this link. A pack is a .vtam file, or the same files unpacked with manifest.json among them.');
  if (files.length + dirs.length > MANY) throw new Problem(`There are more than ${MANY} packs behind this link. Send links to single folders.`);
  const out = [], where = path => ({repo, ref, at: path});
  for (const f of files) {
    if (f.size > LOOK) throw new Problem(`${plain(f.path)} is over 100 MB. Put the pack in the repository unpacked, which also makes updates smaller.`);
    const z = readZip(await gh.raw(repo, sha, f.path, LOOK)), part = p => { const b = z.read(p); return b && json(b, p); };
    out.push({...where(f.path), ...judge(part('manifest.json'), part('monsters.json'), f.size, p => z.files.has(p))});
  }
  for (const {root, m} of dirs) {
    const own = new Map(all.filter(x => x.path.startsWith(root)).map(x => [x.path.slice(root.length), x]));
    const mons = own.has('monsters.json') ? json(await gh.raw(repo, sha, root + 'monsters.json', 5e7), root + 'monsters.json') : null;
    out.push({...where(root.slice(0, -1)), ...judge(m, mons, [...own.values()].reduce((n, x) => n + x.size, 0), p => own.has(p))});
    // One picture is enough to see if they are kept elsewhere
    const [one] = pictures(mons);
    if (one) await gh.raw(repo, sha, root + one, 5e7);
  }
  return out;
}
