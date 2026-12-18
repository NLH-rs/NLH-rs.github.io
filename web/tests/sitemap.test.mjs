import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { LOCALES } from '../js/core/locales.js';
import { PUBLIC_PATHS } from '../js/core/routes.js';
import { renderSitemap } from '../tools/sitemap.mjs';

test('the sitemap lists each public route in every language with alternates', () => {
  const xml = renderSitemap('https://nlh.example/');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) => loc);
  assert.equal(locs.length, PUBLIC_PATHS.length * LOCALES.length);
  assert.ok(locs.includes('https://nlh.example/'));
  assert.ok(locs.includes('https://nlh.example/tournaments?lang=pt-BR'));
  assert.ok(locs.includes('https://nlh.example/benchmarks?lang=fa'));
  assert.ok(!locs.some((loc) => /cashier|profile|admin|authorize|mode=/.test(loc)), 'private pages and view modes are not listed');
  assert.equal(new Set(locs).size, locs.length);
  const block = xml.split('<url>').find((part) => part.includes('<loc>https://nlh.example/tournaments?lang=de</loc>'));
  assert.equal([...block.matchAll(/<xhtml:link /g)].length, LOCALES.length + 1);
  assert.match(block, /hreflang="x-default" href="https:\/\/nlh\.example\/tournaments"/);
  assert.match(block, /hreflang="en" href="https:\/\/nlh\.example\/tournaments"/);
  assert.match(xml, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
});

test('the build emits the sitemap and names it in robots.txt only for crawlable deployments', () => {
  // The build writes to web/dist; run it on a copy so the checked tree stays as it was.
  const copy = mkdtempSync(join(tmpdir(), 'nlh-build-'));
  try {
    cpSync(new URL('..', import.meta.url), join(copy, 'web'), { recursive: true, filter: (src) => !/\/dist(\/|$)/.test(src) });
    const build = (env) => {
      execFileSync(process.execPath, [join(copy, 'web/build.mjs')], { env: { ...process.env, ...env }, stdio: 'pipe' });
      const robots = readFileSync(join(copy, 'web/dist/robots.txt'), 'utf8');
      return { robots, sitemap: existsSync(join(copy, 'web/dist/sitemap.xml')) };
    };
    const hosted = build({ NLH_WEB_MODE: 'hosted', NLH_WEB_ORIGIN: 'https://nlh.example/' });
    assert.equal(hosted.sitemap, true);
    assert.match(hosted.robots, /^Sitemap: https:\/\/nlh\.example\/sitemap\.xml$/m);
    assert.match(hosted.robots, /^Disallow: \/cashier$/m);
    const standalone = build({ NLH_WEB_MODE: 'standalone' });
    assert.equal(standalone.sitemap, false, 'hash routes have no addresses of their own');
    assert.doesNotMatch(standalone.robots, /Sitemap/);
    assert.equal(build({ NLH_WEB_MODE: 'path', NLH_WEB_ORIGIN: 'https://nlh.example/' }).sitemap, false, 'no room, no pages');
    assert.equal(build({ NLH_WEB_MODE: 'path', NLH_WEB_ORIGIN: 'https://nlh.example/', NLH_SERVER_URL: 'https://api.example' }).sitemap, true);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
