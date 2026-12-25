const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');

// Exercise the actual advertiser controls with outstanding deliveries on both media sites.
async function checkCampaignPause(page, row, title) {
  const visitor = randomUUID().replaceAll('-', '');
  const campaign = async () => {
    const res = await page.request.get('http://127.0.0.1:4311/api/dashboard');
    assert.equal(res.status(), 200);
    return (await res.json()).campaigns.find(c => c.title === title);
  };
  const ad = await campaign();
  const post = async (port, path, data, expected = 200) => {
    const res = await page.request.post('http://127.0.0.1:' + port + '/api/' + path,
      {data: {visitor, ...data}});
    assert.equal(res.status(), expected, path + ' ' + (data.kind || ''));
    return res.json();
  };
  const event = (port, token, kind, status) => post(port, 'event', {token, kind}, status);
  const pause = async () => {
    await row.getByRole('button', {name:'暂停', exact:true}).click();
    await row.getByText('已暂停').waitFor();
  };
  const news = 4312, feed = 4313;
  assert.ok((await post(4310, 'view', {product:ad.product})).sent);
  const shown = await post(news, 'ad', {}), waiting = await post(feed, 'ad', {});
  assert.equal(shown.id, ad.id);
  assert.equal(waiting.id, ad.id);
  assert.equal((await event(news, shown.token, 'impression')).cents, 2);
  await pause();
  await event(news, shown.token, 'click', 409);
  await event(feed, waiting.token, 'impression', 409);
  await row.getByRole('button', {name:'恢复', exact:true}).click();
  await row.getByText('投放中').waitFor();
  try {
    await event(news, shown.token, 'click', 409);
    await event(feed, waiting.token, 'impression', 409);
    assert.deepEqual(await event(news, shown.token, 'impression'), {duplicate:true, cents:0});
    assert.equal((await campaign()).spent, 2);
    const fresh = await post(feed, 'ad', {});
    assert.equal(fresh.id, ad.id);
    assert.equal((await event(feed, fresh.token, 'impression')).cents, 2);
    assert.equal((await event(feed, fresh.token, 'click')).cents, 50);
    const bill = await campaign();
    assert.deepEqual([bill.impressions, bill.clicks, bill.spent], [2, 1, 54]);
  } finally {
    await pause();
  }
  console.log('PASS  campaign pause invalidates both media tokens; fresh receipts total 54 cents');
}

(async()=>{
  const browser = await chromium.launch({channel:process.env.BROWSER || 'chrome',headless:true});
  try {
    const context = await browser.newContext({viewport:{width:1360,height:900}});
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const press = label=>page.getByRole('button',{name:label,exact:true}).click();
    async function login(user) {
      await press(user);
      await press('登录');
      await page.locator('.dashboard').waitFor();
    }
    async function preview(name) {
      if (process.env.PREVIEW) await page.screenshot({path:process.env.PREVIEW+'/'+name+'.png'});
    }
    await page.goto('http://127.0.0.1:4310/seller.html');
    await login('商家');
    await page.getByRole('button',{name:'创建广告'}).first().click();
    const title = '手冲好时光 ' + Date.now().toString().slice(-6);
    await page.locator('[name=title]').fill(title);
    await press('提交审核');
    await page.getByText(title).first().waitFor();
    await page.goto('http://127.0.0.1:4311/');
    await page.getByText('本地演示账号',{exact:false}).waitFor();
    await preview('login');
    await login('管理员');
    const row = page.locator('tr').filter({hasText:title});
    await row.getByText('待审核').waitFor();
    await preview('admin');
    await row.getByText('通过').click();
    await row.getByText('投放中').waitFor();
    await press('会员管理');
    await page.getByText('漫游社区').first().waitFor();
    await press('兴趣档案');
    await page.locator('td code').first().waitFor();
    await press('费用结算');
    await page.locator('.stats').waitFor();
    await preview('ledger');
    await press('退出');
    await login('广告主');
    await checkCampaignPause(page, row, title);
    await press('退出');
    await login('社区媒体');
    await page.getByText('累计收益').waitFor();
    assert.equal(await page.getByText('会员管理').count(),0);
    await press('暂停广告位');
    await page.getByRole('button',{name:'启用广告位'}).waitFor();
    await press('启用广告位');
    await page.getByRole('button',{name:'暂停广告位'}).waitFor();
    await press('结算明细');
    await page.getByText('结算时间').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS  seller submits → admin approves → advertiser pauses → publisher checks ledger');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
