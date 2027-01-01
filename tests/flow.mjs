// Run against a local demo installation. Creates campaigns and real test ledger entries.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const visitorId = () => randomUUID().replaceAll('-', '');
const shop = 4310, platform = 4311, news = 4312, feed = 4313;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function ageDelivery(token) {
  const secrets = JSON.parse(readFileSync(join(root, '.run', 'secrets.json'), 'utf8'));
  const postgres = process.env.PG_BIN || join(root, '..', '.tools', 'postgresql', 'pgsql', 'bin');
  const psql = join(postgres, 'psql.exe');
  execFileSync(psql, [
    '-X', '-h', '127.0.0.1', '-p', process.env.PRISM_TEST_DB_PORT || '55439', '-U', 'prism_platform', '-d', 'prism_platform',
    '-v', 'ON_ERROR_STOP=1', '-At', '-c',
    `UPDATE deliveries SET created_at=now()-interval '31 minutes' WHERE token='${token}'`
  ], { env: { ...process.env, PGPASSWORD: process.env.PRISM_TEST_DB_PASSWORD || secrets.platform }, stdio: 'pipe' });
}
async function request(port, path, body, session = {}, status = 200) {
  const response = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', cookie: session.cookie || '' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  const cookie = response.headers.get('set-cookie');
  if (cookie) session.cookie = cookie.split(';')[0];
  const value = await response.json();
  assert.equal(response.status, status, path + ' ' + JSON.stringify(value).slice(0, 300));
  return value;
}
async function login(username, port = platform) {
  const session = {};
  await request(port, 'login', { username, password: 'Prism2026!' }, session);
  return (path, body, status) => request(port, path, body, session, status);
}

for (const port of [shop,platform,news,feed]) {
  assert.ok((await request(port,'config')).demo, 'Only run on the local demo.');
}
const seller = await login('seller',shop);
const admin = await login('admin');
const merchant = await login('shop');
const publisher = await login('news');
const viewer = visitorId(), other = visitorId();
const products = await request(shop,'products');
const product = products.find(item => item.category === '户外');
const second = products.find(item => item.category === '音频');
assert.ok((await request(shop,'view',{visitor:viewer,product:product.id})).sent);
assert.ok((await request(shop,'view',{visitor:other,product:second.id})).sent);
const ad = (port,visitor) => request(port,'ad',{visitor});
assert.equal((await ad(feed,other)).category,second.category);
assert.equal((await ad(news,viewer)).category,product.category);
await request(platform,'partner/ad',{visitor:viewer},{},401);
await request(shop,'campaigns',{}, {},401);
await publisher('review',{},403);
await merchant('members',{},403);
console.log('PASS  visitor isolation, partner authentication and role boundaries');

const offer = await seller('campaigns',{product:product.id,title:'轻装出发 · 周末山野计划',budget:54});
assert.equal(offer.status,'pending');
assert.notEqual((await ad(news,viewer)).id,offer.id);
await admin('review',{id:offer.id,status:'approved'});
await admin('review',{id:offer.id,status:'approved'},409);
const a = await ad(news,viewer), b = await ad(feed,viewer);
assert.equal(a.id,offer.id);
assert.equal(b.id,offer.id);
assert.equal(a.match,'product');
const event = (port, token, kind, status, visitor = viewer) =>
  request(port,'event',{visitor,token,kind},{},status);
await event(news,a.token,'click',409);
await event(feed,a.token,'impression',404);
await event(news,a.token,'impression',404,other);
const impressions = await Promise.all([event(news,a.token,'impression'),event(news,a.token,'impression')]);
assert.equal(impressions.reduce((sum,row)=>sum+row.cents,0),2);
await event(feed,b.token,'impression');
const clicks = await Promise.all([event(news,a.token,'click'),event(news,a.token,'click')]);
assert.equal(clicks.reduce((sum,row)=>sum+row.cents,0),50);
await event(feed,b.token,'click',409);
assert.notEqual((await ad(news,viewer)).id,offer.id);
const report = (await merchant('dashboard')).campaigns.find(item=>item.id===offer.id);
assert.deepEqual([report.spent,report.impressions,report.clicks],[54,2,1]);
const localReport = (await publisher('dashboard'));
assert.ok(localReport.summary.every(row=>row.publisher==='潮汐日报'));
assert.ok(!localReport.members && !localReport.campaigns);
console.log('PASS  approval, same product on two sites, receipt binding, replay prevention and exact budget');

const expiryOffer = await merchant('campaigns', {
  title:'过期凭证边界回归', image:a.image, landing:a.landing, budget:4, category:product.category
});
await admin('review',{id:expiryOffer.id,status:'approved'});
const expired = await ad(news,viewer);
assert.equal(expired.id,expiryOffer.id);
ageDelivery(expired.token);
await event(news,expired.token,'impression',410);
assert.equal((await merchant('dashboard')).campaigns.find(c=>c.id===expiryOffer.id).spent,0);
const settledThenExpired = await ad(news,viewer);
assert.equal(settledThenExpired.id,expiryOffer.id);
assert.equal((await event(news,settledThenExpired.token,'impression')).cents,2);
ageDelivery(settledThenExpired.token);
assert.deepEqual(await event(news,settledThenExpired.token,'impression'),{duplicate:true,cents:0});
assert.equal((await merchant('dashboard')).campaigns.find(c=>c.id===expiryOffer.id).spent,2);
await merchant('toggle',{id:expiryOffer.id});
console.log('PASS  expired receipts never charge and settled-event retries stay idempotent');

const limited = await merchant('campaigns',{title:'山野轻行装备',image:a.image,landing:a.landing,
  budget:2,category:product.category});
await admin('review',{id:limited.id,status:'approved'});
const first = await ad(news,viewer), last = await ad(feed,viewer);
assert.equal(first.id,limited.id);
assert.equal(last.id,limited.id);
const send = (port,token)=>fetch('http://127.0.0.1:'+port+'/api/event', {
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({token,visitor:viewer,kind:'impression'})
});
const outcomes = await Promise.all([send(news,first.token), send(feed,last.token)]);
assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
await admin('interest',{visitor:viewer,category:'音频',action:'prefer'});
assert.equal((await ad(feed,viewer)).category,'音频');
await admin('interest',{visitor:viewer,category:'音频',action:'remove'});
assert.equal((await ad(feed,viewer)).category,'户外');
const outstanding = await ad(news,viewer);
const viewed = await ad(news,viewer);
assert.equal((await event(news,viewed.token,'impression')).cents,2);
const spent = async () => (await merchant('dashboard')).campaigns.find(c => c.id === viewed.id).spent;
const beforePause = await spent();
await publisher('slot',{enabled:false});
try {
  assert.equal((await ad(news,viewer)).filled,false);
  assert.equal((await ad(feed,viewer)).filled,true);
  await event(news,outstanding.token,'impression',409);
  await event(news,viewed.token,'click',409);
  assert.deepEqual(await event(news,viewed.token,'impression'),{duplicate:true,cents:0});
  await publisher('slot',{enabled:false});
  assert.equal((await publisher('dashboard')).user.slot_enabled,false);
} finally {
  await publisher('slot',{enabled:true});
}
await event(news,outstanding.token,'impression',409);
await event(news,viewed.token,'click',409);
assert.equal(await spent(),beforePause);
const resumed = await ad(news,viewer);
await publisher('slot',{enabled:true});
assert.equal((await event(news,resumed.token,'impression')).cents,2);
console.log('PASS  slot suspension invalidates old tokens and preserves settled receipts');

const member = {username:'news',enabled:false};
await admin('member-status',member);
try {
  await admin('member-status',member);
  await request(news,'ad',{visitor:viewer},{},403);
  await event(news,resumed.token,'click',403);
  assert.equal((await ad(feed,viewer)).filled,true);
} finally {
  await admin('member-status',{username:'news',enabled:true});
}
await event(news,resumed.token,'click',409);
assert.equal((await event(news,resumed.token,'impression')).cents,0);
assert.equal(await spent(),beforePause+2);
assert.equal((await ad(news,viewer)).filled,true);
await publisher('slot',{enabled:'false'},400);
await admin('member-status',{username:'news',enabled:null},400);
// v0.4 sends an empty object to toggle the slot.
try {
  assert.equal((await publisher('slot',{})).slot_enabled,false);
  assert.equal((await publisher('slot',{})).slot_enabled,true);
} finally {
  await publisher('slot',{enabled:true});
}
console.log('PASS  publisher suspension, reactivation and idempotent controls');

// Keep enough balance for the old click and the unreported impression. Only the
// advertiser's change of state should stop those two charges after reactivation.
const restored = await seller('campaigns',{product:product.id,title:'广告主恢复投放验证',budget:110});
await admin('review',{id:restored.id,status:'approved'});
const oldNews = await ad(news,viewer), oldFeed = await ad(feed,viewer);
assert.equal(oldNews.id,restored.id);
assert.equal(oldFeed.id,restored.id);
assert.equal((await event(news,oldNews.token,'impression')).cents,2);
const setAdvertiser = enabled => admin('member-status',{username:'shop',enabled});
try {
  await setAdvertiser(false);
  await setAdvertiser(false);
  assert.notEqual((await ad(news,viewer)).id,restored.id);
  await event(news,oldNews.token,'click',409);
  await event(feed,oldFeed.token,'impression',409);
} finally {
  await setAdvertiser(true);
}
const balance = async () => {
  const row = (await merchant('dashboard')).campaigns.find(c=>c.id===restored.id);
  return [row.spent,row.settled_cents,row.difference_cents];
};
try {
  await event(news,oldNews.token,'click',409);
  await event(feed,oldFeed.token,'impression',409);
  assert.deepEqual(await event(news,oldNews.token,'impression'),{duplicate:true,cents:0});
  assert.deepEqual(await balance(),[2,2,0]);
  const fresh = await ad(feed,viewer);
  assert.equal(fresh.id,restored.id);
  await setAdvertiser(true);
  assert.equal((await event(feed,fresh.token,'impression')).cents,2);
  assert.equal((await event(feed,fresh.token,'click')).cents,50);
  assert.deepEqual(await balance(),[54,54,0]);
} finally {
  await merchant('toggle',{id:restored.id});
}
console.log('PASS  advertiser reactivation blocks old receipts, fresh charges total 54 cents including prior spend');
