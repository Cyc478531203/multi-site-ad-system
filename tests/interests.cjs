// Local demo only. Exercise the admin UI and the two independent media APIs.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {chromium} = require('playwright');

const shop = 4310, platform = 4311, media = [4312, 4313];
const url = (port, path) => 'http://127.0.0.1:' + port + '/api/' + path;
const visitorId = () => randomUUID().replaceAll('-', '');

async function request(port, path, data) {
  const res = await fetch(url(port, path), {
    method: data ? 'POST' : 'GET',
    headers: {'content-type':'application/json'},
    body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(15000)
  });
  assert.equal(res.status, 200, port + '/' + path);
  return res.json();
}

async function checkAds(visitor, category, match) {
  for (const port of media) {
    const ad = await request(port, 'ad', {visitor});
    assert.deepEqual([ad.filled, ad.category, ad.match], [true, category, match], 'media ' + port);
  }
}

(async () => {
  for (const port of [shop, platform, ...media]) {
    assert.equal((await request(port, 'config')).demo, true, 'Local demo required');
  }
  const first = visitorId(), second = visitorId();
  const products = await request(shop, 'products');
  async function visit(visitor, category) {
    const product = products.find(p => p.category === category);
    assert.ok(product, 'Missing demo product for ' + category);
    assert.ok((await request(shop, 'view', {visitor, product:product.id})).sent);
  }
  await visit(first, '户外');
  await visit(second, '音频');
  await checkAds(first, '户外', 'product');
  await checkAds(second, '音频', 'product');

  const browser = await chromium.launch({channel:process.env.BROWSER || 'chrome', headless:true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    const press = name => page.getByRole('button', {name, exact:true}).click();
    const row = (id, category) => page.locator('tbody tr').filter({hasText:id}).filter({hasText:category});
    const count = async (id, category) => (await row(id, category).locator('td').nth(2).innerText()).trim();
    const login = async role => {
      await press(role);
      await press('登录');
      await page.locator('.dashboard').waitFor();
    };
    await page.goto('http://127.0.0.1:4311/');
    for (const role of ['广告主', '新闻媒体']) {
      await login(role);
      const res = await page.request.post(url(platform, 'interest'), {
        data: {action:'remove', visitor:first, category:'户外'}
      });
      assert.equal(res.status(), 403, role);
      await press('退出');
    }
    await login('管理员');
    await press('兴趣档案');
    assert.equal(await count(first, '户外'), '1');
    await press('＋ 添加兴趣');
    await page.locator('dialog input[name=visitor]').fill(first);
    await page.locator('dialog select[name=category]').selectOption('音频');
    await press('保存');
    assert.equal(await count(first, '音频'), '0', 'Adding a preference must not record a product view');
    await checkAds(first, '音频', 'category');
    await checkAds(second, '音频', 'product');

    await row(first, '户外').getByText('优先推荐').click();
    await page.locator('tbody tr').first().filter({hasText:first}).filter({hasText:'户外'}).waitFor();
    assert.equal(await count(first, '户外'), '1');
    await checkAds(first, '户外', 'product');
    await visit(first, '音频');
    await press('刷新');
    await row(first, '音频').locator('td').nth(2).filter({hasText:/^1$/}).waitFor();
    await checkAds(first, '音频', 'product');
    await row(first, '音频').getByText('移除').click();
    await row(first, '音频').waitFor({state:'detached'});
    await checkAds(first, '户外', 'product');
    assert.equal(await count(second, '音频'), '1');
    await checkAds(second, '音频', 'product');
    console.log('PASS  admin-only interest changes, real view counts, two visitors on both media sites');
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode=1;});
