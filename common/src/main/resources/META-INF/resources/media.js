import { $, api, init, config, header, visitor, html, modal, failed, toast } from '/ui.js';

let posts, news;
function render(section) {
  const visible = posts.filter(post=>section==='推荐' || section==='要闻' || post.section===section);
  $('.posts').innerHTML = visible.map((p,index)=>`<article>
    <button class="story" data-read="${p.id}">
      <img src="/images/${html(p.photo)}.jpg" alt="${html(p.title)}">
      <div class="copy"><small>${html(p.section)} · ${html(p.author)}</small>
      <h2>${html(p.title)}</h2><p>${html(p.body)}</p></div>
    </button>
    ${news ? '' : `<button class="like" data-like="${p.id}" aria-pressed="${p.liked}">${likeLabel(p)}</button>`}
  </article>`).join('');
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.textContent===section));
}

function likeLabel(post) {
  return (post.liked ? '♥ ' : '♡ ') + (post.likes || '喜欢');
}

function read(id) {
  const p = posts.find(item=>item.id===id);
  modal(`<div class="article"><small>${html(p.section)} · ${html(p.author)}</small><h2>${html(p.title)}</h2>
    <img src="/images/${html(p.photo)}.jpg" alt=""><p>${html(p.body)}</p></div>`);
}

async function showAd() {
  const slot = $('#slot');
  let ad;
  try {
    ad = await api('ad',{visitor});
  } catch {
    slot.textContent = '推广内容暂时无法加载';
    return;
  }
  if (!ad.filled) {
    slot.innerHTML = '<p>当前暂无相关推广</p>';
    return;
  }
  const target = new URL(ad.landing);
  if (target.origin === new URL(config.shop).origin) target.hash = 'visitor=' + visitor;
  const reasons = {product:'你最近浏览过这件商品',category:'来自你浏览过的品类',general:'热门推荐'};
  slot.innerHTML = `<div class="sponsor"><span>${html(ad.sponsor)}</span><small>广告</small></div>
    <a href="${html(target.href)}" target="_blank" rel="noopener noreferrer">
      <img src="${html(ad.image)}" alt="${html(ad.title)}"><h3>${html(ad.title)}</h3>
      <div>${html(ad.category)} · ${reasons[ad.match]} <b>查看 ↗</b></div>
    </a>`;
  const send = kind=>api('event',{kind,visitor,token:ad.token});
  let impression;
  function recordView() {
    if (!impression) impression = send('impression').catch(error=>{ impression=null; throw error; });
    return impression;
  }
  let visible = false;
  const check = () => {
    if (visible && !document.hidden && slot.querySelector('img').naturalWidth) {
      recordView().then(()=>observer.disconnect()).catch(error=>toast(error.message));
    }
  };
  const observer = new IntersectionObserver(([entry])=>{
    visible = entry.intersectionRatio >= .5;
    check();
  },{threshold:[.5]});
  observer.observe(slot);
  document.addEventListener('visibilitychange',check);
  slot.querySelector('img').addEventListener('load',check);
  slot.querySelector('a').onclick = () => {
    recordView().then(()=>send('click')).catch(error=>toast(error.message));
  };
}

async function start() {
  await init();
  news = config.site==='news';
  posts = await api('posts',{visitor});
  const first = news ? '要闻' : '推荐';
  const tabs = [first,...new Set(posts.map(p=>p.section))];
  header(news ? '<i></i>潮汐日报' : '<i></i>漫游社区');
  $('main').innerHTML = `<div class="wrap">
    <nav>${tabs.map(t=>`<button>${html(t)}</button>`).join('')}</nav>
    <div class="layout">
      <section class="posts"></section>
      <aside><section id="slot" aria-label="推广">正在获取推荐…</section>
      <section class="more"><h3>${news?'编辑推荐':'更多灵感'}</h3>
        ${posts.slice(1,4).map(p=>`<button data-read="${p.id}"><img src="/images/${html(p.photo)}.jpg" alt=""><span>${html(p.title)}</span></button>`).join('')}
      </section></aside>
    </div></div>`;
  $('nav').onclick = e=>{ if (e.target.tagName==='BUTTON') render(e.target.textContent); };
  $('.layout').onclick = async e=>{
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.read) return read(Number(button.dataset.read));
    const p = posts.find(item=>item.id===Number(button.dataset.like));
    button.disabled = true;
    try {
      const result = await api('like',{visitor,id:p.id,liked:!p.liked});
      p.liked=!p.liked;
      p.likes=result.likes;
      button.textContent=likeLabel(p);
      button.setAttribute('aria-pressed',p.liked);
    } catch (err) { toast(err.message); }
    finally { button.disabled=false; }
  };
  render(first);
  await showAd();
}
start().catch(failed);
