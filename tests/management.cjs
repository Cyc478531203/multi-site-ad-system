const {chromium} = require('playwright');
const assert = require('node:assert/strict');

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
    await row.getByText('暂停').click();
    await row.getByText('已暂停').waitFor();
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
