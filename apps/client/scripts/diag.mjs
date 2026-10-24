import puppeteer from 'puppeteer-core';

// Headless smoke test of the real client. Requires `npm run dev` running.
// Usage: node apps/client/scripts/diag.mjs <screenshot-prefix>
const out = process.argv[2] ?? 'diag';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 700 });
page.on('console', (m) => m.type() === 'error' && console.log('[console error]', m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('http://localhost:5173/#room-diag' + Math.floor(Math.random() * 1e4), { waitUntil: 'load' });
const dbg = () => page.evaluate(() => window.__dbg);

await sleep(4000);
console.log('idle 4s   ', JSON.stringify(await dbg()));
await page.screenshot({ path: `${out}-1.png` });

// walk to the anvil at the rear of the cart
for (let i = 0; i < 80; i++) {
  const d = await dbg();
  const ex = 0.3 - d.phys.x; // +x = KeyA, -x = KeyD
  const ez = d.cartZ - 2.8 - d.phys.z;
  const want = [];
  if (ex > 0.25) want.push('KeyA');
  else if (ex < -0.25) want.push('KeyD');
  if (ez > 0.25) want.push('KeyW');
  else if (ez < -0.25) want.push('KeyS');
  if (!want.length) break;
  for (const k of want) await page.keyboard.down(k);
  await sleep(80);
  for (const k of want) await page.keyboard.up(k);
}
await sleep(300);
console.log('prompt before E:', await page.$eval('#prompt', (e) => e.textContent));
await page.keyboard.press('KeyE');
await sleep(300);
console.log('forge panel hidden?', await page.$eval('#forge', (e) => e.classList.contains('hidden')));
await page.screenshot({ path: `${out}-2.png` });
await page.keyboard.press('Digit1');
for (let n = 0; n < 3; n++) {
  await sleep(700);
  await page.keyboard.press('Space');
}
await sleep(800);
console.log('toasts:', JSON.stringify(await page.$$eval('.toast', (els) => els.map((e) => e.textContent))));
console.log('rack:', await page.$eval('#rack', (e) => e.textContent), '| metal:', await page.$eval('#metal', (e) => e.textContent));
await page.screenshot({ path: `${out}-3.png` });
await browser.close();
