import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.goto('http://localhost:5173/#room-camtest', { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 2000));
const camInfo = await page.evaluate(() => {
  return window.__dbg;
});
console.log('camInfo:', camInfo);
await browser.close();
