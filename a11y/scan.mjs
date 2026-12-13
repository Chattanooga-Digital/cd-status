// Accessibility scan: axe-core (WCAG 2.0/2.1/2.2 A and AA) through Playwright, light and dark colour
// schemes, desktop and phone width. Reads a JSON list of pages, writes raw JSON, prints a summary,
// exits 1 when any page has an AA violation (or when a page cannot be loaded).
//
//   node scan.mjs pages.json out.json
//
// pages.json: [{ "name": "coop-status", "url": "https://...", "schemes": ["light","dark"] }]
// "incomplete" results (axe could not decide) are listed but do not fail the run, except
// color-contrast, which is reported as its own count so nobody reads "needs review" as a pass.
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [pagesFile, outFile] = process.argv.slice(2);
const pages = JSON.parse(fs.readFileSync(pagesFile, 'utf8'));
// A page is either {url} or {file}, a path relative to where the scan runs.
for (const p of pages) if (p.file) p.url = pathToFileURL(path.resolve(p.file)).href;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const VIEWPORTS = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } };

const browser = await chromium.launch();
const results = [];
let failed = 0;

for (const p of pages) {
  for (const scheme of p.schemes ?? ['light']) {
    for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
      const ctx = await browser.newContext({ viewport, colorScheme: scheme, ignoreHTTPSErrors: false });
      const page = await ctx.newPage();
      const row = { name: p.name, url: p.url, scheme, viewport: vpName };
      try {
        const resp = await page.goto(p.url, { waitUntil: 'networkidle', timeout: 60000 });
        row.status = resp ? resp.status() : null;
        if (p.expectStatus && row.status !== p.expectStatus) {
          row.error = `expected HTTP ${p.expectStatus}, got ${row.status}`;
        }
        if (p.shot) {
          fs.mkdirSync(p.shot, { recursive: true });
          await page.screenshot({ path: `${p.shot}/${p.name}-${scheme}-${vpName}.png`, fullPage: true });
        }
        // Reflow check (WCAG 1.4.10): at phone width the page must not scroll sideways.
        row.hscroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
        if (row.hscroll) {
          // Name the widest offenders so a failure says what to fix.
          row.wide = await page.evaluate(() => {
            const w = document.documentElement.clientWidth;
            const sw = `doc=${document.documentElement.scrollWidth}/${w} body=${document.body.scrollWidth}`;
            return [sw, ...[...document.querySelectorAll('body *')]
              .map(e => ({ e, r: e.getBoundingClientRect() }))
              .filter(x => x.r.right > w + 1 || x.r.left < -1)
              .sort((a, b) => b.r.right - a.r.right).slice(0, 6)
              .map(x => `${x.e.tagName.toLowerCase()}${x.e.id ? '#' + x.e.id : ''}${x.e.className && typeof x.e.className === 'string' ? '.' + x.e.className.trim().split(/\s+/).join('.') : ''} left=${Math.round(x.r.left)} right=${Math.round(x.r.right)} pos=${getComputedStyle(x.e).position}`)];
          });
        }
        const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        row.violations = axe.violations.map(v => ({
          id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl,
          nodes: v.nodes.map(n => ({
            target: n.target.join(' '),
            html: n.html.slice(0, 200),
            summary: (n.failureSummary || '').split('\n').slice(0, 4).join(' | '),
          })),
        }));
        row.incomplete = axe.incomplete.map(v => ({ id: v.id, nodes: v.nodes.length, targets: v.nodes.slice(0, 4).map(n => n.target.join(' ')) }));
      } catch (e) {
        row.error = String(e.message || e).split('\n')[0];
      }
      await ctx.close();
      const n = (row.violations || []).reduce((a, v) => a + v.nodes.length, 0);
      row.violationNodes = n;
      if (n > 0 || row.error || row.hscroll) failed++;
      results.push(row);
      const ids = [...new Set((row.violations || []).map(v => v.id))].join(',');
      const inc = (row.incomplete || []).filter(i => i.id === 'color-contrast').reduce((a, i) => a + i.nodes, 0);
      console.log(`${row.error ? 'ERROR' : n || row.hscroll ? 'FAIL ' : 'ok   '} ${p.name} ${scheme} ${vpName}: ${n} violation nodes${ids ? ' [' + ids + ']' : ''}${inc ? `, ${inc} contrast needs-review` : ''}${row.hscroll ? ', sideways scroll' + (row.wide?.length ? ' (' + row.wide.join('; ') + ')' : '') : ''}${row.error ? ', ' + row.error : ''}`);
    }
  }
}
await browser.close();
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
console.log(`\n${results.length} page views, ${failed} failing`);
process.exit(failed ? 1 : 0);
