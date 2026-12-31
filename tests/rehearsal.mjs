// Only use the dedicated loopback instances started by local.ps1 -Rehearsal.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const mode = process.argv[2] ?? '--run';
assert.ok(['--fresh', '--run', '--verify-restart'].includes(mode), 'Unknown rehearsal mode');
const urls = Object.fromEntries(['shop', 'platform', 'news', 'feed'].map((site, i) =>
  [site, 'http://127.0.0.1:' + (4410 + i)]));

async function request(site, path, body, session = {}, status = 200) {
  const response = await fetch(urls[site] + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', cookie: session.cookie || '' },
    body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  assert.equal(response.status, status, site + '/' + path + ' returned ' + response.status);
  const cookie = response.headers.get('set-cookie');
  if (cookie) session.cookie = cookie.split(';')[0];
  return response.json();
}

for (const site of Object.keys(urls)) {
  const config = await request(site, 'config');
  // Fail before sending credentials if a demo or an unrelated server occupies a port.
  assert.ok(Object.keys(config).length === 6 && config.site === site && config.demo === false &&
    Object.entries(urls).every(([name, url]) => config[name] === url), 'Unexpected config for ' + site);
  assert.deepEqual(await request(site, 'health'), {site, ok:true});
}
const secrets = JSON.parse(await readFile(new URL('../.run/rehearsal/secrets.json', import.meta.url), 'utf8'));
const users = ['seller', 'admin', 'shop', 'news', 'feed'];
assert.equal(new Set(users.map(user => secrets[user + 'Password'])).size, users.length);
const sessions = {};
for (const username of users) {
  const site = username === 'seller' ? 'shop' : 'platform';
  const password = secrets[username + 'Password'];
  assert.ok(password?.length >= 12);
  await request(site, 'login', {username, password:'Prism2026!'}, {}, 401);
  const session = {};
  await request(site, 'login', {username, password}, session);
  sessions[username] = (path, body) => request(site, path, body, session);
}
console.log('PASS  four private endpoints, five distinct logins, demo password rejected');

const prefix = '部署演练 ';
const {campaigns} = await sessions.admin('dashboard');
if (mode === '--fresh') assert.equal(campaigns.length, 0, 'Expected a new platform database');
let id;
let product;
const visitor = randomUUID().replaceAll('-', '');
if (mode === '--verify-restart') {
  id = campaigns.find(c => c.title.startsWith(prefix))?.id;
  assert.ok(id, 'No previous rehearsal campaign found');
} else {
  [product] = await request('shop', 'products');
  const offer = await sessions.seller('campaigns', {
    // Keep 2 cents available so a missing ad after the rename cannot be due to budget exhaustion.
    product:product.id, title:prefix + visitor, budget:56
  });
  id = offer.id;
  assert.equal(offer.status, 'pending');
  await sessions.admin('review', {id, status:'approved'});
  assert.ok((await request('shop', 'view', {visitor, product:product.id})).sent);
  for (const site of ['news', 'feed']) {
    const ad = await request(site, 'ad', {visitor});
    assert.equal(ad.id, id);
    assert.equal(ad.match, 'product');
    assert.equal(ad.landing, urls.shop + '/?product=' + product.id);
    const event = kind => request(site, 'event', {visitor, token:ad.token, kind});
    assert.equal((await event('impression')).cents, 2);
    if (site === 'feed') assert.equal((await event('click')).cents, 50);
  }
}

const ad = (await sessions.shop('dashboard')).campaigns.find(c => c.id === id);
assert.deepEqual([ad.spent, ad.settled_cents, ad.difference_cents], [54, 54, 0]);
for (const [site, amount] of [['news', 2], ['feed', 52]]) {
  const report = await sessions[site]('dashboard');
  assert.deepEqual(report.summary.filter(row => row.id === id).map(row => row.cents), [amount]);
}
if (mode !== '--verify-restart') {
  const inventory = await sessions.seller('inventory');
  const original = inventory.find(item => item.id === product.id);
  assert.ok(original, 'Rehearsal product missing from seller inventory');
  const rename = name => sessions.seller('products', {
    id: original.id, name, image: original.image, category: original.category,
    price: original.price, description: original.description
  });
  const media = ['news', 'feed'];
  for (const site of media) assert.equal((await request(site, 'ad', {visitor})).id, id);
  await rename('演练改名 ' + visitor);
  try {
    const campaigns = await sessions.seller('campaigns');
    assert.equal(campaigns.find(item => item.id === id).status, 'rejected');
    for (const site of media) assert.notEqual((await request(site, 'ad', {visitor})).id, id);
  } finally {
    await rename(original.name);
  }
  console.log('PASS  rename withdrew an eligible ad on both sites, original name restored');
}
console.log('PASS ', mode, 'campaign #' + id, 'two media payouts 2 + 52 = 54 cents');
