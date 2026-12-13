// A local fixture transport lets CI exercise the real browser APIs even
// when it cannot expose an HTTP socket to the isolated Chrome process.
const {chromium} = require(process.env.INTERVIEWOS_PLAYWRIGHT || 'playwright');
const {readFile} = require('node:fs/promises');
const path = require('node:path');
const files = new Map([
  ['/', 'tests/device-browser.html'],
  ...['devices.js','pose.js','vision-runtime.js'].map(name => ['/web/'+name, 'web/'+name])
]);

async function main() {
  const browser = await chromium.launch({headless:true, executablePath:process.argv[2], args:[
    '--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required'
  ]});
  try {
    const page = await browser.newPage();
    await page.route('https://devices.test/**', async route => {
      const file = files.get(new URL(route.request().url()).pathname);
      if (!file) return route.fulfill({status:404, body:''});
      return route.fulfill({status:200, contentType:file.endsWith('.html')?'text/html':'text/javascript',
        body:await readFile(path.join(__dirname,'..',file))});
    });
    await page.goto('https://devices.test/');
    await page.waitForFunction(() => /^(PASS|FAIL)/.test(document.querySelector('output')?.textContent || ''));
    const result = await page.locator('output').textContent();
    console.log(result);
    if (!result.startsWith('PASS ')) process.exitCode=1;
  } finally { await browser.close(); }
}
main().catch(error => {console.error(error.message);process.exitCode=1;});
