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
  return ad.id;
}

// Read credentials and scope from the current browser session, never from query parameters.
async function checkSettlement(page, id, title, publisher) {
  const response = await page.request.get('http://127.0.0.1:4311/api/dashboard');
  assert.equal(response.status(), 200);
  const data = await response.json();
  const expected = [
    ['潮汐日报',1,2,0,0,2],
    ['漫游社区',1,2,1,50,52]
  ].filter(row => !publisher || row[0] === publisher);
  const rows = data.summary.filter(r => r.id === id);
  assert.deepEqual(rows.map(r => [r.publisher,r.impressions,r.impression_cents,r.clicks,r.click_cents,r.cents])
    .sort(), expected.sort());
  await page.getByRole('columnheader',{name:'曝光费'}).waitFor();
  const label = '#' + id + ' ' + title;
  for (const [name,,,,,total] of expected) {
    const line = page.locator('tr').filter({hasText:label}).filter({hasText:name}).filter({has:page.locator('td:nth-child(7)')});
    assert.equal(await line.locator('td').last().innerText(), '¥' + total / 100);
  }
  if (publisher) {
    assert.equal(data.campaigns, undefined);
    assert.ok([...data.summary,...data.events].every(r=>r.publisher===publisher));
    assert.equal(await page.locator('.reconcile').count(), 0);
  } else {
    const ad = data.campaigns.find(c=>c.id===id);
    const credited = rows.reduce((sum,r)=>sum+r.cents,0);
    assert.deepEqual([ad.spent,ad.settled_cents,credited,ad.difference_cents],[54,54,54,0]);
    const panel = page.locator('.reconcile');
    if (!await panel.evaluate(el=>el.open)) await panel.locator('summary').click();
    const cells = panel.locator('tbody tr').filter({hasText:label}).locator('td');
    assert.deepEqual((await cells.allInnerTexts()).slice(2),['¥0.54','¥0.54','¥0','一致']);
  }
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
    const title = '手冲好时光 ' + randomUUID().slice(0,8);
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
    const id = await checkCampaignPause(page, row, title);
    await press('费用结算');
    await checkSettlement(page,id,title);
    await press('退出');
    await login('管理员');
    await press('费用结算');
    await checkSettlement(page,id,title);
    await press('退出');
    await login('新闻媒体');
    await checkSettlement(page,id,title,'潮汐日报');
    await press('退出');
    await login('社区媒体');
    await checkSettlement(page,id,title,'漫游社区');
    console.log('PASS  two media payouts 2 + 52 = 54 cents; advertiser, admin and publisher scopes');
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
