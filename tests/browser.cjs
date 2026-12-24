const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({channel:process.env.BROWSER || 'chrome', headless:true});
  try {
    for (const width of [1440,390]) {
      const context = await browser.newContext({viewport:{width,height:width===390 ? 844 : 970}});
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error=>errors.push(error.message));
      page.on('response', r=>{ if (r.status()>=400) errors.push(r.status()+' '+r.url()); });
      page.setDefaultTimeout(15000);
      async function check(site) {
        assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth+1),site+' overflows');
        await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())));
        if (process.env.PREVIEW) {
          await page.screenshot({path:process.env.PREVIEW + '/' + site + width + '.png'});
        }
      }
      await page.goto('http://127.0.0.1:4310/');
      await page.locator('.product').first().waitFor();
      await check('shop');
      await page.getByRole('button',{name:'影像',exact:true}).click();
      const item = page.locator('.product').first();
      const title = await item.locator('h3').textContent();
      await item.click();
      await page.getByText(/已记录「影像」/).waitFor();
      for (const [site,name] of [['news','潮汐日报'],['feed','漫游社区']]) {
        const receipt = page.waitForResponse(r=>r.url().endsWith('/api/event') && r.request().postDataJSON().kind==='impression');
        if (site==='feed') await page.locator('summary').click();
        await page.getByRole('link',{name:new RegExp(name)}).click();
        await page.locator('#slot h3').waitFor();
        assert.equal(await page.locator('#slot h3').textContent(),title);
        await check(site);
        await page.locator('#slot').scrollIntoViewIfNeeded();
        assert.equal((await receipt).status(),200);
      }
      const click = page.waitForResponse(r=>r.url().endsWith('/api/event') && r.request().postDataJSON().kind==='click');
      const destination = context.waitForEvent('page');
      await page.locator('#slot a').click();
      const detail = await destination;
      await detail.locator('.detail h2').waitFor();
      assert.equal(await detail.locator('.detail h2').textContent(),title);
      assert.equal((await click).status(),200);
      assert.deepEqual(errors,[]);
      console.log('PASS',width,'px, shop → news → feed → product, impression and click');
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error); process.exitCode=1;});
