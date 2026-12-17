/* ─── MI DÍA: la lista del día, compartida por el inicio («Hoy») y Trabajo ───
   Cada día empieza en blanco. Lo que no se terminó otro día no se pierde: queda
   como «pendiente» y solo vuelve al día si la persona lo trae.
   Elementos: {id, t: texto, mod: módulo de Quico o null, e: emoji, done, min: minutos o 0}
   Clases (mod 'clase'): llegan solas del calendario de «Clases», con cls:{occ, st, en, l};
   se dan por hechas al terminar y no pasan a pendientes.
   Los elementos de módulo (ejercicio, comida…) se dan por hechos también cuando
   el propio módulo guarda su marca diaria (cris_<clave>_v1_AAAA-MM-DD).
   Temporizador: uno solo a la vez, guardado con su hora de fin para que siga
   contando aunque se cierre la hoja, se cambie de módulo o se bloquee la pantalla. */
(function(){
  const KEY='cris_dia_v1';
  const MAX_T=300,MAX_LINES=100,MAX_PEND=100;
  // módulo → prefijo de su marca diaria (la escribe el módulo al terminar)
  const MODKEY={trabajo:'trabajo',clases:'clasesdia',pilates:'hiit',comida:'comida',limpieza:'limpieza',intereses:'intereses',
    noche:'noche',meditar:'meditar',calma:'calma',juego:'juego',eco1:'eco1',eco2:'eco2',eco3:'eco3',eco4:'eco4'};
  // Limpieza: zona de cada día de la semana (la marca va en lim-w<semana>-<año>)
  const ZONE={1:'cocina',2:'bano',3:'salon',4:'dormitorio',5:'comunes'};
  function day(off){const d=new Date();d.setDate(d.getDate()+(off||0));
    return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function read(){try{const v=JSON.parse(localStorage.getItem(KEY));return v&&typeof v==='object'?v:null;}catch(e){return null;}}
  function write(d){try{localStorage.setItem(KEY,JSON.stringify(d));}catch(e){}}
  let seq=0;
  function newId(){return Date.now().toString(36)+(seq++).toString(36)+Math.random().toString(36).slice(2,6);}
  function modKey(mod,d){return MODKEY[mod]?'cris_'+MODKEY[mod]+'_v1_'+(d||day()):null;}
  function modDone(mod){const k=modKey(mod);try{return !!k&&localStorage.getItem(k)==='1';}catch(e){return false;}}
  function weekNum(){const d=new Date(),y=d.getFullYear(),s=new Date(y,0,1);return Math.ceil(((d-s)/864e5+s.getDay()+1)/7);}
  /* Hecho «desde dentro» del módulo y que no se puede destachar desde la lista */
  function locked(i){
    if(!i||i.mod!=='limpieza')return false;
    const z=ZONE[new Date().getDay()];if(!z)return false;
    try{const o=JSON.parse(localStorage.getItem('lim-w'+weekNum()+'-'+new Date().getFullYear())||'{}');return !!(o&&o[z]);}catch(e){return false;}
  }
  function clean(s){return String(s||'').replace(/\s+/g,' ').trim();}
  function clampMin(m){m=Math.round(+m||0);return m>0?Math.min(m,600):0;}
  /* «Email a Ana 10 min» → {t:'Email a Ana', min:10} · también «1 h», «1h30», «45'» */
  function parseMin(s){
    // Horas solo de 1 a 4 y sin «a las»: «Médico a las 17h» es una hora del día, no una duración
    let m=s.match(/^(.*?\S)\s*[(\-–·,]?\s*\b([1-4])\s*(?:h|hr?s?|horas?|hours?|heures?)\s*(?:y\s*)?(\d{1,2})?\s*(?:min|m)?\.?\)?$/i);
    if(m&&!/(?:^|\s)(?:a las|a la|sobre las|hacia las|at|around|à|vers)$/i.test(m[1]))return {t:m[1],min:clampMin(+m[2]*60+(+m[3]||0))};
    m=s.match(/^(.*?\S)\s*[(\-–·,]?\s*\b(\d{1,3})\s*(?:min|mins|minutos?|minutes?|['’′]|m(?=\)?$))\.?\)?$/i);
    if(m)return {t:m[1],min:clampMin(m[2])};
    return {t:s,min:0};
  }
  /* La hora a la que la quiere hacer: «Llamar al médico a las 14:00» → {t:'Llamar al médico', at:'14:00'}.
     Vale: «a las 14», «a las 14h», «a las 9.30», «a las 5 y media», «a las 6 menos cuarto», «a las 2 de la tarde»,
     «sobre las 17h», «14:30» (al principio o al final), «at 6pm», «at 2:30», «à 14h30», «à 2 heures et demie».
     Sin minutos ni «h» («a las 2», «a las 5 y media»): si esa hora ya ha pasado hoy, es la de la tarde.
     Con minutos o «h» («9:15», «à 9h») va tal cual. Para no comerse palabras normales («dar de comer a las 2 gatas»,
     «look at 3 options», «Correr 5:30 el km»): «a las N» solo si detrás no viene otra palabra (o viene «con», «en»…),
     «at N» solo con minutos, am/pm o al final, «à N» solo con «h» o minutos, y «14:30» suelto solo al principio o al final */
  const AT_RE=/(^|[\s,(])(a\s+las?|sobre\s+las?|hacia\s+las?|at|around|à|vers)\s+(\d{1,2})(?:\s*([:.h])\s*(\d{2}))?(\s*h\b|\s*horas?\b|\s*heures?\b)?(\s+(?:y\s+media|y\s+cuarto|menos\s+cuarto|y\s+\d{1,2}(?!\s*(?:h|min|m|horas?|minutos?)\b)|et\s+demie|et\s+quart|moins\s+(?:le\s+)?quart|en\s+punto|pile))?(\s*(?:am|pm|a\.m\.|p\.m\.|de\s+la\s+mañana|de\s+la\s+tarde|de\s+la\s+noche|del\s+mediodía|du\s+matin|de\s+l['’]après-midi|du\s+soir))?(?=$|[\s,.;:!?()·\-–])/i;
  const AT_BARE=/(^|[\s,(])(\d{1,2}):(\d{2})(\s*(?:am|pm))?(?=$|[\s,.;:!?()·\-–])/i;
  const AT_NEXT=/^(con|en|para|por|al|del|desde|junto|cerca|antes|después|despues)$/i;
  function cleanAt(v){const m=String(v||'').trim().match(/^(\d{1,2}):(\d{2})/);if(!m)return '';const h=+m[1],mi=+m[2];
    return h<=23&&mi<=59?String(h).padStart(2,'0')+':'+String(mi).padStart(2,'0'):'';}
  function parseAt(s){
    s=String(s||'');let m=s.match(AT_RE),h,mi,suf,exact=false;
    if(m){const pre=m[2].toLowerCase().replace(/\s+/g,' '),hasMin=m[5]!=null,rest=s.slice(m.index+m[0].length),
        end=!rest.trim(),punct=/^\s*[,.;:!?()·\-–]/.test(rest),nx=(rest.match(/^\s*([^\s,.;:!?()·\-–]+)/)||[])[1]||'',hW=/^\s*h$/i.test(m[6]||'');
      const es=/^(a la|a las|sobre la|sobre las|hacia la|hacia las)$/.test(pre),en=pre==='at'||pre==='around';
      const ok=es?(hasMin||!!m[6]||!!m[7]||!!m[8]||end||punct||AT_NEXT.test(nx)):en?(hasMin||!!m[8]||end||punct):(hasMin||!!m[6]);
      if(!ok)m=null;
      else{h=+m[3];mi=hasMin?+m[5]:0;suf=(m[8]||'').trim().toLowerCase().replace(/\s+/g,' ');exact=hasMin||hW;
        const sp=(m[7]||'').trim().toLowerCase().replace(/\s+/g,' ');
        if(sp==='y media'||sp==='et demie')mi=30;else if(sp==='y cuarto'||sp==='et quart')mi=15;
        else if(/^(menos cuarto|moins (le )?quart)$/.test(sp))mi=-15;
        else if(/^y \d/.test(sp)){const n=+sp.slice(2);if(n<60)mi=n;else m=null;}}}
    if(!m){m=s.match(AT_BARE);
      if(m){const rest=s.slice(m.index+m[0].length);if(!(m.index===0&&!m[1]||!rest.trim()||/^\s*[,.;:!?()·\-–]/.test(rest)))m=null;}
      if(!m)return {t:s,at:''};
      h=+m[2];mi=+m[3];suf=(m[4]||'').trim().toLowerCase();exact=true;}
    if(!(h<=23&&mi<=59))return {t:s,at:''};
    const pm=/^(pm|p\.m\.|de la tarde|de la noche|de l.après-midi|du soir)$/.test(suf),am=/^(am|a\.m\.|de la mañana|du matin)$/.test(suf);
    if(pm&&h<12)h+=12;else if(am&&h===12)h=0;
    else if(!pm&&!am&&!exact&&h>=1&&h<=11){const n=new Date(),cur=n.getHours()*60+n.getMinutes();if(h*60+mi<cur&&(h+12)*60+mi>cur)h+=12;}
    const tot=((h*60+mi)%1440+1440)%1440;h=Math.floor(tot/60);mi=tot%60;
    const t=clean(s.slice(0,m.index)+m[1]+s.slice(m.index+m[0].length)).replace(/\(\s*\)/g,'').replace(/\s+([,.;!?)])/g,'$1').replace(/([,;])(\s*[,;])+/g,'$1').replace(/^[\s,.;:·\-–]+/,'').replace(/\s*[,(\-–·:]\s*$/,'').trim();
    return {t:t||s,at:cleanAt(h+':'+String(mi).padStart(2,'0'))};
  }
  // primero la hora y luego, en lo que queda, lo que dura: «Médico a las 14h» no es «dura 4 h»; «Llamar 10 min a las 2»
  function parseAll(s){const q=parseAt(s);if(q.at&&q.t===s)return {t:s,min:0,at:q.at}; // solo la hora («a las 12h»): el texto, tal cual
    // solo hora y duración, sin nombre («a las 14 - 10 min»): el texto tal cual, con su hora y su tiempo
    const d=q.at&&q.t.match(/^\s*(\d{1,3})\s*(?:min|mins|minutos?|minutes?|['’′])\.?\s*$/i);if(d)return {t:s,min:clampMin(d[1]),at:q.at};
    const p=parseMin(q.t);return {t:p.t,min:p.min,at:q.at};}
  /* Carga el día; si ha cambiado de fecha, lo deja en blanco y guarda lo pendiente */
  /* ── Histórico: al cambiar de día, lo que quedó hecho se guarda (tareas suyas y actividades de Quico; las clases y
     citas no, que son de agenda). cris_dia_hist_v1 = {'AAAA-MM-DD':[{id, t, e?, m?: actividad, n?: minutos}]}, 60 días,
     viaja con la cuenta (con el id, dos aparatos que cambian de día a la vez no lo repiten) */
  const HK='cris_dia_hist_v1',HDAYS=60;
  function histRead(){try{const v=JSON.parse(localStorage.getItem(HK));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch(e){return {};}}
  function modDoneOn(mod,d){const k=modKey(mod,d);try{return !!k&&localStorage.getItem(k)==='1';}catch(e){return false;}}
  function histSave(d){
    if(!d||!/^\d{4}-\d{2}-\d{2}$/.test(d.day||'')||!Array.isArray(d.items))return;
    const done=d.items.filter(i=>i&&!i.cls&&(i.done||(i.mod&&modDoneOn(i.mod,d.day)))).map(i=>{
      const o={id:String(i.id||''),t:String(i.t||'').slice(0,160)};if(i.e)o.e=i.e;if(i.mod)o.m=i.mod;const n=i.min>0?i.min:(i.mod?actMin(i.mod,d.day):0);if(n)o.n=n;return o;});
    if(!done.length)return;
    const h=histRead();h[d.day]=done;
    Object.keys(h).sort().slice(0,-HDAYS).forEach(k=>{delete h[k];});
    try{localStorage.setItem(HK,JSON.stringify(h));}catch(e){}
  }
  function load(){
    let d=read();const today=day();
    if(!d)d={day:today,items:[],pending:[]};
    if(d.day!==today){
      histSave(d); // lo hecho ese día, al histórico
      // Pasan a «pendiente» las tareas propias sin terminar (no las rutinas de módulo, que son de cada día)
      const left=(d.items||[]).filter(i=>!i.done&&!i.mod).map(i=>({id:i.id,t:i.t,mod:null,e:i.e||'',done:false,min:i.min||0}));
      const seen=new Set();const pend=[...(d.pending||[]),...left].filter(i=>{if(seen.has(i.id))return false;seen.add(i.id);return true;}).slice(-MAX_PEND);
      d={day:today,items:[],pending:pend,timer:null,clsGone:[]};
      write(d);
    }
    if(!Array.isArray(d.items))d.items=[];if(!Array.isArray(d.pending))d.pending=[];
    return d;
  }
  function save(d){write(d);}
  /* Lo que lleva cada actividad de Quico, en minutos (para verlo y para el total del día). Lo de verdad cuando se sabe
     (tu rutina nocturna, la sesión de ejercicio de hoy, tus clases de hoy); si no, lo que suele llevar. Ella puede
     cambiarlo en «Editar» (i.min manda). 0 = sin tiempo */
  const ACT_MIN={trabajo:25,comida:30,intereses:15,meditar:10,calma:5,juego:5,eco1:3,eco2:5,eco3:5,eco4:10};
  function actMin(mod,ds){
    try{
      ds=/^\d{4}-\d{2}-\d{2}$/.test(ds||'')?ds:day();const d0=new Date(+ds.slice(0,4),+ds.slice(5,7)-1,+ds.slice(8,10));
      if(mod==='noche'){const c=JSON.parse(localStorage.getItem('cris_noche_cfg')||'{}'),m=+c.min;return c.v===3&&m>0?m:23;}
      if(mod==='pilates'){const x=JSON.parse(localStorage.getItem('cris_ex_today')||'null');return x&&x.d===ds&&+x.m>0?Math.round(+x.m):12;}
      // la zona de ese día (lun–vie) o el exprés del finde, con los minutos que suma el módulo de limpieza
      if(mod==='limpieza'){const g=d0.getDay(),m=JSON.parse(localStorage.getItem('cris_lim_mins')||'{}'),wk=g>=1&&g<=5;
        const v=+(wk?m[g]:m.express);return v>0?v:(wk?23:12);}
      if(mod==='clases'){if(!window.QCLASES||!QCLASES.hasData())return 0;
        const t0=new Date();t0.setHours(0,0,0,0);const off=Math.round((d0-t0)/864e5);
        return Math.round(QCLASES.day(off).filter(o=>!o.ad&&!o.hidden).reduce((s,o)=>s+Math.max(0,o.en-o.st),0)/6e4);}
    }catch(e){}
    return ACT_MIN[mod]||0;
  }
  /* Lo que lleva una cosa del día: su tiempo si se lo puso ella; si es de Quico, lo de la actividad; las de hora fija, nada */
  function itemMin(i){if(!i||i.cls)return 0;if(i.min>0)return i.min;return i.mod?actMin(i.mod):0;}
  function isDone(i){return !!i.done||(!!i.mod&&modDone(i.mod))||locked(i)||(!!i.cls&&!i.cls.ad&&i.cls.en<=Date.now());} // ad: «para ese día», sin hora
  /* Orden en pantalla: primero lo pendiente, lo hecho al final (orden estable) */
  /* Lo hecho en «Mi día» también se marca en la clase de la que vino la tarea */
  function linkDone(i,v){if(i&&i.ct&&window.QCLASES&&QCLASES.setTaskDone)try{QCLASES.setTaskDone(i.ct.occ,i.ct.id,v);}catch(e){}}
  function view(a){return [...a.filter(i=>!isDone(i)),...a.filter(i=>isDone(i))];}
  const API={
    day,modKey,isDone,locked,parseMin,parseAt,cleanAt,
    items(){return load().items;},
    /* Igual que items(), pero en el orden en que se ve */
    view(){return view(load().items);},
    pending(){return load().pending;},
    /* Añade una o varias cosas (texto con saltos de línea → una por línea).
       Devuelve cuántas se han añadido; lo que no cabe se devuelve en .rest */
    add(text,mod,e){
      const d=load();const lines=String(text||'').split(/\r?\n/).map(s=>clean(s.replace(/^\s*(?:[-*•·]|\d{1,2}[.)])\s+/,''))).filter(Boolean);
      if(mod){if(mod==='clase'||mod==='cita'||d.items.some(i=>i.mod===mod))return 0;d.items.push({id:newId(),t:lines[0]||'',mod,e:e||'',done:false,min:0});save(d);return 1;}
      const room=Math.max(0,MAX_LINES-d.items.length),take=lines.slice(0,room);
      take.forEach(s=>{const p=parseAll(s),it={id:newId(),t:p.t.slice(0,MAX_T),mod:null,e:'',done:false,min:p.min};if(p.at)it.at=p.at;d.items.push(it);});
      save(d);API.rest=lines.slice(take.length).join('\n');return take.length;
    },
    rest:'',
    /* Una tarea suya con emoji y tiempo (p. ej. las de «Mi mañana»); si ya está hoy (mismo texto), no se repite */
    addTask(text,e,min){const d=load(),tx=clean(text).slice(0,MAX_T),k=tx.toLowerCase();
      if(!tx||d.items.length>=MAX_LINES||d.items.some(i=>!i.mod&&String(i.t).toLowerCase()===k))return 0;
      d.items.push({id:newId(),t:tx,mod:null,e:e||'',done:false,min:clampMin(min)});save(d);return 1;},
    /* Una tarea que viene de una clase concreta (ct = {occ, id}): devuelve su id */
    addLinked(text,ct){const d=load();const p=parseMin(clean(text));if(!p.t||d.items.length>=MAX_LINES)return null;
      const it={id:newId(),t:p.t.slice(0,MAX_T),mod:null,e:'',done:false,min:p.min,ct};d.items.push(it);save(d);return it.id;},
    toggle(id){
      const d=load();const i=d.items.find(x=>x.id===id);
      if(!i){
        // La lista se pintó otro día: si la tarea quedó en pendientes, se da por hecha y sale de ahí
        const k=d.pending.findIndex(x=>x.id===id);if(k>=0){d.pending.splice(k,1);save(d);return true;}
        return;
      }
      if(locked(i))return true;
      const now=!isDone(i);i.done=now;
      // En las rutinas de módulo se mantiene la marca del módulo en sintonía
      const k=i.mod&&modKey(i.mod);if(k){try{if(now)localStorage.setItem(k,'1');else localStorage.removeItem(k);}catch(e){}}
      if(now&&d.timer&&d.timer.id===id)d.timer=null;
      save(d);linkDone(i,now);return now;
    },
    setDone(id,v){const d=load();const i=d.items.find(x=>x.id===id);if(!i)return;i.done=!!v;if(v&&d.timer&&d.timer.id===id)d.timer=null;save(d);linkDone(i,!!v);},
    /* Cambiar el texto de una tarea propia (vacío = no se cambia) */
    rename(id,text){const v=clean(text);const d=load();const i=d.items.find(x=>x.id===id);if(!i||i.mod||!v)return false;
      const p=parseAll(v);i.t=p.t.slice(0,MAX_T);if(p.min)i.min=p.min;if(p.at)i.at=p.at;save(d);return true;},
    /* Tiempo previsto de una tarea (0 = sin tiempo) */
    setMin(id,min){const d=load();const i=d.items.find(x=>x.id===id);if(!i)return;i.min=clampMin(min);save(d);},
    /* A qué hora la quiere hacer hoy («HH:MM»; vacío = sin hora). Las clases y citas ya llevan la suya */
    setAt(id,hhmm){const d=load();const i=d.items.find(x=>x.id===id);if(!i||i.cls)return;const v=cleanAt(hhmm);if(v)i.at=v;else delete i.at;save(d);},
    /* Esa hora, hoy, en milisegundos (0 si no tiene) */
    atMs(i){const v=i&&!i.cls?cleanAt(i.at):'';if(!v)return 0;const x=new Date();x.setHours(+v.slice(0,2),+v.slice(3),0,0);return x.getTime();},
    remove(id){const d=load(),it=d.items.find(x=>x.id===id);
      // una clase quitada a mano no vuelve a aparecer ese día
      if(it&&it.cls){d.clsGone=Array.isArray(d.clsGone)?d.clsGone:[];d.clsGone.push(it.cls.occ);}
      // tarea de una clase: sigue guardada en su clase y se puede volver a traer
      if(it&&it.ct&&window.QCLASES&&QCLASES.linkTask)try{QCLASES.linkTask(it.ct.occ,it.ct.id,null);}catch(e){}
      d.items=d.items.filter(x=>x.id!==id);if(d.timer&&d.timer.id===id)d.timer=null;save(d);},
    /* Clases de hoy (del calendario) → elementos del día, en orden de hora. Devuelve si cambió algo */
    syncClasses(list,src){
      src=src==='cita'?'cita':'clase'; // cada fuente (clases / citas del calendario) se sincroniza por separado
      const d=load(),gone=new Set(d.clsGone||[]);let ch=false;
      const want=(list||[]).filter(c=>c&&c.occ&&!gone.has(c.occ));
      // fuera las que ya no están en el calendario (anuladas o movidas a otro día)
      const ids=new Set(want.map(c=>c.occ));const before=d.items.length;
      d.items=d.items.filter(i=>!i.cls||(i.mod||'clase')!==src||ids.has(i.cls.occ));if(d.items.length!==before)ch=true;
      want.forEach(c=>{
        const ex=d.items.find(i=>i.cls&&i.cls.occ===c.occ);
        if(ex){if(ex.t!==c.name||ex.cls.st!==c.st||ex.cls.en!==c.en||ex.cls.l!==c.l||(c.e&&ex.e!==c.e)){ex.t=c.name;if(c.e)ex.e=c.e;ex.cls={...ex.cls,st:c.st,en:c.en,l:c.l||''};ch=true;}return;}
        // clases (mod 'clase') y citas del calendario (mod 'cita': tutorías…), con su hora
        const it={id:newId(),t:c.name,mod:src,e:c.e||'🎓',done:false,min:0,cls:{occ:c.occ,st:c.st,en:c.en,l:c.l||''}};
        // va antes de la primera clase más tardía; si no hay, detrás de la última clase o al principio
        const later=d.items.findIndex(i=>i.cls&&i.cls.st>c.st);
        if(later>=0)d.items.splice(later,0,it);
        else{let last=-1;d.items.forEach((i,k)=>{if(i.cls)last=k;});d.items.splice(last+1,0,it);}
        ch=true;
      });
      if(ch)save(d);return ch;
    },
    /* Una tutoría o cita de hoy, añadida a mano desde «＋ De Quico» (con su hora) */
    addTimed(c,src,auto){
      const d=load();if(!c||!c.occ||d.items.some(i=>i.cls&&i.cls.occ===c.occ))return 0;
      if(auto&&(d.clsGone||[]).indexOf(c.occ)>=0)return 0; // la quitaste tú de hoy: no vuelve sola
      const it={id:newId(),t:c.name,mod:src==='clase'?'clase':'cita',e:c.e||'📌',done:false,min:0,cls:{occ:c.occ,st:c.st,en:c.en,l:c.l||'',...(c.ad?{ad:true}:{})}};
      const later=d.items.findIndex(i=>i.cls&&i.cls.st>c.st);
      if(later>=0)d.items.splice(later,0,it);else d.items.push(it);
      save(d);return 1;
    },
    hasOcc(occ){return load().items.some(i=>i.cls&&i.cls.occ===occ);},
    /* Si la cita cambia o se borra en el calendario, el día también */
    updateOcc(occ,c){const d=load(),i=d.items.find(x=>x.cls&&x.cls.occ===occ);if(!i)return;
      if(c){i.t=c.name;i.cls={...i.cls,occ:c.occ||i.cls.occ,st:c.st,en:c.en,l:c.l||''}; // c.occ: la misma cita con id nuevo
        if(c.occ&&c.occ!==occ&&Array.isArray(d.clsGone))d.clsGone=d.clsGone.map(g=>g===occ?c.occ:g);}
      else d.items=d.items.filter(x=>x!==i);save(d);},
    /* Sube o baja entre las de su mismo estado (pendientes con pendientes), como se ve */
    move(id,dir){
      const d=load(),a=d.items,v=view(a),k=v.findIndex(x=>x.id===id);if(k<0)return;
      const done=isDone(v[k]),j=k+dir;if(j<0||j>=v.length||isDone(v[j])!==done)return;
      const ia=a.indexOf(v[k]),ib=a.indexOf(v[j]);[a[ia],a[ib]]=[a[ib],a[ia]];save(d);
    },
    /* Llevarla a un puesto (arrastrando): entre las de su mismo estado, como se ve (lo hecho siempre al final) */
    moveTo(id,to){
      const d=load(),v=view(d.items),k=v.findIndex(x=>x.id===id);if(k<0)return;
      const done=isDone(v[k]),first=v.findIndex(x=>isDone(x)===done),n=v.filter(x=>isDone(x)===done).length;
      to=Math.max(first,Math.min(first+n-1,Math.round(+to)||0));if(to===k)return;
      v.splice(to,0,v.splice(k,1)[0]);d.items=v;save(d);
    },
    canMove(id,dir){const v=view(load().items),k=v.findIndex(x=>x.id===id),j=k+dir;return k>=0&&j>=0&&j<v.length&&isDone(v[j])===isDone(v[k]);},
    bringPending(){const d=load();const have=new Set(d.items.map(i=>i.id));d.pending.forEach(p=>{if(!have.has(p.id))d.items.push({...p,done:false});});d.pending=[];save(d);},
    bringOne(id){const d=load();const k=d.pending.findIndex(p=>p.id===id);if(k<0)return;const p=d.pending.splice(k,1)[0];if(!d.items.some(i=>i.id===p.id))d.items.push({...p,done:false});save(d);},
    /* Descartar se puede deshacer (se guarda la copia hasta el próximo descarte) */
    dropPending(){const d=load();d.dropped=d.pending;d.pending=[];save(d);},
    undoDrop(){const d=load();if(!Array.isArray(d.dropped))return;const have=new Set(d.pending.map(p=>p.id));d.pending=[...d.dropped.filter(p=>!have.has(p.id)),...d.pending];d.dropped=null;save(d);},
    get(id){return load().items.find(x=>x.id===id)||null;},
    /* Primera tarea propia sin hacer, en el orden en que se ve (para el temporizador de Trabajo) */
    nextTask(){return view(load().items).find(i=>!i.mod&&!isDone(i))||null;},
    /* Minutos previstos de lo que queda por hacer */
    // lo que queda por hacer: tareas y actividades (las clases y citas tienen su hora y no se suman)
    totalMin(){return load().items.filter(i=>!isDone(i)&&!i.cls&&i.mod!=='clases').reduce((s,i)=>s+itemMin(i),0);},
    actMin,itemMin,
    /* Los días anteriores con lo hecho, del más reciente al más antiguo: [{day, items:[{t,e,m,n}]}] */
    history(){const h=histRead();return Object.keys(h).filter(k=>k<day()).sort().reverse().map(k=>({day:k,items:Array.isArray(h[k])?h[k]:[]}));},
    /* ── Temporizador: {id (o null), min, end (ms), fired} ── */
    timer(){const tm=load().timer;return tm&&tm.end?tm:null;},
    startTimer(id,min){const d=load();min=clampMin(min)||15;d.timer={id:id||null,min,end:Date.now()+min*60000,fired:false};save(d);return d.timer;},
    addTime(min){const d=load();if(!d.timer)return null;const base=Math.max(Date.now(),d.timer.end);d.timer.end=base+min*60000;
      d.timer.min=Math.max(1,Math.round((d.timer.end-Date.now())/60000)); // el anillo vuelve a empezar con el tiempo que queda
      d.timer.fired=false;save(d);return d.timer;},
    stopTimer(){const d=load();if(d.timer){d.timer=null;save(d);}},
    /* Solo quien llega primero al final avisa (inicio y Trabajo comparten la lista) */
    claimEnd(){const d=load(),tm=d.timer;if(!tm||tm.fired||Date.now()<tm.end)return false;tm.fired=true;save(d);
      // una sesión de foco completa cuenta como «Trabajo» hecho hoy (como antes)
      try{localStorage.setItem(modKey('trabajo'),'1');}catch(e){}return true;},
    fmtMin(m){m=Math.round(m||0);const h=Math.floor(m/60),r=m%60;return h?(h+' h'+(r?' '+r+' min':'')):r+' min';},
    /* Hora a la que acabarías si empiezas ahora */
    endAt(m,lang){try{return new Date(Date.now()+m*60000).toLocaleTimeString(lang||undefined,{hour:'2-digit',minute:'2-digit'});}catch(e){return '';}}
  };
  window.QDIA=API;
})();
