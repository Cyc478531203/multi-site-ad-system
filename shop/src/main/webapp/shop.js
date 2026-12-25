import { $, api, init, header, modal, html, money, link, categories, visitor, failed, toast } from '/ui.js';

const slides = [
  ['hike', '周末远行计划', '向山野出发', '把行囊装轻一点，让脚步走远一点。', '户外'],
  ['sound', '私人聆听时间', '戴上你的节奏', '通勤路上，留一首歌的时间给自己。', '音频'],
  ['lake', '旅行影像特辑', '把远方带回来', '让山谷的晨光，留在下一张照片里。', '影像']
];
let products, slide = 0, section = '全部', onlySaved = false;
const saved = new Set(JSON.parse(localStorage.getItem('saved') || '[]'));
function renderHero() {
  const [photo, label, title, text, category] = slides[slide];
  $('.hero').style.backgroundImage = `linear-gradient(90deg,rgba(11,29,25,.75),rgba(22,35,32,.25) 55%,transparent),url('/images/${photo}.jpg')`;
  $('.hero').innerHTML = `<div class="feature"><div class="kicker">${label}</div>
    <h1>${title}</h1><p>${text}</p><button id="explore">探索${category}好物 <span>↗</span></button></div>
    <div class="paging"><button aria-label="上一张">‹</button><button aria-label="下一张">›</button></div>
    <div class="dots">${slides.map((_,i)=>`<i class="${i===slide?'on':''}"></i>`).join('')}</div>`;
  $('.paging').onclick = e=>{
    if (e.target.tagName !== 'BUTTON') return;
    slide = (slide + (e.target.textContent === '›' ? 1 : -1) + slides.length) % slides.length;
    renderHero();
  };
  $('#explore').onclick = () => {
    selectCategory(category);
    $('.catalog').scrollIntoView({behavior:'smooth'});
  };
}

function selectCategory(category) {
  section = category;
  onlySaved = false;
  $('#query').value = '';
  grid();
}

function grid() {
  const query = $('#query').value.trim().toLowerCase();
  $('#saved').classList.toggle('selected',onlySaved);
  $('.catalog h2').textContent = onlySaved ? '我的收藏' : '精选好物';
  $('.filters').innerHTML = ['全部',...categories].map(cat=>
    `<button class="${cat===section?'active':''}">${cat}</button>`).join('');
  const matches = products.filter(p=>(section==='全部' || p.category===section) && (!onlySaved || saved.has(p.id)) &&
    (p.name+p.category+p.description).toLowerCase().includes(query));
  $('.grid').innerHTML = matches.map(p=>`<article>
    <button class="product" data-id="${p.id}"><img src="${html(p.image)}" alt="${html(p.name)}">
      <div class="desc"><h3>${html(p.name)}</h3><span>${p.category}</span></div>
      <b>${money(p.price)}</b></button>
    <button class="heart ${saved.has(p.id)?'selected':''}" aria-label="${saved.has(p.id)?'取消收藏':'收藏'}${html(p.name)}"
      data-save="${p.id}">${saved.has(p.id)?'♥':'♡'}</button>
    </article>`).join('') || '<p class="loading">暂无符合条件的商品</p>';
}

async function detail(id) {
  const p = products.find(item=>item.id===id);
  if (!p) return toast('商品已下架或不存在');
  modal(`<section class="detail"><img src="${html(p.image)}" alt="${html(p.name)}">
    <span>${p.category}</span><h2>${html(p.name)}</h2><b>${money(p.price)}</b><p>${html(p.description)}</p>
    <div class="visit">正在同步浏览兴趣…</div><div class="row next" hidden></div></section>`);
  const status = $('.visit'), next = $('.next');
  try {
    const result = await api('view',{visitor,product:p.id});
    status.textContent = result.sent ? '已记录「' + p.category + '」兴趣，去媒体站看看推荐' : '浏览记录已保存，等待平台同步';
  } catch (err) { status.textContent = err.message; }
  next.hidden = false;
  next.innerHTML = `<a class="primary" href="${link('news')}">潮汐日报 ↗</a><a class="primary" href="${link('feed')}">漫游社区 ↗</a>`;
}

async function start() {
  await init();
  products = await api('products');
  header('<i class="leaf"></i>栖物 <small>QIWO</small>', `<div class="shop-nav">
    <label class="search"><i></i><input type="search" placeholder="搜索商品" id="query" aria-label="搜索商品"></label>
    <button id="saved">♡ 我的收藏</button></div>`);
  $('.menu').insertAdjacentHTML('afterbegin','<a href="/seller.html">商家后台 <span>↗</span></a>');
  $('main').innerHTML = `<div class="wrap"><section class="hero"></section>
    <section class="catalog"><div class="section-head"><h2>精选好物</h2><div class="filters"></div></div>
    <div class="grid"></div></section></div>`;
  renderHero();
  grid();
  $('.filters').onclick = e=>{ if(e.target.tagName==='BUTTON') selectCategory(e.target.textContent); };
  $('#query').oninput = grid;
  $('#saved').onclick = () => { onlySaved=!onlySaved; section='全部'; $('#query').value=''; grid(); };
  $('.grid').onclick = e=>{
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.id) return detail(Number(btn.dataset.id));
    const id = Number(btn.dataset.save);
    if (saved.has(id)) saved.delete(id); else saved.add(id);
    localStorage.setItem('saved', JSON.stringify([...saved]));
    grid();
  };
  const product = new URLSearchParams(location.search).get('product');
  if (product) await detail(Number(product));
}
start().catch(failed);
