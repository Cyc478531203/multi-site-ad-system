export const $ = selector => document.querySelector(selector);
export const html = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
export const money = cents => '¥' + (cents / 100).toLocaleString('zh-CN', {maximumFractionDigits:2});
export const sites = { shop:'栖物商店', news:'潮汐日报', feed:'漫游社区', platform:'棱镜广告' };
export const categories = ['户外','影像','音频','咖啡'];
export let config;
export let visitor;

export async function api(path, body) {
  const res = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {'Content-Type':'application/json'},
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    // A reverse proxy can send an HTML error page. Keep the HTTP status for callers.
    const data = await res.json().catch(() => null);
    throw Object.assign(new Error(data?.error || '请求失败（HTTP ' + res.status + '）'), {status:res.status});
  }
  return res.json();
}

function setVisitor(id) {
  visitor = id;
  document.cookie = 'prism_visitor=' + id + '; Path=/; Max-Age=2592000; SameSite=Lax' +
    (location.protocol === 'https:' ? '; Secure' : '');
}

export async function init() {
  config = await api('config');
  const shared = location.hash.match(/^#visitor=([a-f0-9]{32})$/);
  const saved = document.cookie.match(/(?:^|; )prism_visitor=([a-f0-9]{32})(?:;|$)/);
  setVisitor(shared?.[1] || saved?.[1] || newVisitor());
  if (shared) history.replaceState({},'',location.pathname + location.search);
}

function newVisitor() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, x=>x.toString(16).padStart(2,'0')).join('');
}

export function link(site) {
  return html(config[site] + (site === 'platform' ? '/' : '/#visitor=' + visitor));
}

export function header(logo, nav = '') {
  $('header').innerHTML = `<div class="wrap bar">
    <a class="brand" href="/">${logo}</a>${nav}
    <div class="tools">
      <details><summary>切换站点 <span class="chev"></span></summary>
        <div class="menu">${Object.keys(sites).filter(k=>k!==config.site).map(k=>
          `<a href="${link(k)}">${sites[k]} <span>↗</span></a>`).join('')}</div>
      </details>
      <button class="visitor" title="查看访客编号" aria-label="访客身份">${visitor.slice(-2).toUpperCase()}</button>
    </div></div>`;
  $('.visitor').onclick = () => {
    modal(`<h2>访客身份</h2><p>商店和媒体站使用下方随机编号关联浏览兴趣。切换访客后可以对比不同推荐。</p>
      <code>${visitor}</code><button class="primary" id="switch">切换到新访客</button>`);
    $('#switch').onclick = () => { setVisitor(newVisitor()); location.assign('/'); };
  };
  document.addEventListener('click', e=>{
    if (!e.target.closest('details')) $('header details').open = false;
  });
}

export function modal(content) {
  const dialog = $('dialog');
  dialog.innerHTML = '<button class="close" aria-label="关闭">×</button>' + content;
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  if (!dialog.open) dialog.showModal();
}

let timer;
export function toast(message) {
  const element = $('.toast');
  element.textContent = message;
  element.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(()=>element.hidden=true,3600);
}

export function failed(error) {
  $('main').innerHTML = `<section class="loading">${html(error.message)} · <a href="">重新载入</a></section>`;
}
