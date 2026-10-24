import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.goto('http://localhost:5173/#room-wtest', { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 2000));
const z0 = (await page.evaluate(() => window.__dbg)).phys.z;
await page.keyboard.down('KeyW');
await new Promise((r) => setTimeout(r, 1000));
await page.keyboard.up('KeyW');
const z1 = (await page.evaluate(() => window.__dbg)).phys.z;
console.log('z0:', z0, 'z1 after KeyW:', z1, 'deltaZ:', z1 - z0);
await browser.close();
