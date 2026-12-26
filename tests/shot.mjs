// usage: node tests/shot.mjs <url> <outdir>
import { chromium } from 'playwright-core'; import { mkdirSync } from 'fs';
const [, , url = 'http://localhost:4173', out = 'shots'] = process.argv; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 1440, height: 860 } }); const errs = [];
p.on('console', m => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', e => errs.push(String(e)));
const t = Date.now(); await p.goto(url); await p.waitForSelector('.ex button', { timeout: 30000 }); console.log('ready ms', Date.now() - t); await p.waitForTimeout(1200); await p.screenshot({ path: out + '/1.png' });
const names = await p.$$eval('.ex button b', e => e.map(x => x.textContent)); console.log(names);
await p.click('.steps button:nth-child(3)'); await p.click('.checks li:has-text("Height plane") button'); await p.waitForTimeout(700); await p.screenshot({ path: out + '/2.png' });
await p.click('.steps button:nth-child(1)'); await p.click('.ex button:nth-child(2)'); await p.waitForTimeout(1700); await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.screenshot({ path: out + '/3.png' });
await p.click('.ex button:nth-child(3)'); await p.waitForTimeout(1700); await p.screenshot({ path: out + '/4.png' });
await p.click('text=Map view'); await p.waitForTimeout(1200); await p.screenshot({ path: out + '/5.png' });
await p.click('.steps button:nth-child(2)'); console.log(await p.$$eval('.cards button', e => e.map(x => x.innerText.replace(/\n/g, ' | ')))); console.log('errors', errs); await b.close();
