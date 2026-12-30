// Праздничное оформление живёт только на стартовой странице.
(() => {
  const home = document.querySelector('#start'), title = home.querySelector('.st-title');
  const css = document.createElement('style');
  css.textContent = `
    #start{isolation:isolate}#start.nyOn{padding-top:94px;padding-bottom:54px}
    #start .st-corner{z-index:3}#start.nyLit .st-corner{top:31px}
    .ny-layer{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:-1}
    #nyLights{height:32px;width:100%;display:block}
    #nyLights circle{animation:nyGlow 3s ease-in-out infinite alternate;filter:drop-shadow(0 1px 3px currentColor)}
    @keyframes nyGlow{from{opacity:.48}to{opacity:1}}
    #nySnow i{position:absolute;top:-9px;border-radius:50%;background:color-mix(in srgb,var(--muted) 52%,#c5e4fc);animation:nyFall linear infinite}
    @keyframes nyFall{to{transform:translate(50px,calc(100vh + 16px))}}
    #nyHat{position:absolute;left:-17px;top:-22px;width:42px;transform:rotate(-18deg);pointer-events:none}
    #nyToggle,#nyTree{font:600 21px/1 system-ui;color:var(--accent)}
    #nyTree{position:absolute;right:calc(100% + 25px);top:0;background:none;border:none;cursor:pointer;padding:0}
    #nyTree:hover{transform:scale(1.12)}
    #nyPanel{position:absolute;left:0;top:42px;background:var(--panel);padding:16px;border:1px solid var(--line);border-radius:15px;box-shadow:0 12px 40px #0003;width:248px;font-size:14px;text-align:left}
    #nyPanel label{display:flex;align-items:center;justify-content:space-between;cursor:pointer;margin:12px 0}
    #nyPanel input{width:18px;height:18px;accent-color:var(--accent);margin:0}
    #nyPanel button{width:100%}
    #nyShow{width:min(420px,92vw);background:#15191f;color:#faf9f6;border:1px solid #505862;border-radius:20px;padding:20px;text-align:center}
    #nyShow::backdrop{background:#080b10b8}
    #nyShow svg{width:100%;display:block}
    #nyShow strong{display:block;font-size:22px;margin:6px 0 18px}
    @media(max-width:620px){#start .st-corner:not(.left){top:76px}#start,#start.nyOn{padding-top:156px}.st-title{font-size:24px}}
    @media(prefers-reduced-motion:reduce){#nySnow i,#nyLights circle{animation:none}}
  `;
  document.head.append(css);
  home.insertAdjacentHTML('afterbegin','<div class="ny-layer" aria-hidden="true"><svg id="nyLights"></svg><div id="nySnow"></div></div>');
  title.insertAdjacentHTML('afterbegin',`<svg id="nyHat" viewBox="0 0 48 36" aria-hidden="true"><path fill="#d93333" d="M10 28Q18 -11 44 14Q34 9 37 30Z"/><path fill="#9b1e30" d="M32 9Q36 14 36 28H23Z"/><g fill="#fffaf2" stroke="#c7cdd3"><rect x="6" y="23" width="35" height="10" rx="5"/><circle cx="42" cy="14" r="5"/></g></svg>
    <button id="nyTree" title="Вырезать снежинку" aria-label="Вырезать снежинку"><svg width="32" height="38" viewBox="0 0 32 38" aria-hidden="true"><path stroke="#b48146" stroke-width="4" d="M16 28v9"/><path fill="#238764" d="M16 3L6 17h5L3 25h6l-7 7h28l-7-7h6l-8-8h5Z"/><path fill="#ffc456" d="M16 0l2 4h4l-4 3 2 4-4-2-4 2 2-4-4-3h4Z"/><circle cx="13" cy="18" r="2" fill="#ff7954"/><circle cx="20" cy="24" r="2" fill="#ffe4a5"/></svg></button>`);
  const labels = {Lights:'Гирлянда',Snow:'Снег',Hat:'Шапка',Tree:'Ёлочка с пасхалкой'};
  const keys = Object.keys(labels), el = k => home.querySelector('#ny'+k);
  home.querySelector('#setBtn').insertAdjacentHTML('afterend',`<button class="ibtn" id="nyToggle" title="Новогоднее оформление" aria-label="Новогоднее оформление" aria-expanded="false" aria-controls="nyPanel">❄</button>
    <div id="nyPanel" hidden><b>Новогоднее оформление</b>
    ${keys.map(k=>'<label>'+labels[k]+'<input type="checkbox" data-ny="'+k+'"></label>').join('')}
    <button class="btn" id="nyAll"></button></div>`);
  const now = new Date(), month = now.getMonth(), day = now.getDate();
  const season = (month===11 && day>=15) || (month===0 && day<=14);
  const storage = 'app.holiday.' + (season?'winter':'offseason.'+now.getFullYear());
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(storage)) || {}; } catch {}
  const panel = el('Panel'), toggle = el('Toggle'), all = el('All');
  const boxes = [...panel.querySelectorAll('input')];
  function apply(save) {
    for(const b of boxes) {
      const k = b.dataset.ny;
      if(save) prefs[k] = b.checked;
      b.checked = typeof prefs[k]==='boolean' ? prefs[k] : season;
      el(k).style.display = b.checked ? '' : 'none';
    }
    home.classList.toggle('nyOn',boxes.some(b=>b.checked));
    home.classList.toggle('nyLit',el('Lights').style.display!=='none');
    all.textContent = boxes.some(b=>b.checked) ? 'Выключить всё' : 'Включить всё';
    if(save) try { localStorage.setItem(storage,JSON.stringify(prefs)); } catch {}
  }
  apply(false);
  panel.onchange = () => apply(true);
  all.onclick = () => { const on = !boxes.some(b=>b.checked); boxes.forEach(b=>b.checked=on); apply(true); };
  function menu(on){panel.hidden=!on;toggle.setAttribute('aria-expanded',String(on));}
  toggle.onclick = () => menu(panel.hidden);
  document.addEventListener('click',e=>{if(!panel.contains(e.target) && !toggle.contains(e.target))menu(false);});
  home.addEventListener('keydown',e=>{if(e.key==='Escape' && !panel.hidden){menu(false);toggle.focus();}});
  el('Snow').innerHTML = Array.from({length:56},()=>{
    const r=Math.random, d=2+r()*4;
    return `<i style="left:${r()*100}%;top:${matchMedia('(prefers-reduced-motion: reduce)').matches?r()*95+'%':'-9px'};width:${d}px;height:${d}px;opacity:${.25+r()*.55};animation-duration:${12+r()*16}s;animation-delay:-${r()*25}s"></i>`;
  }).join('');
  function lights(){
    const colors=['#ff9766','#f7cc67','#49c9a3','#72b8fa','#fa7478'];
    let svg='';
    for(let x=0;x<innerWidth;x+=180){
      svg+='<path d="M'+x+' 1q90 30 180 0" fill="none" stroke="#69827c" stroke-width="1.4"/>';
      for(let i=0;i<5;i++){
        const f=(i+.5)/5,c=colors[(x/180+i)%5];
        svg+=`<g transform="translate(${x+180*f} ${1+60*f*(1-f)})"><path stroke="#697975" stroke-width="3" d="M0 0v5"/><circle cy="7" r="3.6" style="color:${c};animation-delay:-${i*.8}s" fill="currentColor"/></g>`;
      }
    }
    el('Lights').innerHTML=svg;
  }
  lights(); window.addEventListener('resize',lights);
  home.insertAdjacentHTML('beforeend',`<dialog id="nyShow" aria-label="Новогодняя лазерная резка">
    <svg viewBox="0 0 340 236" aria-hidden="true">
    <defs><linearGradient id="nyMetal" x2="1" y2=".6"><stop stop-color="#424d59"/><stop offset=".45" stop-color="#84929f"/><stop offset="1" stop-color="#35404a"/></linearGradient></defs>
    <rect x="8" y="8" width="324" height="220" rx="6" fill="url(#nyMetal)"/>
    <path id="nyCut" stroke-linejoin="round" fill="none" stroke-width="3"/>
    <g id="nyBeam"><path stroke="#ff7444" stroke-width="2" d="M0 -270V0"/><circle r="9" fill="#ff962d" opacity=".6"/><circle r="4" fill="white"/>${Array.from({length:12},(_,i)=>'<path transform="rotate('+i*30+')" stroke="#ffdb83" stroke-width="1.6" d="M7 0h'+(4+i%4*4)+'"/>').join('')}</g></svg>
    <strong>С Новым <span></span> годом!</strong><button class="btn">Закрыть</button></dialog>`);
  const dlg=el('Show'),cut=el('Cut'),beam=el('Beam'), greeting=dlg.querySelector('strong');
  greeting.querySelector('span').textContent=now.getFullYear()+(month===11?1:0);
  let frame;
  dlg.querySelector('button').onclick=()=>dlg.close();
  dlg.onclose=()=>cancelAnimationFrame(frame);
  el('Tree').onclick=()=>{
    dlg.showModal();
    const points=[];
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3, c=Math.cos(a),s=Math.sin(a);
      for(const [x,y] of [[-6,-36],[-6,-58],[-28,-79],[-20,-86],[-6,-73],[-6,-99],[6,-99],[6,-73],[20,-86],[28,-79],[6,-58],[6,-36],[18,-31]]){
        points.push([170+c*x-s*y,118+s*x+c*y]);
      }
    }
    cut.setAttribute('d','M'+points.join('L')+'Z');
    const len=cut.getTotalLength(),start=performance.now(), reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
    function tick(time){
      if(!dlg.open)return;
      const f=reduce?1:Math.min(1,Math.max(0,(time-start)/3600)), p=cut.getPointAtLength(f*len);
      cut.style.strokeDasharray=len+' '+len; cut.style.strokeDashoffset=(1-f)*len;
      cut.style.stroke=f===1?'#ffc88a':'#ff8a42';cut.style.fill=f===1?'#15191f':'none';
      beam.style.display=f===1?'none':'';beam.setAttribute('transform','translate('+p.x+' '+p.y+')');
      beam.style.opacity=.75+.25*Math.sin(time/21);
      greeting.style.visibility=f===1?'visible':'hidden';
      if(f<1)frame=requestAnimationFrame(tick);
    }
    tick(start);
  };
})();
