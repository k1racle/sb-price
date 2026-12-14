// Собирает public/index.html из исходного HTML-шаблона:
// данные (цены/категории/картинки) заменяются загрузкой с сервера,
// в документ заказа добавляется кнопка отправки менеджеру.
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'SARKISIAN — commercial offer (2).html');
const OUT = path.join(__dirname, '..', 'public', 'index.html');

let html = fs.readFileSync(SRC, 'utf8');

function replaceSpan(startMarker, endMarker, replacement, includeEnd = true) {
  const start = html.indexOf(startMarker);
  if (start < 0) throw new Error('marker not found: ' + startMarker.slice(0, 40));
  let end = html.indexOf(endMarker, start);
  if (end < 0) throw new Error('end marker not found: ' + endMarker.slice(0, 40));
  if (includeEnd) end += endMarker.length;
  html = html.slice(0, start) + replacement + html.slice(end);
}

function replaceOnce(oldStr, newStr) {
  const i = html.indexOf(oldStr);
  if (i < 0) throw new Error('not found: ' + oldStr.slice(0, 60));
  html = html.slice(0, i) + newStr + html.slice(i + oldStr.length);
}

// 1. Константы цен -> загрузка с сервера
replaceSpan(
  '/* ===== ДАННЫЕ',
  "const LOCALE={en:'en-US',ru:'ru-RU'};",
  `/* ===== ДАННЫЕ загружаются с сервера: GET /api/catalog ===== */
let P={},RATE={USD:80,EUR:90},TIER_PCT=[15,25,35,40],TIER_FROM={USD:[],EUR:[]};
const LOCALE={en:'en-US',ru:'ru-RU'};
const round2=v=>Math.round(v*100+1e-6)/100;
function buildPricing(d){
 TIER_PCT=d.tierPct;TIER_FROM=d.tierFrom;P={};
 for(const c of d.categories)for(const it of c.items){
  P[it.id]=['USD','EUR','RUB'].map(cu=>{const b=cu==='USD'?it.priceUsd:cu==='EUR'?it.priceEur:it.priceRub;
   return [round2(b),...TIER_PCT.map(p=>round2(b*(1-p/100)))]});
 }
}`
);

// 2. CATS -> пустой массив, заполняется с сервера
replaceSpan('const CATS=', '\n];', 'let CATS=[];');

// 3. IMG -> статичные картинки + категории с сервера
replaceSpan('const IMG=', '};', "const IMG={hero:'/uploads/hero.jpg',tex:'/uploads/tex.jpg'};");

// 4. Загрузчик каталога + состояние заказа + переводы кнопки отправки
replaceOnce(
  "let lang='en',cur='USD',cart={};",
  `let lang='en',cur='USD',cart={},lastOrder=null,catalogPromise=null;
T.en.send='Send to manager';T.ru.send='Отправить менеджеру';
T.en.sending='Sending…';T.ru.sending='Отправляем…';
function loadCatalog(){
 if(!catalogPromise)catalogPromise=fetch('/api/catalog').then(r=>r.json()).then(d=>{
  buildPricing(d);
  CATS=d.categories.map(c=>({id:c.slug,t:c.title,d:c.desc,items:c.items.map(it=>[it.name.en,it.name.ru,it.priceRub,it.id,it.isNew?1:0,it.article||'',it.color||'',it.image||'',it.priceUsd,it.priceEur])}));
  for(const c of d.categories)if(c.image)IMG[c.slug]=c.image;
 });
 return catalogPromise;
}
async function sendOrder(btn){
 if(!lastOrder)return;
 btn.disabled=true;btn.textContent=tr('sending');
 const items=calc().lines.map(l=>({id:l.iid,qty:l.q}));
 try{
  const r=await fetch('/api/order',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({lang,currency:cur,contact:lastOrder.contact,items})});
  const d=await r.json();
  if(!d.ok)throw new Error(d.error||'error');
  const res=Object.values(d.results||{});
  if(!res.some(x=>x.ok))throw new Error(res.map(x=>x.error).join('; ')||'send failed');
  btn.textContent=tr('sent');
  btn.style.background='var(--blue)';btn.style.color='#111';btn.style.borderColor='var(--blue)';
  return;
 }catch(e){alert(e.message)}
 btn.disabled=false;btn.textContent=tr('send');
}
loadCatalog();`
);

// 5. Блок «Новинка»: контент вправо; позиция — товар с флагом NEW из каталога
replaceOnce(
  'padding:clamp(20px,4vw,48px) 14px 34px;text-align:center}',
  'padding:clamp(20px,4vw,48px) clamp(16px,5vw,64px) 34px 14px;text-align:right}'
);
replaceOnce(
  ` const m=CATS.find(c=>c.id==='mousse');
 $('#feat').style.backgroundImage=\`url(\${IMG.tex})\`;
 $('#feat').innerHTML=\`<h2 class="h2">\${tr('newH')}</h2><div class="cover"><img src="\${IMG.mousse}" alt=""></div><p class="fc">\${m.t[lang]} · \${money(unit(780))}</p><button class="addp" data-d="1" data-k="mousse0">+ \${tr('add')}</button>\`;`,
  ` let feats=[];
 CATS.forEach(c=>c.items.forEach((it,i)=>{if(it[4])feats.push({c,i})}));
 if(!feats.length)feats.push({c:CATS[0],i:0});
 $('#feat').style.backgroundImage=\`url(\${IMG.tex})\`;
 window._featN=0;
 window._renderFeat=n=>{window._featN=n;const f=feats[n%feats.length],m=f.c,fit=m.items[f.i];
  const im=$('#feat .cover img');im.style.opacity=0;
  setTimeout(()=>{im.src=fit[7]||IMG[m.id];im.style.opacity=1},250);
  $('#feat .fc').textContent=\`\${fit[lang==='ru'?1:0]} · \${money(unit(fit[3]))}\`;
  $('#feat .fstep').querySelectorAll('button').forEach(b=>b.dataset.k=m.id+f.i);
  const fq=$('#feat .fq');fq.dataset.q=m.id+f.i;fq.value=cart[m.id+f.i]||0;
  document.querySelectorAll('#feat .fdot').forEach((d,x)=>d.classList.toggle('on',x===n%feats.length));};
 $('#feat').innerHTML=\`<h2 class="h2">\${tr('newH')}</h2><div class="cover"><img alt="" style="transition:opacity .25s"></div><p class="fc"></p><div class="step fstep"><button data-d="-1" aria-label="−">−</button><input class="qin fq" value="0" inputmode="numeric" autocomplete="off"><button data-d="1" aria-label="+">+</button></div>\`+
 (feats.length>1?\`<div class="fdots">\${feats.map((_,x)=>\`<button class="fdot\${x?'':' on'}" data-fn="\${x}" aria-label="new \${x+1}"></button>\`).join('')}</div>\`:'');
 window._renderFeat(0);
 clearInterval(window._featT);
 if(feats.length>1)window._featT=setInterval(()=>window._renderFeat(window._featN+1),4500);`
);

// 6. flat(): id товара из БД + артикул
replaceOnce(
  '({key:c.id+i,name:nm(it),rub:it[2],p:unit(it[2])})',
  "({key:c.id+i,iid:it[3],name:nm(it),art:it[5]||'',rub:it[2],p:unit(it[2])})"
);

// 7. build() после выбора валюты — только когда каталог загружен
replaceOnce(
  "else if(t.dataset.cur){cur=t.dataset.cur;$('#g2').hidden=true;$('#app').hidden=false;build();scrollTo(0,0)}",
  "else if(t.dataset.cur){cur=t.dataset.cur;$('#g2').hidden=true;loadCatalog().then(()=>{$('#app').hidden=false;build();scrollTo(0,0)})}"
);

// 8. renderDoc: сохранить контакты для отправки
replaceOnce(
  'const {text,c,v}=docText();',
  `const {text,c,v}=docText();
 lastOrder={contact:{name:v('name'),company:v('company'),email:v('email'),phone:v('phone'),country:v('country'),comment:v('comment')}};`
);

// 9. Кнопки документа заказа: «Отправить менеджеру» с иконками; копирование и скачивание убраны
const ICO = {
  send: '<svg viewBox="0 0 24 24" width="15" height="15" style="vertical-align:-2px;margin-right:7px" fill="currentColor"><path d="M2.7 21.3 23 12 2.7 2.7 2 10l14 2-14 2z"/></svg>',
  dl: '<svg viewBox="0 0 24 24" width="15" height="15" style="vertical-align:-2px;margin-right:7px" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v11m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
  print: '<svg viewBox="0 0 24 24" width="15" height="15" style="vertical-align:-2px;margin-right:7px" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="15" height="15" style="vertical-align:-2px;margin-right:7px" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5m6-6-6 6 6 6"/></svg>',
};
replaceOnce(
  '<div class="acts"><button class="btn" id="cp">${tr(\'copy\')}</button><button class="btn alt" id="dl">${tr(\'dl\')}</button><button class="btn alt" id="pr">${tr(\'print\')}</button><button class="btn alt" id="bk">${tr(\'back\')}</button></div>',
  `<div class="acts"><button class="btn" id="send">${ICO.send}\${tr('send')}</button><button class="btn alt" id="dl">${ICO.dl}\${tr('dl')}</button><button class="btn alt" id="pr">${ICO.print}\${tr('print')}</button><button class="btn alt" id="bk">${ICO.back}\${tr('back')}</button></div>`
);
// 10g. Минимальная сумма по категориям: проверка перед формированием документа
replaceOnce(
  "else if(t.id==='mk'){const v=id=>$('#f_'+id).value.trim();if(!v('name')||!(v('email')||v('phone'))){alert(tr('req'));return}renderDoc()}",
  `else if(t.id==='mk'){const v=id=>$('#f_'+id).value.trim();
  if(!v('name')||!(v('email')||v('phone'))){alert(tr('req'));return}
  const bad=catMinViol();const bv=bursViol(calc());if(bv)bad.push(bv);
  if(bad.length){alert(bad.join('\\n'));return}
  renderDoc()}`
);

// 10. Обработчик кнопки отправки
replaceOnce(
  "else if(t.id==='bk')renderCart();",
  "else if(t.id==='bk')renderCart();\n else if(t.id==='send')sendOrder(t);"
);
// 10f. Точки карусели новинок
replaceOnce(
  "else if(t.id==='send')sendOrder(t);",
  "else if(t.id==='send')sendOrder(t);\n else if(t.dataset.fn!==undefined&&window._renderFeat){window._renderFeat(+t.dataset.fn)}"
);

// 10a. Скачивание PDF заказа
replaceOnce(
  "else if(t.id==='dl'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([$('#sheet').dataset.text],{type:'text/plain'}));a.download='SARKISIAN-order.txt';a.click()}",
  "else if(t.id==='dl')downloadPdf(t);"
);
replaceOnce(
  'async function sendOrder(btn){',
  `async function downloadPdf(btn){
 if(!lastOrder)return;
 btn.disabled=true;
 try{
  const items=calc().lines.map(l=>({id:l.iid,qty:l.q}));
  const r=await fetch('/api/order-pdf',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({lang,currency:cur,contact:lastOrder.contact,items})});
  if(!r.ok)throw new Error('HTTP '+r.status);
  const b=await r.blob();
  const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='SARKISIAN-order.pdf';a.click();
 }catch(e){alert(e.message)}
 btn.disabled=false;
}
async function sendOrder(btn){`
);
replaceOnce(
  'async function downloadPdf(btn){',
  `function catMinViol(){
 const sums={};calc().lines.forEach(l=>{sums[l.cat]=(sums[l.cat]||0)+l.p*l.q});
 const bad=[];CATS.forEach(c=>{const s=sums[c.id];if(c.minSum>0&&s>0&&s<c.minSum)bad.push(tr('minof')+' «'+c.t[lang]+'»: '+money(c.minSum)+' ('+tr('have')+' '+money(Math.round(s*100)/100)+')')});
 return bad;
}
function bursViol(c){
 if(!BURS.max||!BURS.from||!c.sub||c.pct<BURS.from)return null;
 let bs=0;c.lines.forEach(l=>{const cat=CATS.find(x=>x.id===l.cat);if(cat&&cat.isBurs)bs+=l.p*l.q});
 const cur=Math.round(bs/c.sub*1000)/10;
 if(cur>BURS.max)return tr('bursBlock').split('{p}').join(BURS.max).split('{n}').join(cur);
 return null;
}
async function downloadPdf(btn){`
);

// 10e. Плитки и картинки категорий: без белого фона, без обрезки фото, название под фото
replaceOnce(
  '.tile{position:relative;display:block;aspect-ratio:4/5;background:#fff;border-radius:6px;overflow:hidden}',
  '.tile{position:relative;display:flex;flex-direction:column;border-radius:6px;overflow:hidden}'
);
replaceOnce(
  '.tile img{width:100%;height:100%;object-fit:contain;padding:14px 14px 84px}',
  '.tile img{width:100%;height:auto;display:block;object-fit:contain}'
);
replaceOnce(
  '.cimg{background:#fff;border-radius:4px;padding:10px}',
  '.cimg{border-radius:6px;overflow:hidden}'
);
replaceOnce(
  '.cimg img{display:block;width:100%;max-height:420px;object-fit:contain}',
  '.cimg img{display:block;width:100%;height:auto}'
);
replaceOnce(
  '.cover{width:min(340px,72%);margin:-10px auto 0;background:#fff;padding:12px;box-shadow:0 24px 60px rgba(0,0,0,.6)}',
  '.cover{width:min(280px,60%);margin:10px 0 0 auto;border-radius:6px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.6)}'
);

// 10d. Hero: кадрирование нового вертикального фото (выше), надпись во всю ширину
replaceOnce(
  '.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:60% 30%}',
  '.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 12%}'
);
replaceOnce(
  '.hero .wm{position:relative;z-index:1;font-size:min(10.6vw,138px);padding:0 clamp(8px,1.6vw,22px) clamp(10px,2vw,26px);width:100%;text-align:center}',
  '.hero .wm{position:relative;z-index:1;font-size:min(16vw,210px);letter-spacing:-.01em;padding:0 2px 8px;width:100%;text-align:center}'
);

// 10c. Шапка hero: без переключателей, логотипа-точки и кнопки «Заказ»
replaceOnce(
  '<img id="heroimg" alt=""><div class="dot">S</div>',
  '<img id="heroimg" alt="">'
);
replaceOnce(
  '<div class="chips"><button class="chip" id="c1" data-act="reset"></button><button class="chip br" id="c2" data-act="reset"></button><button class="chip bl" id="c3" data-act="open"></button></div>',
  ''
);
replaceOnce(
  "$('#c1').textContent=lang==='ru'?'Русский':'English';$('#c2').textContent=cur;",
  ''
);
replaceOnce(
  "$('#bar').hidden=false;$('#c3').textContent=tr('order')+(c.n?' · '+c.n:'');renderBar(c);",
  "$('#bar').hidden=false;renderBar(c);"
);

// 10b. Плитки категорий: без серой плашки, чёрное название поверх низа изображения
replaceOnce(
  '<span class="cap"><b>${c.t[lang]}</b><i>${c.items.length} ${tr(\'pos\')} · ${tr(\'from\')} ${money(Math.min(...c.items.map(it=>unit(it[2]))))}</i></span>',
  '<span class="cap"><b>${c.t[lang]}</b></span>'
);
replaceOnce(
  '.cap{position:absolute;left:8px;right:8px;bottom:8px;background:rgba(40,40,40,.6);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);color:#fff;border-radius:4px;padding:10px 12px;font-size:14px;line-height:1.3}',
  '.cap{position:static;color:#f4f4f4;padding:12px 8px 6px;font-size:16px;font-weight:600;line-height:1.25;text-align:center}'
);

// 10h. Предупреждения в корзине (мин. суммы + доля фрез)
replaceOnce(
  '</table>\n <div class="form">',
  '</table>${(()=>{const w=catMinViol();const bv=bursViol(calc());if(bv)w.push(bv);return w.length?`<div class="note" style="color:#c0392b;font-weight:600">${w.join(\'<br>\')}</div>`:\'\'})()}<div class="form">'
);

// 10i. Пометка про фрезы в градациях
replaceOnce(
  "$('#tiers').innerHTML=TIER_FROM[cur].map((v,i)=>`<div><b>−${TIER_PCT[i]}%</b><span>${tr('from')} ${money(v)}</span></div>`).join('');",
  "$('#tiers').innerHTML=TIER_FROM[cur].map((v,i)=>`<div><b>−${TIER_PCT[i]}%</b><span>${tr('from')} ${money(v)}</span>${BURS.from>0&&TIER_PCT[i]>=BURS.from?`<i class='bnote'>${tr('bursNote').split('{p}').join(BURS.max)}</i>`:''}</div>`).join('');"
);

// 11. Валюта RUB: кнопка в гейте + цены по id товара (без курсов)
replaceOnce(
  '<button class="big" data-cur="EUR">EUR · €</button>',
  '<button class="big" data-cur="EUR">EUR · €</button>\n    <button class="big" data-cur="RUB">RUB · ₽</button>'
);
replaceOnce(
  "const ci=()=>cur==='USD'?0:1,pk=(rub,k)=>P[rub][ci()][k+1],unit=rub=>pk(rub,-1);",
  "const ci=()=>({USD:0,EUR:1,RUB:2})[cur],pk=(id,k)=>P[id][ci()][k+1],unit=id=>pk(id,-1);"
);
replaceOnce('p:unit(it[2])', 'p:unit(it[3])');
replaceOnce('({key:c.id+i,iid:it[3],', '({key:c.id+i,cat:c.id,iid:it[3],');
replaceOnce(
  "({id:c.slug,t:c.title,d:c.desc,items:",
  "({id:c.slug,t:c.title,d:c.desc,minSum:c.minSum||0,isBurs:!!c.isBurs,items:"
);
replaceOnce('s+pk(l.rub,k)*l.q', 's+pk(l.iid,k)*l.q');
replaceOnce('data-p="${it[2]}"', 'data-p="${it[3]}"');

// 12. Шрифты: Mont (текст) + заголовки Intro/Mont
replaceOnce(
  ':root{color-scheme:dark',
  `@font-face{font-family:Mont;src:url(/fonts/Mont-ExtraLightDEMO.otf) format('opentype');font-weight:100 500;unicode-range:U+0000-0024,U+0026-10FFFF}
@font-face{font-family:Mont;src:url(/fonts/Mont-HeavyDEMO.otf) format('opentype');font-weight:600 900;unicode-range:U+0000-0024,U+0026-10FFFF}
/* Купленный Intro: положите файлы в public/fonts и раскомментируйте
@font-face{font-family:Intro;src:url(/fonts/Intro-Bold.woff2);font-weight:700}
@font-face{font-family:Intro;src:url(/fonts/Intro-Black.woff2);font-weight:800 900}
*/
:root{color-scheme:dark`
);
replaceOnce(
  'font:400 16px/1.55 Inter,system-ui,Arial,sans-serif',
  'font:400 16px/1.55 Inter,system-ui,Arial,sans-serif'
);
replaceOnce(
  '.h2{font-weight:800;',
  ".h2{font-family:Intro,Inter,system-ui,sans-serif;font-weight:800;"
);
replaceOnce(
  '.wm{font-family:Unbounded,Inter,sans-serif;',
  '.wm{font-family:Mont,Unbounded,Inter,sans-serif;'
);
replaceOnce(
  '.logo{font-weight:400;',
  '.logo{font-family:Mont,Unbounded,Inter,sans-serif;font-weight:400;'
);

// 13. Виджет подписки: CSS
replaceOnce(
  '@media print{body{background:#fff}',
  `#subw{position:fixed;left:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:30}
#subbtn{position:relative;width:52px;height:52px;border-radius:50%;border:0;background:var(--blue);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(0,0,0,.5);transition:transform .15s}
#subbtn:hover{transform:scale(1.07)}
#subbtn svg{width:24px;height:24px}
#subbtn:after{content:"";position:absolute;top:2px;right:2px;width:10px;height:10px;border-radius:50%;background:#f4f4f4;animation:subpulse 2s infinite}
@keyframes subpulse{0%,100%{opacity:1}50%{opacity:.3}}
#subpop{position:absolute;left:0;bottom:64px;width:340px;max-width:calc(100vw - 32px);background:#121212;border:1px solid #2e2e30;border-radius:20px;padding:26px 24px;box-shadow:0 16px 48px rgba(0,0,0,.6);color:#f4f4f4}
#subpop h3{margin:0 0 8px;font-family:Intro,Inter,system-ui,sans-serif;font-weight:800;font-size:clamp(26px,8vw,34px);letter-spacing:-.02em;line-height:.95;text-transform:uppercase}
#subpop p{margin:0 0 18px;font-size:14px;color:#c9c9cc}
#subpop .x{position:absolute;top:8px;right:10px;background:none;border:0;color:#9b9b9d;font-size:22px;padding:4px;line-height:1}
.subrow{display:flex;gap:10px}
#subem{flex:1;min-width:0;background:none;border:1.5px solid #f4f4f4;border-radius:999px;padding:12px 18px;color:#f4f4f4;font:inherit;font-size:14px}
#subem::placeholder{color:#9b9b9d}
#subem:focus{outline:2px solid #a4c8f4;outline-offset:1px}
#subgo{background:#f4f4f4;color:#121212;border:0;border-radius:999px;padding:12px 22px;font-weight:600;font-size:14px;white-space:nowrap}
.submsg{font-size:13px;min-height:18px;margin-top:8px}
.submsg.ok{color:#81c995}.submsg.err{color:#f28b82}
#subsoc{margin-top:16px;border-top:1px solid #2e2e30;padding-top:16px}
#subsocl{font-size:12px;color:#9b9b9d;display:block;margin-bottom:12px}
#subsocicons{display:flex;gap:12px;flex-wrap:wrap}
.soc{width:54px;height:54px;border-radius:50%;background:#f4f4f4;display:flex;align-items:center;justify-content:center;transition:transform .15s}
.soc:hover{transform:translateY(-2px)}
.soc svg{width:24px;height:24px}
.nmcell{display:flex;align-items:center;gap:10px;min-width:0}
.sw{display:inline-block;width:24px;height:24px;border-radius:50%;flex:none;border:1px solid rgba(0,0,0,.18);object-fit:cover}
.bp{display:flex;justify-content:space-between;align-items:baseline;font-weight:800;font-size:22px;color:#111;letter-spacing:-.02em}
.bp em{display:none}
#bw .sc{height:6px;background:rgba(255,255,255,.55);border-radius:99px;overflow:hidden;margin:10px 0 14px!important}
#bw .sc i{display:block;height:100%;background:#111;border-radius:99px}
#bw .bm{background:#f4f4f4;border-radius:999px;padding:12px 18px;text-align:center;font-weight:600;color:#111;font-size:14px;margin-top:8px!important}
.bm b{font-weight:800}
.fdots{display:flex;gap:8px;justify-content:flex-end;margin-top:16px;padding-right:2px}
.fdot{width:10px;height:10px;border-radius:50%;border:0;padding:0;background:rgba(255,255,255,.4);cursor:pointer}
.fdot.on{background:#fff}
.foot .wm{font-family:Mont,Unbounded,Inter,sans-serif}
.bnote{display:block;font-size:11px;font-style:normal;font-weight:600;opacity:.75;margin-top:3px;line-height:1.25}
.fstep{margin:16px 0 0 auto;width:150px}
.fstep button{width:38px}
.feat .step button:hover{background:#fff}
@media(max-width:760px){#subw{bottom:16px}}
@media print{body{background:#fff}`
);

// 14. Виджет подписки: HTML (после панели корзины)
replaceOnce(
  '<div class="bar" id="bar"><div class="bw" id="bw"></div><button class="btn" id="open"></button></div>',
  `<div class="bar" id="bar"><div class="bw" id="bw"></div><button class="btn" id="open"></button></div>

<div id="subw">
 <button id="subbtn" aria-label="Subscribe"><svg viewBox="0 0 24 24"><rect x="3.5" y="5.5" width="17" height="13" rx="2" fill="none" stroke="#111" stroke-width="1.8"/><path d="M4.5 7.5 12 13l7.5-5.5" fill="none" stroke="#111" stroke-width="1.8"/></svg></button>
 <div id="subpop" hidden>
  <button class="x" id="subcl" aria-label="Close">×</button>
  <h3 id="subt"></h3>
  <p id="subn"></p>
  <div class="subrow"><input id="subem" type="email"><button id="subgo"></button></div>
  <div class="submsg" id="submsg"></div>
  <div id="subsoc"><span id="subsocl"></span><div id="subsocicons"></div></div>
 </div>
</div>`
);

// 15. Виджет подписки: переводы + JS
replaceOnce(
  "T.en.send='Send to manager';T.ru.send='Отправить менеджеру';",
  `T.en.send='Send to manager';T.ru.send='Отправить менеджеру';
T.en.sent='Sent!';T.ru.sent='Отправлено!';
T.en.dl='Download PDF';T.ru.dl='Скачать PDF';
T.en.print='Print';T.ru.print='Печать';
T.en.subT='Stay in touch';T.ru.subT='Будьте в курсе';
T.en.subN='New products and wholesale offers – first in the box';T.ru.subN='Новинки и оптовые предложения — первыми в вашей почте.';
T.ru.country='Город';
T.ru.sub='от мастера — мастерам';T.en.sub='from master to masters';
T.en.minof='Minimum order for';T.ru.minof='Минимальная сумма заказа';
T.en.have='currently';T.ru.have='сейчас';
T.en.bursNote='burs — no more than {p}% of the order total';T.ru.bursNote='фрезы — не более {p}% от суммы заказа';
T.en.bursBlock='Burs must be no more than {p}% of the order total (now {n}%). Remove some burs or add other products.';T.ru.bursBlock='Фрезы должны быть не более {p}% от суммы заказа (сейчас {n}%). Уберите часть фрез или добавьте другие товары.';
T.en.subEmail='Your email';T.ru.subEmail='Ваш email';
T.en.subBtn='Subscribe';T.ru.subBtn='Подписаться';
T.en.subOk='You are subscribed!';T.ru.subOk='Вы подписаны!';
T.en.subErr='Enter a valid email';T.ru.subErr='Введите корректный email';
T.en.subSoc='We are on social media';T.ru.subSoc='Мы в соцсетях';`
);

replaceOnce(
  'for(const c of d.categories)if(c.image)IMG[c.slug]=c.image;',
  `for(const c of d.categories)if(c.image)IMG[c.slug]=c.image;
  SOCIAL=d.social||{};
  if(d.burs)BURS={max:Number(d.burs.max)||0,from:Number(d.burs.from)||0};
  if(d.texts)for(const k in d.texts){if(!d.texts[k])continue;const v=k==='about'?d.texts[k].split(RegExp('\\n\\s*\\n')):d.texts[k];T.en[k]=v;T.ru[k]=v}
  const langs=d.langs||['en','ru'],curs=d.currencies||['USD','EUR','RUB'];
  $('#langs').innerHTML=langs.map(l=>'<button class="big" data-lang="'+l+'">'+(l==='ru'?'Русский':'English')+'</button>').join('');
  $('#curs').innerHTML=curs.map(c=>'<button class="big" data-cur="'+c+'">'+({USD:'USD · $',EUR:'EUR · €',RUB:'RUB · ₽'}[c])+'</button>').join('');
  if(langs.length===1){
   lang=langs[0];$('#g1').hidden=true;
   if(curs.length===1){cur=curs[0];$('#g2').hidden=true;$('#app').hidden=false;build();scrollTo(0,0)}
   else{$('#g2t').textContent=tr('cur');document.querySelectorAll('.gsub').forEach(e=>e.textContent=tr('sub'));$('#g2').hidden=false}
  }`
);

replaceOnce(
  "let lang='en',cur='USD',cart={},lastOrder=null,catalogPromise=null;",
  `let lang='en',cur='USD',cart={},lastOrder=null,catalogPromise=null,SOCIAL={},BURS={max:0,from:0};
const SUB_ICONS={
 telegram:{c:'#229ED9',svg:'<svg viewBox="0 0 24 24"><path fill="#111" d="M21.9 4.7 18.9 19c-.2 1-.8 1.3-1.6.8l-4.6-3.4-2.2 2.1c-.3.3-.5.5-1 .5l.4-4.6 8.4-7.6c.4-.3-.1-.5-.6-.2L7.1 13.3l-4.4-1.4c-1-.3-1-1 .2-1.4l17.5-6.7c.8-.3 1.5.2 1.5.9z"/></svg>'},
 facebook:{c:'#1877F2',svg:'<svg viewBox="0 0 24 24"><path fill="#111" d="M13.5 21v-7.2h2.5l.4-3h-2.9V8.9c0-.9.3-1.5 1.6-1.5h1.4V4.7c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H8v3h2.3V21h3.2z"/></svg>'},
 whatsapp:{c:'#25D366',svg:'<svg viewBox="0 0 24 24"><path fill="#111" d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.3-1.1A8.5 8.5 0 1 0 12 3.5zm4.6 11.9c-.2.6-1.1 1.1-1.6 1.2-.4 0-1 .1-1.6-.1-2.7-.9-4.6-2.8-5.5-4.7-.5-1-.6-1.9-.3-2.5.2-.4.8-.9 1.1-.9h.5c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.5.7c-.1.2-.2.4 0 .6.4.7 1.5 1.9 2.6 2.4.2.1.4.1.6-.1l.7-.8c.2-.2.4-.2.6-.1l1.9.9c.2.1.4.2.4.4 0 .1 0 .3-.1.5z"/></svg>'},
 vk:{c:'#0077FF',svg:'<svg viewBox="0 0 24 24"><path fill="#111" d="m9.489.004.729-.003h3.564l.73.003.914.01.433.007.418.011.403.014.388.016.374.021.36.025.345.03.333.033c1.74.196 2.933.616 3.833 1.516.9.9 1.32 2.092 1.516 3.833l.034.333.029.346.025.36.02.373.025.588.012.41.013.644.009.915.004.98-.001 3.313-.003.73-.01.914-.007.433-.011.418-.014.403-.016.388-.021.374-.025.36-.03.345-.033.333c-.196 1.74-.616 2.933-1.516 3.833-.9.9-2.092 1.32-3.833 1.516l-.333.034-.346.029-.36.025-.373.02-.588.025-.41.012-.644.013-.915.009-.98.004-3.313-.001-.73-.003-.914-.01-.433-.007-.418-.011-.403-.014-.388-.016-.374-.021-.36-.025-.345-.03-.333-.033c-1.74-.196-2.933-.616-3.833-1.516-.9-.9-1.32-2.092-1.516-3.833l-.034-.333-.029-.346-.025-.36-.02-.373-.025-.588-.012-.41-.013-.644-.009-.915-.004-.98.001-3.313.003-.73.01-.914.007-.433.011-.418.014-.403.016-.388.021-.374.025-.36.03-.345.033-.333c.196-1.74.616-2.933 1.516-3.833.9-.9 2.092-1.32 3.833-1.516l.333-.034.346-.029.36-.025.373-.02.588-.025.41-.012.644-.013.915-.009ZM6.79 7.3H4.05c.13 6.24 3.25 9.99 8.72 9.99h.31v-3.57c2.01.2 3.53 1.67 4.14 3.57h2.84c-.78-2.84-2.83-4.41-4.11-5.01 1.28-.74 3.08-2.54 3.51-4.98h-2.58c-.56 1.98-2.22 3.78-3.8 3.95V7.3H10.5v6.92c-1.6-.4-3.62-2.34-3.71-6.92Z"/></svg>'},
 instagram:{c:'#C13584',svg:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4.5" fill="none" stroke="#111" stroke-width="1.8"/><circle cx="12" cy="12" r="3.5" fill="none" stroke="#111" stroke-width="1.8"/><circle cx="16.7" cy="7.3" r="1.1" fill="#111"/></svg>'}
};
function subTexts(){
 $('#subt').textContent=tr('subT');$('#subn').textContent=tr('subN');
 $('#subem').placeholder=tr('subEmail');$('#subgo').textContent=tr('subBtn');
 $('#subsocl').textContent=tr('subSoc');
}
function renderSubSoc(){
 const el=$('#subsocicons');
 el.innerHTML=Object.keys(SUB_ICONS).filter(k=>SOCIAL[k]).map(k=>'<a href="'+SOCIAL[k]+'" target="_blank" rel="noopener" class="soc" title="'+k+'">'+SUB_ICONS[k].svg+'</a>').join('');
 $('#subsoc').style.display=el.innerHTML?'':'none';
}
const colorSw=v=>/^(#|rgb|hsl)/i.test(v)?'<span class="sw" style="background:'+v+'"></span>':((v.startsWith('http')||v.startsWith('/'))?'<img class="sw" src="'+v+'" alt="">':'');`
);

// 16. Виджет: тексты при смене языка + обработчики
replaceOnce(
  '<div class="choices">\n    <button class="big" data-lang="en">English</button>\n    <button class="big" data-lang="ru">Русский</button>\n  </div>',
  '<div class="choices" id="langs"><button class="big" data-lang="en">English</button><button class="big" data-lang="ru">Русский</button></div>'
);
replaceOnce(
  '<div class="choices">\n    <button class="big" data-cur="USD">USD · $</button>\n    <button class="big" data-cur="EUR">EUR · €</button>\n    <button class="big" data-cur="RUB">RUB · ₽</button>\n  </div>',
  '<div class="choices" id="curs"><button class="big" data-cur="USD">USD · $</button><button class="big" data-cur="EUR">EUR · €</button><button class="big" data-cur="RUB">RUB · ₽</button></div>'
);
replaceOnce(
  "$('#open').textContent=tr('review');",
  "$('#open').textContent=tr('review');\n subTexts();"
);

replaceOnce(
  "document.addEventListener('keydown',e=>{if(e.key==='Escape')closeM()});",
  `document.addEventListener('keydown',e=>{if(e.key==='Escape')closeM()});
$('#subbtn').onclick=()=>{const p=$('#subpop');p.hidden=!p.hidden;if(!p.hidden){subTexts();renderSubSoc()}};
$('#subcl').onclick=()=>{$('#subpop').hidden=true};
document.addEventListener('click',e=>{const p=$('#subpop');if(!p.hidden&&!e.target.closest('#subw'))p.hidden=true});
$('#subgo').onclick=async()=>{
 const em=$('#subem').value.trim(),msg=$('#submsg');
 if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(em)){msg.textContent=tr('subErr');msg.className='submsg err';return}
 $('#subgo').disabled=true;
 try{
  const r=await fetch('/api/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:em,lang})});
  const d=await r.json();
  if(!d.ok)throw new Error(d.error||'error');
  msg.textContent=tr('subOk');msg.className='submsg ok';$('#subem').value='';
 }catch(err){msg.textContent='✗ '+err.message;msg.className='submsg err'}
 $('#subgo').disabled=false;
};`
);

// 17. Количество — поле ввода, а не только +/−; нумерация позиций сквозная
replaceOnce(
  "$('#catalog').innerHTML=CATS.map(c=>",
  "let n=0;$('#catalog').innerHTML=CATS.map(c=>"
);
replaceOnce(
  '<div class="row" data-row="${c.id+i}"><div>${nm(it)}</div>',
  `<div class="row" data-row="\${c.id+i}"><div class="nmcell"><span class="num">\${++n}</span>\${it[6]?colorSw(it[6]):''}<div>\${nm(it)}\${it[5]?'<span class="art">'+it[5]+'</span>':''}</div></div>`
);
replaceOnce(
  '<tr><td>${l.name}</td><td>${l.q}</td><td>${money(l.p)}</td>',
  `<tr><td>\${l.name}\${l.art?'<span class="art">'+l.art+'</span>':''}</td><td>\${l.q}</td><td>\${money(l.p)}</td>`
);
replaceOnce(
  '<span data-q="${c.id+i}">0</span>',
  '<input class="qin" data-q="${c.id+i}" value="0" inputmode="numeric" autocomplete="off" aria-label="${tr(\'qty\')}">'
);
replaceOnce(
  "document.querySelectorAll('[data-q]').forEach(e=>{const q=cart[e.dataset.q]||0;e.textContent=q;e.closest('.row').classList.toggle('on',q>0)});",
  "document.querySelectorAll('[data-q]').forEach(e=>{const q=cart[e.dataset.q]||0;if(e.tagName==='INPUT'){if(document.activeElement!==e)e.value=q}else e.textContent=q;const rw=e.closest('.row');if(rw)rw.classList.toggle('on',q>0)});"
);
replaceOnce(
  '.step span{min-width:24px;text-align:center;font-weight:700}',
  '.step span{min-width:24px;text-align:center;font-weight:700}.qin{width:44px;border:0;background:none;text-align:center;font:inherit;font-weight:700;color:#111;padding:0;-moz-appearance:textfield}.qin:focus{outline:none;background:#e8f0fb;border-radius:4px}.art{display:block;font-size:11px;color:var(--mut);font-weight:400;letter-spacing:.03em;margin-top:2px}.num{flex:none;font-size:12px;color:var(--mut);font-weight:500;min-width:28px}'
);
replaceOnce(
  "$('#subgo').onclick=async()=>{",
  `document.addEventListener('input',e=>{
 const inp=e.target.closest('.qin');if(!inp)return;
 const v=inp.value.replace(/[^\\d]/g,'').slice(0,4);
 if(v!==inp.value)inp.value=v;
 const q=parseInt(v||'0',10)||0,k=inp.dataset.q;
 if(q>0)cart[k]=q;else delete cart[k];
 update();
});
document.addEventListener('focusout',e=>{
 const inp=e.target.closest('.qin');if(!inp)return;
 inp.value=cart[inp.dataset.q]||0;
});
$('#subgo').onclick=async()=>{`
);

// 17a. Прогресс скидки как в макете: «0%   15%» без стрелки и минуса
replaceOnce(
  '<div class="bp"><span>${cp}</span><em>→</em><span>−${TIER_PCT[c.k+1]}%</span></div>',
  '<div class="bp"><span>${cp}</span><span>${TIER_PCT[c.k+1]}%</span></div>'
);

// 18. Шрифты заголовков меньше; описание категории — низом по картинке; «от N» крупнее; подпись под логотипом на гейтах
replaceOnce('font-size:clamp(40px,8.4vw,112px)', 'font-size:clamp(30px,6vw,72px)');
replaceOnce('.cat .h2{font-size:clamp(34px,6vw,84px)}', '.cat .h2{font-size:clamp(26px,4.5vw,56px)}');
replaceOnce('.tiers{display:grid;grid-template-columns:repeat(4,1fr)', '.tiers{display:grid;grid-template-columns:repeat(3,1fr)');
replaceOnce('.tiers{grid-template-columns:1fr 1fr}', '.tiers{grid-template-columns:repeat(3,1fr)}');
replaceOnce(
  '.cat{margin-top:6px;border-radius:6px;padding:clamp(18px,3vw,40px)}',
  '.cat{margin-top:6px;border-radius:6px;padding:clamp(18px,3vw,40px);display:grid;grid-template-columns:1.4fr 1fr;gap:0 24px}'
);
replaceOnce(
  '.ch{display:grid;grid-template-columns:1.4fr 1fr;gap:24px;align-items:start}',
  '.ch{display:contents}.cat .ch .h2{grid-column:1;grid-row:1;align-self:start}.cat .ch .cimg{grid-column:2;grid-row:1/3}.cat .story{grid-column:1;grid-row:2;align-self:end}.cat .th,.cat .row{grid-column:1/-1}'
);
replaceOnce(
  '.story{margin:22px 0 26px;font-size:17px;max-width:64ch}',
  '.story{margin:0 0 26px;font-size:17px;max-width:64ch}'
);
replaceOnce('.ch{grid-template-columns:1fr}', '.ch{grid-template-columns:1fr}.cat{display:block}');
replaceOnce(
  '.tiers span{font-size:14px}',
  '.tiers span{font-size:clamp(16px,1.8vw,20px);font-weight:700;display:block;margin-top:4px}'
);
replaceOnce(
  '<div class="logo">SARKISIAN<small id="g1s">from master to masters</small></div>',
  '<div class="logo">SARKISIAN<small class="gsub">from master to masters</small></div>'
);
replaceOnce(
  '<div class="gate" id="g2" hidden>\n  <div class="logo">SARKISIAN</div>',
  '<div class="gate" id="g2" hidden>\n  <div class="logo">SARKISIAN<small class="gsub"></small></div>'
);
replaceOnce(
  "if(t.dataset.lang){lang=t.dataset.lang;$('#g1').hidden=true;$('#g2').hidden=false;$('#g2t').textContent=tr('cur')}",
  "if(t.dataset.lang){lang=t.dataset.lang;$('#g1').hidden=true;$('#g2').hidden=false;$('#g2t').textContent=tr('cur');document.querySelectorAll('.gsub').forEach(e=>e.textContent=tr('sub'))}"
);

// 19. Мобильная вёрстка: градации по 2, таблица корзины без переполнения
replaceOnce('.tiers{grid-template-columns:repeat(3,1fr)}', '.tiers{grid-template-columns:1fr 1fr}');
replaceOnce(
  '.sheet{padding:20px 14px}',
  '.sheet{padding:20px 14px}.sheet table{table-layout:fixed;width:100%}.sheet td,.sheet th{overflow-wrap:anywhere}'
);


fs.writeFileSync(OUT, html);
console.log('public/index.html written:', html.length, 'bytes');
