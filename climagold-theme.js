(function () {
  'use strict';
  var key = 'climagold-theme', root = document.documentElement;
  function valid(value) { return value === 'dark' ? 'dark' : 'light'; }
  function apply(value) {
    value = valid(value);
    root.dataset.theme = value;
    document.querySelectorAll('[data-cg-theme]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.cgTheme === value));
    });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = value === 'dark' ? '#090909' : '#1d2832';
  }
  var saved = 'dark';
  try { saved = localStorage.getItem(key)||'dark'; } catch (e) {}
  apply(saved);
  function control() {
    var group = document.createElement('div');
    group.className = 'cg-theme-switch';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Motyw strony');
    [{value:'light',label:'Jasny',icon:'☀'},{value:'dark',label:'Czarny',icon:'☾'}].forEach(function (item) {
      var button = document.createElement('button');
      button.type = 'button';
      button.dataset.cgTheme = item.value;
      button.innerHTML = '<span aria-hidden="true">'+item.icon+'</span> '+item.label;
      button.addEventListener('click', function () {
        apply(item.value);
        try { localStorage.setItem(key, item.value); } catch (e) {}
      });
      group.appendChild(button);
    });
    return group;
  }
  function mount() {
    var top = document.querySelector('.top');
    if (top && !top.querySelector('.cg-theme-switch')) {
      var actions = document.createElement('div');
      actions.className = 'cg-top-actions';
      actions.appendChild(control());
      var refresh = document.getElementById('refreshBtn');
      if (refresh && refresh.parentNode === top) actions.appendChild(refresh);
      top.appendChild(actions);
    }
    document.querySelectorAll('.login .box, main.box').forEach(function (box) {
      if (!box.querySelector('.cg-theme-switch')) {
        var row = document.createElement('div'); row.className = 'cg-theme-entry';
        row.appendChild(control()); box.insertBefore(row, box.firstChild);
      }
    });
    apply(root.dataset.theme);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  window.addEventListener('storage', function (event) {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
})();
function cgPill(e){
 const p=!e.end_date&&entryStoppedInfo(e);
 const kind=e.end_date?'done':p?'paused':'running';
 const label=e.end_date?'Zakończone':p?'Wstrzymane':'W toku';
 return '<span class="cg-pill '+kind+'">'+label+'</span>'+(p&&p.from_time?'<small>od '+esc(p.from_time)+'</small>':'');
}
function cgShift(){
 const clock=document.getElementById('cgClock'),now=new Date();
 if(!clock)return;
 document.getElementById('cgDate').textContent=now.toLocaleDateString('pl-PL',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 if(!window.D||!D.settings)return;
 const s=document.getElementById('todaySystemSelect').value;
 const [start,end]=parseSys(s),duration=end-start;
 if(s==='Wolne / brak pracy'){clock.textContent='Dziś wolne — brak zaplanowanej zmiany.';return}
 if(!s||duration<=0){clock.textContent='Wybierz system pracy, aby zobaczyć przebieg zmiany.';return}
 const minutes=now.getHours()*60+now.getMinutes(),spent=Math.max(0,Math.min(minutes-start,duration));
 const percent=100*spent/duration;
 const label=n=>fmt(n).padStart(5,'0');
 const length=n=>[n>=60?Math.floor(n/60)+' godz.':'',n%60||!n?n%60+' min':''].filter(Boolean).join(' ');
 const ranges=D.settings.system_breaks?.[s]?.A||[];
 const periods=(Array.isArray(ranges)?ranges:parseBreakText(String(ranges)))
   .map(range=>parseSys(range)).filter(([a,b])=>a>=start&&b<=end&&b>a).sort((a,b)=>a[0]-b[0]);
 const current=periods.find(([a,b])=>a<=minutes&&minutes<b);
 const txt=minutes<start?'Przed zmianą':minutes>=end?'Po zmianie':current?'Przerwa do '+label(current[1]):length(spent)+' z '+length(duration);
 const marks=periods.map(([a,b])=>'<i title="Przerwa '+label(a)+' – '+label(b)+'" style="left:'+100*(a-start)/duration+'%;width:'+100*(b-a)/duration+'%"></i>').join('');
 const cup=cgIcon('M3 9h14v5a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM17 10h2a3 3 0 1 1 0 6h-2M6 3v2m4-2v2m4-2v2M3 22h15');
 const descriptions=periods.map(([a,b],i)=>{
   const active=a<=minutes&&minutes<b;
   return '<span class="cg-break'+(active?' live':'')+'">'+cup+'<span>Przerwa '+(i+1)+'</span><strong>'+label(a)+'–'+label(b)+'</strong><span>'+(b-a)+' min</span></span>';
 }).join('');
 const inset=parseFloat(getComputedStyle(clock).getPropertyValue('--time-inset'))||22;
 const trackWidth=Math.max(1,clock.clientWidth-2*inset);
 const gap=matchMedia('(max-width:550px)').matches?46:58;
 const hourWidth=60*trackWidth/duration;
 const step=[1,2,3,4,6,12,24].find(h=>h*hourWidth>=gap)||24;
 const points=[start];
 for(let t=(Math.floor(start/(60*step))+1)*60*step;t<end;t+=step*60){
   const x=(t-start)*trackWidth/duration;
   if(Math.min(x,trackWidth-x)>=gap)points.push(t);
 }
 points.push(end);
 const ticks=points.map(t=>'<span style="left:'+100*(t-start)/duration+'%">'+label(t)+'</span>').join('');
 clock.innerHTML='<div class="cg-caption"><b>Przebieg zmiany</b><span>'+txt+'</span></div><div class="cg-track" style="--pct:'+percent+'%">'+marks+'<u></u></div><div class="cg-hours">'+ticks+'</div>'+(descriptions?'<div class="cg-breaks">'+descriptions+'</div>':'');

}
document.addEventListener('DOMContentLoaded',()=>{
 const q=s=>document.querySelector(s);
 if(!q('#dashboard'))return;
 const actions=q('.cg-top-actions');
 if(actions)actions.insertAdjacentHTML('afterbegin','<span id="cgDate"></span>');
 else q('.top').insertAdjacentHTML('beforeend','<span id="cgDate"></span>');
 q('.today-system-control').prepend(q('.today-system-title'));
 q('#todaySystemCard').append(q('#dailyExceptionsToggle'));
 q('#todaySystemCard').insertAdjacentHTML('beforeend','<div id="cgClock"></div>');
 q('.dash-panel-head').append(q('.dash-entry-switch'));
 q('.dash-hero .dash-eyebrow').textContent='Podgląd działu';
 q('.dash-panel-head h3').textContent='Wpisy';
 q('.entry-actions').append(q('.entry-search-row'));
 q('#search').placeholder='Szukaj numeru, pracownika lub typu';
 cgShift();
 let lastClockWidth;
 new ResizeObserver(([entry])=>{
   const width=entry.contentRect.width;
   if(width>0&&width!==lastClockWidth){lastClockWidth=width;cgShift()}
 }).observe(q('#cgClock'));
 new MutationObserver(cgShift).observe(q('#todaySystemSelect'),{childList:true});
 setInterval(()=>{if(!document.hidden)cgShift()},15000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)cgShift()});
 const state=q('#onlineState'),time=q('#onlineTime');
 state.after(time);
 for(const child of [...state.parentNode.childNodes])if(child.nodeType===3)child.remove();
 const sync=()=>state.classList.toggle('cg-off',state.textContent.trim()!=='ONLINE');
 sync();new MutationObserver(sync).observe(state,{childList:true,characterData:true,subtree:true});
 const symbols=['M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5','M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2','M10 4H4v16h6M9 12h12m-5-5 5 5-5 5'];
 document.querySelectorAll('.side .statusbuttons button').forEach((el,i)=>el.insertAdjacentHTML('afterbegin',cgIcon(symbols[i])));

});
function cgIcon(path){return '<svg class="cg-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'}
document.addEventListener('DOMContentLoaded',()=>{
 const q=s=>document.querySelector(s);
 if(!q('#dashboard'))return;
 const glyphs=['M21 13a9 9 0 1 1-18 0 9 9 0 0 1 18 0M10 1h4m-2 12 4-4','M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6','M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7m1 4q4 1 4 6','M8 4H4v18h16V4h-4M8 2h8v4H8zM8 11h8m-8 5h8'];
 document.querySelectorAll('.dash-kpi-icon').forEach((el,i)=>el.innerHTML=cgIcon(glyphs[i]));
 const labels=['W toku','Zakończone dziś','Pracownicy przy pracy'];
 document.querySelectorAll('.dash-kpi-label').forEach((el,i)=>{if(i<3)el.textContent=labels[i]});
 const wrench='M21 6a6 6 0 0 1-7.6 7.6l-7.3 7.3a2.1 2.1 0 0 1-3-3l7.3-7.3A6 6 0 0 1 18 3l-4 4 3 3z';
 const gear='M9 2h6l.6 3 2 1.2 2.8-.9 2 3.6-2.2 2v2.2l2.2 2-2 3.6-2.8-.9-2 1.2-.6 3H9l-.6-3-2-1.2-2.8.9-2-3.6 2.2-2v-2.2l-2.2-2 2-3.6 2.8.9 2-1.2zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0';
 const hallIcon=({M1:wrench,M2:wrench,AUTO:gear})[window.HALL]||'M14 2 4 14h7l-1 8 10-12h-7z';
 for(const [sel,path] of Object.entries({'.hall':hallIcon,'#refreshBtn':'M21 4v6h-6M3 20v-6h6M21 10A9 9 0 0 0 4 8M3 14a9 9 0 0 0 17 2','#dailyExceptionsToggle':'M3 6h6m4 0h8M3 17h10m4 0h4M9 3v6m8 5v6','#exportEntriesXlsBtn':'M4 3h16v18H4zM4 9h16M4 15h16M10 9v12'})){
   if(q(sel))q(sel).insertAdjacentHTML('afterbegin',cgIcon(path));
 }
});

document.addEventListener('DOMContentLoaded',()=>{
 const screen=document.querySelector('.login')||document.querySelector('main.box')?.parentElement;
 if(!screen)return;
 screen.classList.add('cg-welcome');
 const art=document.createElement('div');
 art.setAttribute('aria-hidden','true');art.className='cg-diamonds';

 screen.prepend(art);
});

function cgCalendarLabel(id='entryMonth'){
 const trigger=document.getElementById(id);
 const [year,month]=trigger.value.split('-');
 const label=year?new Date(+year,month-1,1).toLocaleDateString('pl-PL',{month:'long',year:'numeric'}):'Cały okres';
 trigger.querySelector('span').textContent=label;
 trigger.setAttribute('aria-label','Miesiąc: '+label);
}

document.addEventListener('DOMContentLoaded',()=>{
  cgMakeCalendar('entryMonth',false);
  cgMakeCalendar('month',false);
  cgMakeCalendar('workPlanDate',true);
});
function cgMakeCalendar(id,daily){
 const trigger=document.getElementById(id);
 if(!trigger)return;
 const panel=document.createElement('div');
 panel.id=trigger.getAttribute('popovertarget');
 panel.className='cg-calendar';
 panel.setAttribute('popover','auto');
 panel.setAttribute('role','dialog');
 panel.setAttribute('aria-label',daily?'Wybierz dzień grafiku':id==='month'?'Wybierz miesiąc statystyk':'Wybierz miesiąc ewidencji');
 const unit=daily?'miesiąc':'rok';
 panel.innerHTML='<header><button aria-label="Poprzedni '+unit+'">‹</button>'+
   (daily?'<select aria-label="Miesiąc grafiku"></select>':'')+
   '<input type="text" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="Rok" title="Wpisz czterocyfrowy rok"><button aria-label="Następny '+unit+'">›</button></header>'+
   '<div class="cg-dates"></div><footer>'+(daily?'':'<button>Cały okres</button>')+'<button>'+(daily?'Dzisiaj':'Ten miesiąc')+'</button></footer>';
 document.body.append(panel);
 const [prev,next]=panel.querySelectorAll('header button');
 const yearBox=panel.querySelector('input'),monthBox=panel.querySelector('select');
 const grid=panel.querySelector('.cg-dates');
 const names=Array.from({length:12},(_,m)=>new Date(2026,m,1).toLocaleDateString('pl-PL',{month:'long'}));
 if(daily){
   grid.classList.add('cg-days');
   names.forEach((name,m)=>monthBox.add(new Option(name,m)));
   monthBox.onchange=()=>{month=Number(monthBox.value);draw()};
 }else panel.querySelector('footer button').onclick=()=>choose('');
 let year,month;
 const pad=n=>String(n).padStart(2,'0');
 const key=(y,m,d)=>y+'-'+pad(m+1)+(daily?'-'+pad(d):'');
 const todayKey=()=>{const d=new Date();return key(d.getFullYear(),d.getMonth(),d.getDate())};
 panel.querySelector('footer button:last-child').onclick=()=>choose(todayKey());
 function choose(value){
   panel.hidePopover();
   if(value!==trigger.value||!daily){
     trigger.value=value;
     if(daily)workPlanDateChanged();else if(id==='month')renderStats();else entryMonthChanged();
   }
   trigger.focus({preventScroll:true});
 }
 function draw(){
   yearBox.value=year;
   yearBox.removeAttribute('aria-invalid');
   prev.disabled=year<=1000&&(!daily||month===0);
   next.disabled=year>=9999&&(!daily||month===11);
   grid.replaceChildren();
   const today=todayKey();
   if(daily){
     monthBox.value=month;
     for(const name of ['Pn','Wt','Śr','Cz','Pt','So','Nd']){
       const el=document.createElement('span');el.textContent=name;grid.append(el);
     }
   }else panel.querySelector('footer button').setAttribute('aria-pressed',String(!trigger.value));
   const count=daily?new Date(year,month+1,0).getDate():12;
   for(let i=0;i<count;i++){
     const button=document.createElement('button'),value=key(year,daily?month:i,i+1);
     button.textContent=daily?i+1:names[i];
     if(daily){
       if(!i)button.style.gridColumnStart=(new Date(year,month,1).getDay()+6)%7+1;
       const date=new Date(year,month,i+1);
       button.setAttribute('aria-label',date.toLocaleDateString('pl-PL',{dateStyle:'full'}));
       if([0,6].includes(date.getDay()))button.className='cg-weekend';
     }
     button.setAttribute('aria-pressed',String(value===trigger.value));
     if(value===today)button.setAttribute('aria-current','date');
     button.onclick=()=>choose(value);
     grid.append(button);
   }
   place();
 }
 function place(){
   if(!panel.matches(':popover-open'))return;
   const box=trigger.getBoundingClientRect(),h=panel.offsetHeight;
   const y=box.bottom+7+h>innerHeight-8&&box.top>h+8?box.top-h-7:box.bottom+7;
   panel.style.left=Math.max(8,Math.min(box.left,innerWidth-panel.offsetWidth-8))+'px';
   panel.style.top=Math.max(8,Math.min(y,innerHeight-h-8))+'px';
 }
 panel.addEventListener('beforetoggle',e=>{
   if(e.newState!=='open')return;
   const parts=(trigger.value||todayKey()).split('-');
   year=+parts[0];month=+parts[1]-1;
   draw();
   queueMicrotask(place);
 });
 panel.addEventListener('toggle',place);
 window.addEventListener('resize',place);
 window.addEventListener('scroll',place,true);
 function move(dir){
   const date=new Date(year+(daily?0:dir),daily?month+dir:0,1);
   year=date.getFullYear();month=date.getMonth();draw();
 }
 prev.onclick=()=>move(-1);
 next.onclick=()=>move(1);
 yearBox.onfocus=()=>yearBox.select();
 yearBox.oninput=()=>{
   if(!/^[1-9][0-9]{3}$/.test(yearBox.value)){yearBox.setAttribute('aria-invalid','true');return}
   year=Number(yearBox.value);draw();
 };
 yearBox.onblur=()=>{yearBox.value=year;yearBox.removeAttribute('aria-invalid')};
 yearBox.onkeydown=e=>{
   if(e.key==='Enter'){
     e.preventDefault();
     if(yearBox.hasAttribute('aria-invalid'))yearBox.select();
     else (grid.querySelector('[aria-pressed=true]')||grid.querySelector('button')).focus();
   }
 };
 grid.onkeydown=e=>{
   const cols=daily?7:3;
   const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-cols,ArrowDown:cols}[e.key];
   if(!delta)return;
   e.preventDefault();
   const buttons=Array.from(grid.querySelectorAll('button'));
   buttons[buttons.indexOf(e.target)+delta]?.focus();
 };
}

document.addEventListener('DOMContentLoaded',()=>{
  const side=document.querySelector('#app .side'), nav=side?.querySelector('.nav');
  if(!nav)return;
  const mobile=matchMedia('(max-width: 1024px)');
  const menu=document.createElement('div'), more=document.createElement('button');
  menu.id='cgPhoneMenu';
  menu.popover='auto';
  menu.setAttribute('aria-label','Więcej opcji');
  more.type='button';
  more.id='cgMore';
  more.popoverTargetElement=menu;
  more.innerHTML='<span aria-hidden="true">•••</span><span>Więcej</span>';
  const links=document.createElement('div');
  menu.append(links);
  const items=[side.querySelector('.online'),document.querySelector('.top .cg-theme-switch')].filter(Boolean).map(el=>{
    const marker=document.createComment('desktop');
    el.before(marker);
    return {el,marker};
  });
  const primary=['dashboard','workplan','entries','stats'];
  const extras=[...nav.querySelectorAll('button[data-v]')].filter(btn=>!primary.includes(btn.dataset.v));
  menu.addEventListener('beforetoggle',e=>{
    if(e.newState!=='open')return;
    links.replaceChildren();
    extras.forEach(btn=>{
      if(btn.hidden||btn.style.display==='none')return;
      const link=document.createElement('button');
      link.type='button';
      link.innerHTML=btn.innerHTML;
      link.onclick=()=>{menu.hidePopover();btn.click()};
      links.append(link);
    });
  });
  nav.addEventListener('click',e=>{
    const btn=e.target.closest('[data-v]');
    if(!mobile.matches||!btn)return;
    more.classList.toggle('active',extras.includes(btn));
    window.scrollTo(0,0);
  });
  function layout(){
    if(mobile.matches){
      side.append(menu);
      nav.append(more);
      items.forEach(({el})=>menu.append(el));
    }else{
      items.forEach(({el,marker})=>marker.after(el));
      menu.remove();more.remove();
    }
  }
  mobile.addEventListener('change',layout);
  layout();
  const toolbar=document.querySelector('#entries .entry-toolbar');
  if(toolbar){
    const toggle=document.createElement('button');
    toggle.type='button';
    toggle.id='cgFilters';
    toggle.className='btn secondary';
    toggle.setAttribute('aria-expanded','false');
    function update(){
      const expanded=toolbar.classList.contains('expanded');
      const active=toolbar.querySelector('.entryfilter.active:not(#entryAllBtn)')||
        Array.from(toolbar.querySelectorAll('.entryselect')).some(x=>x.selectedIndex>0);
      toggle.textContent=expanded?'Zwiń opcje ▴':active?'Filtry aktywne ▾':'Filtry i opcje ▾';
      toggle.setAttribute('aria-expanded',String(expanded));
    }
    toggle.onclick=()=>{toolbar.classList.toggle('expanded');update()};
    toolbar.querySelector('#addbtn').after(toggle);
    toolbar.addEventListener('change',update);
    new MutationObserver(update).observe(toolbar,{subtree:true,attributes:true,attributeFilter:['class']});
    update();
  }
  const stats=document.querySelector('#stats');
  if(stats){
    function labelRows(){
      if(!mobile.matches)return;
      stats.querySelectorAll('.tablewrap table').forEach(t=>{
        if(!t.tHead||t.tHead.rows.length!==1)return;
        const headers=Array.from(t.tHead.rows[0].cells,h=>h.textContent.trim());
        t.classList.add('cgStack');
        for(const body of t.tBodies)for(const row of body.rows)
          Array.from(row.cells).forEach((cell,i)=>{
            if(cell.colSpan===1&&headers[i])cell.dataset.caption=headers[i];
          });
      });
    }
    mobile.addEventListener("change",labelRows);
    new MutationObserver(labelRows).observe(stats,{subtree:true,childList:true});
    labelRows();
  }
});

document.addEventListener('DOMContentLoaded',()=>{
  const rows=document.querySelector('#entries #et');
  if(!rows)return;
  rows.style.touchAction='manipulation';
  function editButton(event){
    if(event.target.closest('button,a,input,select,textarea,.actioncol') ||
       document.querySelector('#modal.open'))return null;
    return event.target.closest('tr')?.querySelector('.actioncol button[title="Edytuj"]:enabled');
  }
  rows.addEventListener('dblclick',event=>{
    if(event.button===0)editButton(event)?.click();
  });
  // Touch clicks are cancelled by scrolling; require two nearby taps on the same entry.
  let previous=null;
  rows.addEventListener('click',event=>{
    const last=previous;
    previous=null;
    if(event.pointerType!=='touch' && !event.sourceCapabilities?.firesTouchEvents)return;
    const button=editButton(event);
    if(!button)return;
    const {clientX:x,clientY:y,timeStamp:time}=event;
    if(last && last.button===button && time-last.time<380 && Math.hypot(x-last.x,y-last.y)<30){
      button.click();
    }else previous={button,x,y,time};
  });
});
