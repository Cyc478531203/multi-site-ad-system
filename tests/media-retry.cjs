const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {randomUUID} = require('node:crypto');

// Inject failures only in this browser. The successful requests hit the real demo ledger.
async function check(browser, port, scenario) {
  const page = await browser.newPage({viewport:{width:1440,height:970}});
  page.setDefaultTimeout(12000);
  try {
    const visitor = randomUUID().replaceAll('-', '');
    const catalog = await page.request.get('http://127.0.0.1:4310/api/products');
    const camera = (await catalog.json()).find(p => p.category === '影像');
    const view = await page.request.post('http://127.0.0.1:4310/api/view',
      {data:{visitor,product:camera.id}});
    assert.ok((await view.json()).sent);
    await page.addInitScript(mode => {
      const send = window.fetch.bind(window);
      window.attempts = [];
      window.receipts = [];
      window.fetch = async (url, options) => {
        if (url !== '/api/event') return send(url, options);
        const data = JSON.parse(options.body);
        const first = !attempts.some(t => t.kind === data.kind);
        attempts.push(data);
        if (mode === 'rejected') return new Response('Conflict', {status:409});
        if (mode === 'down' || (first && data.kind === 'impression')) {
          return new Response('Service unavailable', {status:503});
        }
        const res = await send(url, options);
        receipts.push(await res.clone().json());
        // The platform accepted this click, but the browser never got the response.
        if (first && data.kind === 'click') throw new TypeError('Lost response');
        return res;
      };
    }, scenario);
    await page.goto('http://127.0.0.1:' + port + '/#visitor=' + visitor);
    await page.locator('#slot a').scrollIntoViewIfNeeded();
    if (scenario === 'recover') {
      await page.waitForFunction(() => receipts.length > 0 || !document.querySelector('.toast').hidden);
      assert.deepEqual(await page.evaluate(() => receipts), [{duplicate:false,cents:2}]);
      await page.locator('#slot a').evaluate(link => {
        link.addEventListener('click', e => e.preventDefault());
        link.click();
        link.click();
      });
      await page.waitForFunction(() => receipts.length >= 3);
      const {events, bills} = await page.evaluate(() => ({events:attempts, bills:receipts}));
      assert.deepEqual(events.map(e => e.kind), ['impression','impression','click','click']);
      assert.ok(events.every(e => e.visitor === visitor && e.token === events[0].token));
      assert.deepEqual(bills, [
        {duplicate:false,cents:2}, {duplicate:false,cents:50}, {duplicate:true,cents:0}
      ]);
      console.log('PASS', port, '503 recovery and lost click receipt: 2 + 50 + 0 cents');
    } else {
      await page.locator('.toast').waitFor();
      const attempts = await page.evaluate(() => window.attempts.length);
      assert.equal(attempts, scenario === 'rejected' ? 1 : 3);
      console.log('PASS', port, scenario, attempts, 'attempts');
    }
  } finally { await page.close(); }
}

(async () => {
  for (const port of [4310,4311,4312,4313]) {
    const res = await fetch('http://127.0.0.1:' + port + '/api/config');
    assert.equal((await res.json()).demo, true, 'Only run against a local demo');
  }
  const browser = await chromium.launch({channel:process.env.BROWSER || 'chrome',headless:true});
  try {
    for (const port of [4312,4313]) await check(browser, port, 'recover');
    await check(browser, 4312, 'rejected');
    await check(browser, 4313, 'down');
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
