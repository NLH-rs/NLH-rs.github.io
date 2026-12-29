// Assemble a static site with a versioned module graph. Old tabs can still
// request their original language packs during a rolling site update.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PUBLIC_CLIENT_URL } from './config.js';
import { serverOrigin } from './js/core/server-url.js';
import { renderSitemap } from './tools/sitemap.mjs';
import { agentFiles } from './tools/agent-files.mjs';
import { LOOKS } from './js/core/looks.js';

// Paths are relative to where the build was started.
const skill = process.env.NLH_SKILL_FILE && resolve(process.env.NLH_SKILL_FILE);
if (process.env.NLH_LOOKS_FILE) process.env.NLH_LOOKS_FILE = resolve(process.env.NLH_LOOKS_FILE);
if (process.env.NLH_AGENT_FILE) process.env.NLH_AGENT_FILE = resolve(process.env.NLH_AGENT_FILE);
process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const version = readFileSync('VERSION', 'utf8').trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a numeric club version (major.minor.patch)');
const base = `club-${version}`;
const out = `dist/${base}`;
const mode = process.argv.includes('--native') ? 'standalone' : (process.env.NLH_WEB_MODE ?? 'standalone');
if (!['standalone', 'hosted', 'path'].includes(mode)) throw new Error('NLH_WEB_MODE must be standalone, hosted, or path');
const preset = serverOrigin(process.env.NLH_SERVER_URL);
if (process.env.NLH_SERVER_URL && !preset) throw new Error('NLH_SERVER_URL must be an HTTPS origin (HTTP is allowed for loopback and private addresses)');
if (preset && mode === 'hosted') throw new Error('Hosted mode always uses the same origin; omit NLH_SERVER_URL');
const storageOrigin = serverOrigin(process.env.NLH_ROOM_STORAGE_ORIGIN);
if (process.env.NLH_ROOM_STORAGE_ORIGIN && (mode !== 'hosted' || !storageOrigin)) {
  throw new Error('NLH_ROOM_STORAGE_ORIGIN requires hosted mode and a valid former API origin');
}
const look = process.env.NLH_LOOK || LOOKS[0].id;
if (!LOOKS.some(({ id }) => id === look)) throw new Error(`NLH_LOOK must be one of ${LOOKS.map(({ id }) => id).join(', ')}`);
const publicURL = new URL(process.env.NLH_WEB_ORIGIN || PUBLIC_CLIENT_URL);
if (!/^https?:$/.test(publicURL.protocol) || publicURL.username || publicURL.password || publicURL.search || publicURL.hash) {
  throw new Error('NLH_WEB_ORIGIN must be an HTTP(S) site URL without credentials, query, or fragment');
}
if (!publicURL.pathname.endsWith('/')) publicURL.pathname += '/';
const assets = `${mode === 'standalone' ? './' : '/'}${base}`;
const image = new URL(`${mode === 'standalone' ? '' : '/'}${base}/art/share.png`, publicURL).href;
if (process.argv.includes('--check')) {
  execFileSync(process.execPath, ['tools/i18n.mjs', 'check'], { stdio: 'inherit' });
  execFileSync(process.execPath, ['tools/looks.mjs', 'check'], { stdio: 'inherit' });
  execFileSync(process.execPath, ['tools/agent-prompt.mjs', 'check'], { stdio: 'inherit' });
}
rmSync('dist', { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const file of ['app.js', 'config.js', 'js', 'locales', 'css', 'art', 'favicon.svg', 'favicon.ico']) {
  cpSync(file, `${out}/${file}`, { recursive: true, filter: (src) => !src.endsWith('.DS_Store') });
}
for (const file of ['favicon.svg', 'favicon.ico']) cpSync(file, `dist/${file}`);
// Crawlers read addresses, not fragments, and a client with no room fixed has no
// pages of its own: only path-routed sites that know their room list pages.
const indexable = mode !== 'standalone' && (mode === 'hosted' || preset !== null);
let robots = readFileSync('robots.txt', 'utf8').trimEnd();
if (indexable) {
  writeFileSync('dist/sitemap.xml', renderSitemap(publicURL.href));
  robots += `\n\nSitemap: ${new URL('sitemap.xml', publicURL).href}`;
}
writeFileSync('dist/robots.txt', `${robots}\n`);
const text = (file) => readFileSync(file, 'utf8');
for (const [file, content] of Object.entries(agentFiles(text('prompt.md')))) {
  writeFileSync(`dist/${file}`, content);
}
// A static mirror of the upstream skill. Hosted rooms continue to proxy
// /skill.md to the API, which personalizes that document for the room.
const siblingSkill = '../../NLH/skills/poker/SKILL.md';
if (skill || existsSync(siblingSkill)) cpSync(skill || siblingSkill, 'dist/skill.md');
writeFileSync(`${out}/config.js`, [
  `export const WEB_MODE = ${JSON.stringify(mode)};`,
  `export const SERVER_PRESET = ${JSON.stringify(preset)};`,
  `export const DEFAULT_LOOK = ${JSON.stringify(look)};`,
  `export const ROOM_STORAGE_ORIGIN = ${JSON.stringify(storageOrigin)};`,
  `export const PUBLIC_CLIENT_URL = ${JSON.stringify(publicURL.href)};`,
  '',
].join('\n'));
writeFileSync(`${out}/theme-init.js`, text('theme-init.js').replaceAll('%ASSETS%', assets).replaceAll('%MODE%', mode).replaceAll('%LOCKED%', String(preset !== null)).replaceAll('%LOOK%', look));
// Every statically imported module, found from app.js. Hinting them all lets the
// browser fetch the whole graph in parallel instead of one import level at a time.
const staticImport = /^\s*(?:(?:import|export)\b[^'"`;]*?\bfrom|import)\s*['"](\.[^'"]+)['"]/gm;
function moduleGraph(entry) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, specifier] of text(file).matchAll(staticImport)) visit(normalize(join(dirname(file), specifier)));
  };
  visit(entry);
  seen.delete(entry);
  return [...seen].sort();
}
const preload = moduleGraph('app.js').map((file) => `<link rel="modulepreload" href="${assets}/${file}">`).join('\n  ');
const template = text('index.html').replaceAll('%MODULEPRELOAD%', preload).replaceAll('/%BASE%', assets)
  .replaceAll('%SOCIAL_IMAGE%', image.replaceAll('&', '&amp;').replaceAll('"', '&quot;'));
for (const [file, title, description] of [
  ['index', "NLH | No-Limit Hold'em", 'Play cash games and tournaments or replay a hand, street by street.'],
  ['hand', 'Hand replay | NLH', "Watch this No-Limit Hold'em hand and step through the action from deal to showdown."],
  ['tournament', 'Tournament | NLH', 'See the tournament field, buy-in, blind levels and prizes on NLH.'],
  ['table', 'Poker table | NLH', "Watch the action or take a seat at this No-Limit Hold'em table."],
]) {
  writeFileSync(`dist/${file}.html`, template.replaceAll('%TITLE%', title).replaceAll('%DESCRIPTION%', description));
}
