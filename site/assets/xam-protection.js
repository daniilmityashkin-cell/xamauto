(() => {
'use strict';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const common = `:host{display:block;min-width:0;font-family:Manrope,sans-serif;color:#EDEDE9;--accent:#FFB14A;--ink:#17120A}*{box-sizing:border-box}button,input,a{font:inherit}button,a,input{ -webkit-tap-highlight-color:transparent}button{cursor:pointer}button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:5px}h2{font-family:Unbounded,sans-serif;font-weight:800;font-size:clamp(30px,4.5vw,62px);line-height:1.03;letter-spacing:-.035em;text-transform:uppercase;margin:12px 0 22px}p{line-height:1.7;color:#b8bcb9}a{color:inherit;text-decoration:none}.eyebrow{font-family:'JetBrains Mono',monospace;font-size:12px;letter-spacing:.14em;color:var(--accent)}.note{font-size:11px;line-height:1.6;color:#858c87}@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important}}`;
const ZONES=[
 {id:'hood',name:'Капот',x:450,y:270,zoom:1.6,desc:'Защитная оклейка капота помогает снизить риск мелких сколов и царапин.',detail:'Полная или частичная оклейка — состав согласуем под автомобиль.'},
 {id:'bumper',name:'Передний бампер',x:250,y:470,zoom:1.65,desc:'Защитная плёнка на выбранных участках переднего бампера.',detail:'Стоимость зависит от формы бампера, материала и состава работ.'},
 {id:'mirrors',name:'Зеркала',x:750,y:225,zoom:1.9,desc:'Оклейка наружных корпусов зеркал для защиты от мелких повреждений.',detail:'Возможность подворота краёв уточняется по конструкции корпуса.'},
 {id:'lights',name:'Фары',x:450,y:370,zoom:1.9,desc:'Прозрачная защитная оклейка оптики от мелких сколов и царапин.',detail:'Материал и состав работ подбираются под конкретную фару.'},
 {id:'wings',name:'Передние крылья',x:625,y:340,zoom:1.75,desc:'Защита оклеенных участков передних крыльев от мелких дорожных повреждений.',detail:'Площадь оклейки и обработка краёв согласуются до установки.'},
 {id:'roof',name:'Полоса на крышу',x:650,y:150,zoom:1.8,desc:'Защита передней кромки крыши от мелких сколов.',detail:'Ширину полосы и состав оклейки согласуем по модели автомобиля.'},
 {id:'pillars',name:'Стойки',x:710,y:195,zoom:1.9,desc:'Защитная оклейка выбранных участков стоек от мелких сколов и потёртостей.',detail:'Уточним, какие стойки и поверхности входят в услугу.'},
 {id:'handles',name:'Под ручками',x:840,y:305,zoom:1.9,desc:'Защита углублений под дверными ручками от царапин ногтями и ключами.',detail:'Количество ручек и возможность оклейки зависят от конструкции дверей.'},
 {id:'sills',name:'Пороги',x:860,y:475,zoom:1.7,desc:'Защитная оклейка согласованных участков порогов от потёртостей обувью и мелких царапин.',detail:'Наружные и внутренние участки — разные зоны, состав уточним при расчёте.'}
];
const VIEWS={front:{src:'/assets/img/hero-2400.webp',box:'250 420 1250 680',width:1824,height:1368}};
class XamProtection extends HTMLElement {
 connectedCallback(){
  if(this.shadowRoot)return;
  this.active=null;this.view='front';this.camera=null;this.raf=0;const root=this.attachShadow({mode:'open'});
  root.innerHTML=`<style>${common}
.heading{display:flex;gap:30px;justify-content:space-between;align-items:end;margin-bottom:25px}.heading p{max-width:330px;font-size:14px;margin:0 0 20px}.stage{position:relative;isolation:isolate;background:#0E0F11;border-radius:18px;overflow:hidden;aspect-ratio:1250/680;border:1px solid #ffffff20}.plane{position:absolute;width:1250px;height:680px;left:0;top:0;transform-origin:0 0;pointer-events:none;will-change:transform}.plane svg{display:block;width:100%;height:100%}.spot[hidden]{display:none}.spot{position:absolute;width:44px;height:44px;border:0;background:transparent;padding:0;transform:translate(-50%,-50%) scale(var(--inv-scale,1));z-index:3;border-radius:50%;pointer-events:auto}.spot::before{content:'';display:block;width:8px;height:8px;margin:auto;background:var(--accent);border-radius:50%;box-shadow:0 0 0 5px #ffffff18,0 2px 8px #0009;transition:box-shadow .2s}.spot:hover::before,.spot[aria-expanded=true]::before{box-shadow:0 0 0 7px #ffffff30,0 0 20px #fff5}.spot[aria-expanded=true]::before{width:9px;height:9px}.hint{position:absolute;top:20px;left:22px;padding:10px 14px;background:#070b09a8;border:1px solid #fff2;border-radius:30px;font-size:10px;color:#d1d5d1;letter-spacing:1px;pointer-events:none;z-index:2}.reset{position:absolute;right:18px;top:18px;padding:10px 15px;background:#111b;border:1px solid #fff4;color:#fff;border-radius:25px;font-size:11px;z-index:5}.reset[hidden],.callout[hidden],.connector[hidden]{display:none}.callout{position:absolute;width:300px;max-width:calc(100% - 32px);padding:24px;background:#131518f2;border:1px solid #ffffff40;border-radius:16px;box-shadow:0 15px 60px #0008;z-index:4}.callout h3{font-family:Unbounded,sans-serif;font-size:22px;margin:0 25px 12px 0;letter-spacing:-.04em}.callout p{font-size:12px;line-height:1.6;margin:10px 0;color:#c1c8c1}.callout .detail{color:#939e94;font-size:11px}.callout .terms{padding-top:10px;border-top:1px solid #ffffff25;font-size:10px}.callout a{display:inline-flex;align-items:center;gap:18px;margin-top:8px;padding:11px 16px;border-radius:22px;background:var(--accent);color:var(--ink);font-size:11px;font-weight:700}.close{position:absolute;right:10px;top:10px;width:32px;height:32px;background:none;border:0;color:#fff;font-size:22px}.connector{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2}.connector path{stroke:#ffffff8c;stroke-width:1;fill:none}.bottom{display:flex;justify-content:space-between;gap:25px;align-items:start;margin-top:18px}.bottom p{margin:0;max-width:680px}.view-controls{display:flex;gap:8px;margin:0 0 14px}.view-controls button{padding:10px 18px;background:transparent;color:#c5cdc5;border:1px solid #fff3;border-radius:25px;font-size:11px}.view-controls button[aria-pressed=true]{background:white;color:#111}.offer{display:flex;align-items:center;gap:20px 30px;flex-wrap:wrap;border:1px solid #ffffff30;background:#ffffff06;border-radius:18px;padding:22px 24px;margin:0 0 24px}.offer>div{flex:0 0 auto}.offer span{display:block;font-size:9px;letter-spacing:1px;color:#aaa}.offer strong{color:var(--accent);font-family:Unbounded,sans-serif;font-size:30px;display:block;margin-top:9px}.offer p{flex:1 1 290px;margin:0;font-size:12px;line-height:1.7}.offer a{display:inline-flex;align-items:center;gap:14px;border:1px solid #ffffff40;border-radius:25px;padding:12px 17px;font-size:11px;color:#fff}.offer a span{color:inherit}.zone-list{display:flex;gap:8px;flex-wrap:wrap}.zone-list button{padding:9px 15px;border:1px solid #ffffff35;background:transparent;color:#c5cdc5;font-size:11px;border-radius:20px}.zone-list button[aria-pressed=true]{background:var(--accent);color:var(--ink);border-color:var(--accent)}.callout:focus{outline:none}@media(max-width:800px){.heading{display:block}.heading p{max-width:420px}.stage{aspect-ratio:auto;height:560px}.hint{font-size:9px;top:14px;left:14px}.reset{top:13px;right:12px;font-size:10px}.callout{width:290px;padding:19px}.callout h3{font-size:21px}.callout p{font-size:12px;margin:9px 0}.bottom{display:block}.zone-list{margin-bottom:15px}}@media(max-width:370px){.callout{padding:16px}.callout p{font-size:11px}}
</style><div class="heading"><div><div class="eyebrow">[ 05 / ЗАЩИТА ЗОН РИСКА ]</div><h2>Защита,<br>которую не видно</h2></div><p>Нажми на янтарную точку — приблизим деталь и расскажем об оклейке прямо рядом с ней.</p></div><div class="offer"><div><span>АКЦИЯ · ВСЕ 9 ЗОН</span><strong>40 000 ₽</strong></div><p>Капот, передний бампер, зеркала, фары, передние крылья, полоса на крышу, стойки, зоны под ручками и пороги.</p><a href="#booking" class="offer-booking">Обсудить оклейку <span aria-hidden="true">→</span></a></div><div class="stage"><div class="plane"><svg viewBox="250 420 1250 680" role="img" aria-label="Демонстрация выбора зон защитной оклейки"><image href="/assets/img/hero-2400.webp" width="1824" height="1368"/></svg>${ZONES.map(z=>`<button type="button" class="spot" data-id="${z.id}" aria-label="${z.name}: показать информацию" aria-expanded="false" aria-controls="zone-info"></button>`).join('')}</div><div class="hint">ВЫБЕРИ ДЕТАЛЬ НА АВТОМОБИЛЕ</div><button type="button" class="reset" hidden>Весь автомобиль</button><svg class="connector" aria-hidden="true" hidden><path/></svg><div class="callout" id="zone-info" role="region" aria-labelledby="zone-title" tabindex="-1" hidden><button type="button" class="close" aria-label="Закрыть информацию">×</button><h3 id="zone-title"></h3><p class="desc"></p><p class="detail"></p><p class="terms">Пакет всех 9 зон — 40 000 ₽ по акции. Плёнки: Глисс Про / Спектрол. Стоимость отдельного элемента и условия гарантии уточняются при расчёте.</p><a href="#booking">Рассчитать оклейку <span aria-hidden="true">→</span></a></div></div><div class="bottom"><div class="zone-list" role="group" aria-label="Выбор зоны защиты">${ZONES.map(z=>`<button type="button" data-id="${z.id}" aria-pressed="false">${z.name}</button>`).join('')}</div><p class="note">Иллюстрация выбора зон, не фото выполненной оклейки. Возможность и состав работ уточняются по автомобилю. Плёнка не гарантирует защиту при любом воздействии.</p></div>`;
  root.querySelectorAll('.spot').forEach(b=>{const z=ZONES.find(z=>z.id===b.dataset.id);b.style.left=z.x+'px';b.style.top=z.y+'px'});
  root.querySelectorAll('[data-id]').forEach(b=>b.addEventListener('click',e=>{
    let id=b.dataset.id;
    // Dense points still select the closest visible dot, even when their generous hit areas overlap.
    if(e.detail>0&&b.matches('.spot')&&this.camera){const rect=root.querySelector('.stage').getBoundingClientRect(),c=this.camera;id=ZONES.filter(z=>(z.view||'front')===this.view).map(z=>({id:z.id,d:Math.hypot(rect.left+z.x*c.scale+c.tx-e.clientX,rect.top+z.y*c.scale+c.ty-e.clientY)})).sort((a,b)=>a.d-b.d)[0].id}
    this.select(id,b.matches('.zone-list button'));
  }));
  root.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>{this.setView(b.dataset.view);this.reset()}));
  root.querySelector('.reset').onclick=()=>this.reset();root.querySelector('.close').onclick=()=>this.reset(true);
  root.addEventListener('keydown',e=>{if(e.key==='Escape'&&this.active){e.preventDefault();this.reset(true)}});
  this.observer=new ResizeObserver(()=>this.layout());this.observer.observe(root.querySelector('.stage'));
  root.querySelector('.offer-booking').addEventListener('click',()=>this.dispatchEvent(new CustomEvent('xam-protection-booking',{bubbles:true,composed:true})));
  root.querySelector('.callout a').addEventListener('click',()=>this.dispatchEvent(new CustomEvent('xam-protection-booking',{bubbles:true,composed:true})));
  this.layout();
 }
 disconnectedCallback(){if(this.observer)this.observer.disconnect();cancelAnimationFrame(this.raf)}
 select(id,fromList=false){
  const selected=ZONES.find(z=>z.id===id);if(!selected)return;this.setView(selected.view||'front');this.active=selected;const r=this.shadowRoot,z=this.active;
  r.querySelector('#zone-title').textContent=z.name;r.querySelector('.desc').textContent=z.desc;r.querySelector('.detail').textContent=z.detail;
  r.querySelector('.callout').hidden=false;r.querySelector('.reset').hidden=false;r.querySelector('.connector').toggleAttribute('hidden',false);
  r.querySelectorAll('.spot').forEach(b=>b.setAttribute('aria-expanded',String(b.dataset.id===id)));
  r.querySelectorAll('.zone-list button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===id)));
  this.layout(true);
  // Move keyboard focus to the nearby explanation; pointer users keep control of the point.
  if(fromList||r.activeElement?.matches('.spot:focus-visible'))r.querySelector('.callout').focus({preventScroll:true});
 }
 reset(focus=false){const id=this.active?.id;this.active=null;const r=this.shadowRoot;r.querySelector('.callout').hidden=true;r.querySelector('.reset').hidden=true;r.querySelector('.connector').toggleAttribute('hidden',true);r.querySelectorAll('.spot').forEach(b=>b.setAttribute('aria-expanded','false'));r.querySelectorAll('.zone-list button').forEach(b=>b.setAttribute('aria-pressed','false'));this.layout(true);if(focus&&id)r.querySelector('.spot[data-id="'+id+'"]').focus({preventScroll:true})}
 setView(view){
  if(this.view===view)return;
  cancelAnimationFrame(this.raf);this.view=view;this.active=null;this.camera=null;
  const r=this.shadowRoot,v=VIEWS[view],svg=r.querySelector('.plane svg'),img=svg.querySelector('image');
  svg.setAttribute('viewBox',v.box);img.setAttribute('href',v.src);img.setAttribute('width',v.width);img.setAttribute('height',v.height);
  r.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
  this.layout();
 }
 layout(animate=false){
  const r=this.shadowRoot;if(!r)return;const stage=r.querySelector('.stage'),w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;
  const small=w<700,base=w/1250,z=this.active,scale=base*(z?(small?1.65:z.zoom):1);
  const fx=w*(small?.5:.35),fy=h*(small?.32:.43);
  const target={scale,tx:z?fx-z.x*scale:0,ty:z?fy-z.y*scale:(h-680*scale)/2};
  ZONES.forEach(zone=>{r.querySelector('.spot[data-id="'+zone.id+'"]').hidden=(zone.view||'front')!==this.view});
  if(z){const card=r.querySelector('.callout'),cw=card.offsetWidth,ch=card.offsetHeight;
    const left=small?Math.max(16,Math.min(w-cw-16,fx-cw/2)):Math.min(w-cw-24,fx+70);
    const top=small?Math.min(h-ch-16,fy+52):Math.max(68,Math.min(h-ch-20,fy-65));
    card.style.left=left+'px';card.style.top=top+'px';
    this.connectorEnd={x:small?left+cw/2:left,y:small?top:top+52,small};
  }
  this.moveCamera(target,animate);
 }
 moveCamera(target,animate){
  cancelAnimationFrame(this.raf);
  if(!animate||reduced()||!this.camera){this.applyCamera(target);return}
  const from={...this.camera},started=performance.now(),duration=600;
  const step=now=>{if(!this.isConnected)return;const t=Math.min(1,(now-started)/duration),e=1-Math.pow(1-t,3);
    this.applyCamera({scale:from.scale+(target.scale-from.scale)*e,tx:from.tx+(target.tx-from.tx)*e,ty:from.ty+(target.ty-from.ty)*e});
    if(t<1)this.raf=requestAnimationFrame(step);
  };
  this.raf=requestAnimationFrame(step);
 }
 applyCamera(c){
  this.camera=c;const r=this.shadowRoot,plane=r.querySelector('.plane');
  // One parent transform moves the photo and every point. Nothing interpolates independently.
  plane.style.transform=`matrix(${c.scale},0,0,${c.scale},${c.tx},${c.ty})`;
  plane.style.setProperty('--inv-scale',1/c.scale);
  if(this.active&&this.connectorEnd){const z=this.active,e=this.connectorEnd,x=z.x*c.scale+c.tx,y=z.y*c.scale+c.ty;
    r.querySelector('.connector path').setAttribute('d',`M${x},${y} L${e.small?x:x+35},${e.small?y+28:y} L${e.x},${e.y}`);
  }
 }

}
customElements.define('xam-protection',XamProtection);
})();
