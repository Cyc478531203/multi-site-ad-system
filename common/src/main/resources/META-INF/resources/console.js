import { $, api, init, config, categories, html, money, modal, toast, link, failed } from '/ui.js';

const roles = {admin:'系统管理员',advertiser:'广告投放商',publisher:'广告位提供者',seller:'商家'};
const states = {pending:'待审核',approved:'投放中',rejected:'已驳回',paused:'已暂停'};
const tabs = {
  admin:['广告审核','会员管理','兴趣档案','费用结算'],
  advertiser:['广告投放','费用结算'],
  publisher:['广告位收益','结算明细'],
  seller:['商品管理','广告记录']
};
let shop, data, role, tab = 0;
const button = (label,action,id='',cls='') =>
  `<button class="${cls}" data-action="${action}" data-id="${html(id)}">${label}</button>`;
function field(label,name,value='',attributes='') {
  return `<label>${label}<input name="${name}" required value="${html(value)}" ${attributes}></label>`;
}
function select(label,name,options,value) {
  return `<label>${label}<select name="${name}">${Object.entries(options).map(([key,title])=>
    `<option value="${html(key)}" ${key===value?'selected':''}>${html(title)}</option>`).join('')}</select></label>`;
}
function category(value) {
  return select('商品品类','category',Object.fromEntries(categories.map(c=>[c,c])),value);
}
function table(labels,rows) {
  return `<div class="table"><table><thead><tr>${labels.map(label=>`<th>${label}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row=>`<tr>${row.map(value=>`<td>${value}</td>`).join('')}</tr>`).join('')}</tbody></table>
    ${rows.length?'':'<p class="loading">暂无记录</p>'}</div>`;
}
function visual(item) {
  return `<div class="creative"><img alt="" src="${html(item.image)}"><div>${html(item.name || item.title)}
    <small>${html(item.category)} · #${item.id}</small></div></div>`;
}
function form(content,submit='保存') {
  return `<form>${content}<p role="alert"></p><button type="submit" class="primary">${submit}</button></form>`;
}
function handleForm(container, save) {
  const element = container.querySelector('form');
  element.onsubmit = async e=>{
    e.preventDefault();
    const submit = element.querySelector('[type=submit]');
    submit.disabled=true;
    try {
      await save(Object.fromEntries(new FormData(element)));
    } catch (err) {
      element.querySelector('[role=alert]').textContent=err.message;
    } finally { submit.disabled=false; }
  };
}
function edit(title,content,save,submit) {
  modal('<section><h2>'+title+'</h2>'+form(content,submit)+'</section>');
  handleForm($('dialog'),async values=>{
    const result = await save(values);
    $('dialog').close();
    await load();
    if (result?.key) modal('<section><h2>会员已创建</h2><p>请保存本次生成的站点接入密钥</p><code>'+html(result.key)+'</code></section>');
    else toast('操作成功');
  });
}
function login() {
  const examples = shop ? {seller:'商家'} : {admin:'管理员',shop:'广告主',news:'新闻媒体',feed:'社区媒体'};
  $('header').innerHTML='';
  $('main').innerHTML=`<div class="login"><section class="poster">
    <i class="mark"></i><h1>${shop?'栖物商店':'棱镜广告'}</h1>
    <p>${shop?'管理商品和推广素材':'多站点广告投放与结算平台'}</p>
    <div class="rings"></div></section>
    <section class="entry"><h2>${shop?'商家登录':'账号登录'}</h2>
      ${form(field('账号','username','','autocomplete="username"') +
        field('密码','password','','type="password" autocomplete="current-password"'),'登录')}
      ${config.demo ? `<div class="samples"><p>本地演示账号 · 点击填入</p>
        ${Object.entries(examples).map(([user,name])=>button(name,'fill',user)).join('')}</div>` : ''}
      <a href="${link('shop')}">返回商店 ↗</a></section></div>`;
  handleForm($('main'), async values=>{ await api('login',values); tab=0; await load(); });
}
async function load() {
  try {
    if (shop) {
      const inventory = await api('inventory');
      data = {inventory,user:{name:'栖物商店',role:'seller'}};
      if (tab===1) data.campaigns = await api('campaigns');
    } else data = await api('dashboard');
    role = data.user.role;
    $('header').innerHTML=`<div class="wrap bar"><a href="/" class="brand"><i class="mark"></i>${shop?'栖物商家':'棱镜广告'}</a>
      <div class="tools"><a href="${link('shop')}">商店 ↗</a><span>${html(data.user.name)} · ${roles[role]}</span>
      ${button('退出','logout')}</div></div>`;
    render();
  } catch (err) {
    if (err.status===401) login();
    else throw err;
  }
}
function render() {
  const name = tabs[role][tab];
  $('main').innerHTML=`<div class="wrap dashboard">
    <nav>${tabs[role].map((label,index)=>button(label,'tab',index,index===tab?'active':'')).join('')}</nav>
    <div class="heading"><h1>${name}</h1><div id="actions">${button('刷新','refresh')}</div></div>
    <div id="content"></div></div>`;
  const actions = $('#actions');
  const add = (text,action) => actions.insertAdjacentHTML('beforeend',button(text,action,'','primary'));
  let content;
  if (name==='商品管理') {
    add('＋ 新建商品','newProduct');
    content = table(['商品','单价','上架状态','操作'],data.inventory.map(p=>[
      visual(p),money(p.price),p.active?'在售':'已下架',
      button('编辑','product',p.id)+button(p.active?'下架':'上架','availability',p.id)+
        (p.active?button('创建广告','promote',p.id):'')
    ]));
  } else if (name==='会员管理') {
    add('＋ 新增会员','member');
    content = table(['会员名称','登录账号','角色','状态','操作'],data.members.map(m=>[
      html(m.name),html(m.username),roles[m.role],m.enabled?'正常':'已停用',
      button(m.enabled?'停用':'启用','memberStatus',m.username)
    ]));
  } else if (name==='兴趣档案') {
    add('＋ 添加兴趣','interest');
    content = table(['访客编号','品类','浏览次数','最近更新','操作'],data.interests.map((row,i)=>[
      '<code>'+html(row.visitor)+'</code>',html(row.category),row.views,
      new Date(row.seen_at).toLocaleString('zh-CN'),button('优先推荐','prefer',i)+button('移除','remove',i)
    ]));
  } else if (name.includes('结算') || role==='publisher') {
    if (role==='publisher') add(data.user.slot_enabled?'暂停广告位':'启用广告位','slot');
    content = report();
  } else {
    if (role==='advertiser') add('＋ 创建广告','campaign');
    content = campaigns();
  }
  $('#content').innerHTML=content;
}

function campaigns() {
  const items = [...data.campaigns].sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending'));
  return table(['广告素材','广告主','投放状态','消耗 / 预算','曝光','点击','操作'],items.map(ad=>{
    const state = ad.status==='approved' && ad.budget-ad.spent<2 ? '已用完' : states[ad.status];
    let controls = button('查看','preview',ad.id);
    if (role==='admin' && ad.status==='pending') controls += button('通过','approve',ad.id)+button('驳回','reject',ad.id);
    if (role==='advertiser' && ['approved','paused'].includes(ad.status)) {
      controls += button(ad.status==='paused'?'恢复':'暂停','toggle',ad.id);
    }
    return [visual(ad),html(ad.sponsor),`<span class="state ${ad.status}">${state}</span>`,
      money(ad.spent)+' / '+money(ad.budget),ad.impressions,ad.clicks,controls];
  }));
}

function report() {
  const totals = ['impressions','clicks','cents'].map(key=>data.summary.reduce((sum,r)=>sum+r[key],0));
  const publisher = role==='publisher';
  const amount = publisher ? totals[2] : data.campaigns.reduce((sum,c)=>sum+c.spent,0);
  const cards = [['曝光次数',totals[0]],['点击次数',totals[1]],['点击率',totals[0]?(totals[1]*100/totals[0]).toFixed(1)+'%':'—'],
    [publisher?'累计收益':'累计消耗',money(amount)]];
  const overview = `<div class="stats">${cards.map(([label,value])=>`<div>${label}<b>${value}</b></div>`).join('')}</div>`;
  const label = r => '#' + r.id + ' ' + html(r.title);
  const summary = table(['媒体','广告','曝光次数','曝光费','点击次数','点击费','结算金额'],data.summary.map(r=>[
    html(r.publisher),label(r),r.impressions,money(r.impression_cents),r.clicks,money(r.click_cents),money(r.cents)]));
  const events = table(['结算时间','媒体','广告','类型','金额'],data.events.map(r=>[
    new Date(r.occurred_at).toLocaleString('zh-CN'),html(r.publisher),label(r),r.kind==='click'?'点击':'曝光',money(r.cents)]));
  const recent = '<h2 class="sub">最近 50 笔结算</h2>' + events;
  if (publisher) return overview + (tab===0?summary:recent);

  const billed = data.campaigns.filter(c=>c.spent || c.settled_cents)
    .sort((a,b)=>Math.abs(b.difference_cents)-Math.abs(a.difference_cents));
  const different = billed.filter(c=>c.difference_cents!==0).length;
  const checks = table(['广告','广告主','累计消耗','媒体结算','差额（消耗 − 结算）','对账结果'],billed.map(c=>[
    label(c),html(c.sponsor),money(c.spent),money(c.settled_cents),money(c.difference_cents),
    c.difference_cents===0?'<span class="state approved">一致</span>':'<span class="state rejected">待核对</span>'
  ]));
  const result = different ? different+' 条待核对' : (billed.length?'全部一致':'暂无结算');
  return overview + `<details class="reconcile" ${different?'open':''}>
    <summary>广告对账 · ${billed.length} 条广告 · ${result}</summary>${checks}</details>` +
    '<h2 class="sub">分媒体结算</h2>' + summary + recent;
}

function productForm(p={}) {
  edit(p.id?'编辑商品':'新建商品',
    field('商品名称','name',p.name,'maxlength="60"') + category(p.category) +
    field('售价（元）','price',p.price?p.price/100:'','type="number" min="0.01" step="0.01"') +
    field('图片地址','image',p.image,'maxlength="1500" placeholder="https://…"') +
    field('商品描述','description',p.description,'maxlength="400"'),
    values=>api('products',{...values,id:p.id,price:Math.round(Number(values.price)*100)}));
}
function campaignForm(p) {
  const productFields = p ? '' : category() + field('落地页网址','landing','','type="url"');
  const image = p ? new URL(p.image,location.origin).href : '';
  edit('创建广告',field('广告标题','title',p?.name,'maxlength="70"') + productFields +
    field('素材图片网址','image',image,'type="url"') +
    field('预算（元）','budget',100,'type="number" min="0.02" step="0.01"'),
    async values=>{
      await api('campaigns',{...values,product:p?.id,budget:Math.round(Number(values.budget)*100)});
      if (shop) tab=1;
    },'提交审核');
}
async function handle(action,key) {
  const id = Number(key);
  const item = data?.inventory?.find(p=>p.id===id);
  const ad = data?.campaigns?.find(a=>a.id===id);
  switch(action) {
    case 'fill':
      $('input[name=username]').value=key;
      $('input[name=password]').value='Prism2026!';
      return;
    case 'logout': await api('logout',{}); return login();
    case 'tab': tab=id; break;
    case 'newProduct': return productForm();
    case 'product': return productForm(item);
    case 'availability':
      if (item.active && !confirm('下架该商品并停止关联广告？')) return;
      await api('availability',{id}); break;
    case 'promote': return campaignForm(item);
    case 'campaign': return campaignForm();
    case 'preview':
      return modal(`<section><h2>${html(ad.title)}</h2><img src="${html(ad.image)}" alt="广告素材">
        <p>${ad.category} · 预算 ${money(ad.budget)} · ${states[ad.status]}</p>
        ${ad.reason?'<p>原因 · '+html(ad.reason)+'</p>':''}
        <a class="primary" href="${html(ad.landing)}" target="_blank" rel="noopener noreferrer">打开落地页 ↗</a></section>`);
    case 'approve': await api('review',{id,status:'approved'}); break;
    case 'reject': return edit('驳回广告',field('驳回原因','reason','','maxlength="180"'),
      values=>api('review',{...values,id,status:'rejected'}),'确认驳回');
    case 'toggle': await api('toggle',{id}); break;
    case 'slot':
      await api('slot',{enabled:!data.user.slot_enabled});
      break;
    case 'memberStatus': {
      const member = data.members.find(m=>m.username===key);
      await api('member-status',{username:key,enabled:!member.enabled});
      break;
    }
    case 'member': return edit('新增会员',field('会员名称','name') +
      field('账号（小写字母开头）','username','','pattern="[a-z][a-z0-9_]{2,31}"') +
      select('会员角色','role',{advertiser:roles.advertiser,publisher:roles.publisher}) +
      field('初始密码（至少 12 位）','password','','type="password" minlength="12" autocomplete="new-password"'),
      values=>api('members',values));
    case 'interest': return edit('添加兴趣',field('访客编号','visitor','','pattern="[a-f0-9]{32}"')+category(),
      values=>api('interest',{...values,action:'prefer'}));
    case 'prefer': case 'remove': {
      const {visitor,category} = data.interests[id];
      await api('interest',{visitor,category,action}); break;
    }
  }
  await load();
}
document.addEventListener('click',async e=>{
  const btn=e.target.closest('button[data-action]');
  if (!btn) return;
  btn.disabled=true;
  try { await handle(btn.dataset.action,btn.dataset.id); }
  catch (err) { if(err.status===401) login(); else toast(err.message); }
  finally { btn.disabled=false; }
});
async function start() {
  await init();
  shop = config.site==='shop';
  await load();
}
start().catch(failed);
