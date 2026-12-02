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
 RATE=d.rates;TIER_PCT=d.tierPct;TIER_FROM=d.tierFrom;P={};
 for(const c of d.categories)for(const it of c.items){
  const rub=it.priceRub;if(P[rub])continue;
  P[rub]=['USD','EUR','RUB'].map(cu=>[round2(rub/RATE[cu]),...TIER_PCT.map(p=>round2(rub*(1-p/100)/RATE[cu]))]);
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
  CATS=d.categories.map(c=>({id:c.slug,t:c.title,d:c.desc,items:c.items.map(it=>[it.name.en,it.name.ru,it.priceRub,it.id])}));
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
  $('#sendres').innerHTML=Object.entries(d.results).map(([ch,res])=>ch+': '+(res.ok?'✓':'✗ '+res.error)).join(' · ');
 }catch(e){$('#sendres').textContent='✗ '+e.message}
 btn.disabled=false;btn.textContent=tr('send');
}
loadCatalog();`
);

// 5. Блок «Новинка»: контент вправо + без хардкода цены/ключа mousse
replaceOnce(
  'padding:clamp(20px,4vw,48px) 14px 34px;text-align:center}',
  'padding:clamp(20px,4vw,48px) clamp(16px,5vw,64px) 34px 14px;text-align:right}'
);
replaceOnce(
  '.cover{width:min(340px,72%);margin:-10px auto 0;',
  '.cover{width:min(340px,72%);margin:-10px 0 0 auto;'
);
replaceOnce('${money(unit(780))}', '${money(unit(m.items[0][2]))}');
replaceOnce('data-k="mousse0"', 'data-k="${m.id}0"');
replaceOnce('src="${IMG.mousse}"', 'src="${IMG[m.id]}"');

// 6. flat(): добавить id товара из БД
replaceOnce(
  '({key:c.id+i,name:nm(it),rub:it[2],p:unit(it[2])})',
  '({key:c.id+i,iid:it[3],name:nm(it),rub:it[2],p:unit(it[2])})'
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

// 9. Кнопка «Отправить менеджеру» в документе заказа
replaceOnce(
  '<div class="acts"><button class="btn" id="cp">${tr(\'copy\')}</button>',
  '<div class="acts"><button class="btn" id="send">${tr(\'send\')}</button><button class="btn" id="cp">${tr(\'copy\')}</button>'
);
replaceOnce(
  '<button class="btn alt" id="bk">${tr(\'back\')}</button></div>`;',
  '<button class="btn alt" id="bk">${tr(\'back\')}</button></div><div class="note" id="sendres"></div>`;'
);

// 10. Обработчик кнопки отправки
replaceOnce(
  "else if(t.id==='bk')renderCart();",
  "else if(t.id==='bk')renderCart();\n else if(t.id==='send')sendOrder(t);"
);

// 11. Валюта RUB: кнопка в гейте + индекс валюты
replaceOnce(
  '<button class="big" data-cur="EUR">EUR · €</button>',
  '<button class="big" data-cur="EUR">EUR · €</button>\n    <button class="big" data-cur="RUB">RUB · ₽</button>'
);
replaceOnce(
  "const ci=()=>cur==='USD'?0:1",
  "const ci=()=>({USD:0,EUR:1,RUB:2})[cur]"
);

// 12. Шрифты: Mont (текст) + заголовки Intro/Mont
replaceOnce(
  ':root{color-scheme:dark',
  `@font-face{font-family:Mont;src:url(/fonts/Mont-ExtraLightDEMO.otf) format('opentype');font-weight:100 500}
@font-face{font-family:Mont;src:url(/fonts/Mont-HeavyDEMO.otf) format('opentype');font-weight:600 900}
/* Купленный Intro: положите файлы в public/fonts и раскомментируйте
@font-face{font-family:Intro;src:url(/fonts/Intro-Bold.woff2);font-weight:700}
@font-face{font-family:Intro;src:url(/fonts/Intro-Black.woff2);font-weight:800 900}
*/
:root{color-scheme:dark`
);
replaceOnce(
  'font:400 16px/1.55 Inter,system-ui,Arial,sans-serif',
  'font:400 16px/1.55 Mont,Inter,system-ui,Arial,sans-serif'
);
replaceOnce(
  '.h2{font-weight:800;',
  ".h2{font-family:Intro,Mont,Unbounded,Inter,sans-serif;font-weight:800;"
);

fs.writeFileSync(OUT, html);
console.log('public/index.html written:', html.length, 'bytes');
