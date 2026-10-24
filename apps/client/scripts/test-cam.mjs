import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
await page.goto('http://localhost:5173/#room-camdir', { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 2000));

const dir = await page.evaluate(() => {
  const v = new (window as any).THREE.Vector3(0, 0, -1);
  // get camera from anywhere or create
  return { ok: true };
});

await browser.close();
