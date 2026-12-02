/* ─── TU CUENTA: el mismo Quico en todos tus dispositivos ───
   Entras con tu email y una contraseña. De los dos sale, EN EL MÓVIL, una clave secreta
   (PBKDF2, 600.000 vueltas: lento a propósito para que adivinar contraseñas cueste):
   · con ella se cifra todo (AES-GCM) antes de salir del móvil: el servidor solo guarda un paquete ilegible;
   · su resumen (SHA-256) es el nombre del paquete en el servidor.
   La contraseña no sale nunca del móvil y no se guarda: solo la clave que sale de ella.
   Sincronizar: cada clave de Quico (cris_*, lim-*) lleva la hora de su último cambio. Se junta
   «a tres bandas» con lo último que este aparato y el servidor tuvieron en común (base): lo que
   solo cambió un lado gana; si cambiaron los dos, los datos con forma (Mi día, calendario…) se
   juntan por campo y por id, y lo demás se queda con el cambio más reciente. Lo borrado viaja
   como «borrado» (y se olvida a los 60 días).
   Sola: el inicio vigila cada cambio (watch) y sube a los pocos segundos; pregunta de vez en
   cuando con un «¿hay algo nuevo?» barato (have: rev) que no baja nada si no lo hay.
   Cambiar la contraseña (desde un dispositivo donde ya estás dentro): los datos pasan a la
   clave nueva y el paquete viejo queda marcado como «se mudó»; los demás dispositivos piden
   entrar otra vez.
   Desde GitHub Pages (sin funciones propias) se usa el servidor de Quico en Netlify.
   Estado propio (no se sincroniza): cris_sync_v1 = {s, k, rev, base:{clave:valor}, at, email}
   y cris_sync_d = {clave: hora del último cambio aquí que aún no ha subido} */
(function(){
  const SK='cris_sync_v1';
  const REMOTE='https://fantastic-arithmetic-ef000d.netlify.app/api/sync';
  const API=/(^|\.)github\.io$/.test(location.hostname)?REMOTE:'api/sync';
  const ITER=600000;
  const DK='cris_sync_d',TOMB=60*864e5;
  // propias de cada aparato: estado de la cuenta, marcas de «ya avisé», pantalla fija y cachés que cada uno rehace
  const SKIP=new Set([SK,DK,'cris_ag_rem_v1','cris_pantalla','cris_notif_local','cris_clases_cache_v1','cris_clases_err_v1','cris_clases_rem','cris_clases_setup','cris_cal_setup']);
  const mine=k=>k&&(k.indexOf('cris_')===0||k.indexOf('lim-')===0)&&!SKIP.has(k);
  function st(){try{const v=JSON.parse(localStorage.getItem(SK));return v&&typeof v==='object'?v:null;}catch(e){return null;}}
  function save(v){try{if(v)localStorage.setItem(SK,JSON.stringify(v));else localStorage.removeItem(SK);}catch(e){}}
  function snap(){const o={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(mine(k))o[k]=localStorage.getItem(k);}return o;}
  const b64=u=>btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const unb64=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';return Uint8Array.from(atob(s),c=>c.charCodeAt(0));};
  // cifrado por trozos para no reventar la pila con datos grandes
  const toB64=bytes=>{let s='';const n=0x8000;for(let i=0;i<bytes.length;i+=n)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+n));return btoa(s);};
  const fromB64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const normEmail=e=>String(e||'').trim().toLowerCase();
  async function keyOf(s){return crypto.subtle.importKey('raw',unb64(s),'AES-GCM',false,['encrypt','decrypt']);}
  async function hashOf(s){const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('quico-sync:'+s));return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('');}
  async function secretOf(email,pw){
    const te=new TextEncoder(),base=await crypto.subtle.importKey('raw',te.encode(pw),'PBKDF2',false,['deriveBits']);
    return b64(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:te.encode('quico-account:'+normEmail(email)),iterations:ITER},base,256));
  }
  async function enc(s,obj){const iv=crypto.getRandomValues(new Uint8Array(12));const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},await keyOf(s),new TextEncoder().encode(JSON.stringify(obj)));return {iv:toB64(iv),ct:toB64(new Uint8Array(ct))};}
  async function dec(s,iv,ct){const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(iv)},await keyOf(s),fromB64(ct));return JSON.parse(new TextDecoder().decode(pt));}
  // text/plain: petición «simple», sin pregunta previa de CORS (también desde GitHub Pages)
  // keepalive (para terminar al cerrar la app) solo admite cuerpos pequeños: con más de 64 KB el navegador la rechaza
  async function call(body,keepalive){
    const txt=JSON.stringify(body);
    const r=await fetch(API,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:txt,cache:'no-store',keepalive:!!keepalive&&txt.length<60000});
    let j=null;try{j=await r.json();}catch(e){}
    if(!r.ok&&r.status!==409)throw Object.assign(new Error('http'),{status:r.status,body:j});
    return {status:r.status,body:j||{}};
  }
  const errOf=e=>navigator.onLine===false?'offline':(e&&e.status===404?'noserver':'net');
  /* ── Cambios hechos aquí: cuándo (para «gana el más reciente») y aviso al inicio para subirlos ── */
  let applying=false,onCh=null;
  function dirty(){try{return JSON.parse(localStorage.getItem(DK))||{};}catch(e){return {};}}
  function touch(k){if(applying||!mine(k))return;const d=dirty();d[k]=Date.now();try{localStorage.setItem(DK,JSON.stringify(d));}catch(e){}if(onCh)try{onCh(k);}catch(e){}}
  /* Vigila lo que se guarda en este aparato: en esta página (setItem/removeItem) y en los módulos (evento storage) */
  function watch(cb){
    onCh=cb;if(watch.on)return;watch.on=1;
    const P=Storage.prototype,si=P.setItem,ri=P.removeItem;
    P.setItem=function(k,v){const old=this===localStorage?this.getItem(k):null;const r=si.apply(this,arguments);if(this===localStorage&&old!==String(v))touch(String(k));return r;};
    P.removeItem=function(k){const had=this===localStorage&&this.getItem(k)!==null;const r=ri.apply(this,arguments);if(had)touch(String(k));return r;};
    window.addEventListener('storage',e=>{if(e.storageArea===localStorage&&e.key&&e.oldValue!==e.newValue)touch(e.key);});
  }
  /* Juntar a tres bandas: b = lo común, l = aquí, r = el otro aparato. Objetos por campo, listas con id por elemento;
     en lo demás, si cambiaron los dos, gana el más reciente (ln = el de aquí es más reciente) */
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const isO=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
  const idArr=x=>Array.isArray(x)&&x.every(i=>isO(i)&&i.id!=null);
  function m3(b,l,r,ln){
    if(same(l,r))return l;if(same(l,b))return r;if(same(r,b))return l;
    if(isO(l)&&isO(r)){const bo=isO(b)?b:{},o={};
      new Set([...Object.keys(l),...Object.keys(r)]).forEach(k=>{const v=m3(bo[k],l[k],r[k],ln);if(v!==undefined)o[k]=v;});return o;}
    if(idArr(l)&&idArr(r)){const by=a=>{const m=new Map();if(idArr(a))a.forEach(i=>m.set(String(i.id),i));return m;};
      const B=by(b),Lm=by(l),R=by(r),out=[];
      [...Lm.keys(),...[...R.keys()].filter(k=>!Lm.has(k))].forEach(id=>{const v=m3(B.get(id),Lm.get(id),R.get(id),ln);if(v!==undefined)out.push(v);});
      return out;}
    return ln?l:r;
  }
  function mergeVal(bv,lv,rv,ln){
    if(lv===null||rv===null)return ln?lv:rv; // borrado en un lado y cambiado en el otro: el más reciente
    const P=x=>{if(x===null)return undefined;try{return JSON.parse(x);}catch(e){return undefined;}};
    const l=P(lv),r=P(rv);
    if((isO(l)&&isO(r))||(idArr(l)&&idArr(r)))return JSON.stringify(m3(P(bv),l,r,ln));
    return ln?lv:rv;
  }
  let busy=null,again=false;
  /* Junta lo de este aparato con lo del servidor. Devuelve {ok, changed: cuántas claves llegaron, keys} */
  async function sync(opt){
    if(!(st()||{}).s)return {ok:false,err:'nolink'};
    if(busy){again=true;return busy;}
    busy=(async()=>{
      const got=new Set();
      for(let attempt=0;attempt<4;attempt++){
        const S=st();if(!S||!S.s)return {ok:false,err:'nolink'};
        const B=S.base||{},L0=snap();
        const local=[...new Set([...Object.keys(L0),...Object.keys(B)])].some(k=>mine(k)&&L0[k]!==B[k]);
        // sin cambios aquí: «¿hay algo nuevo desde rev?» (si no, el servidor no manda el paquete)
        const g=await call({a:'get',k:S.k,have:!local&&S.rev?S.rev:undefined});
        if(g.body&&g.body.same){S.at=Date.now();save(S);return {ok:true,changed:got.size,keys:[...got]};}
        const remote=g.body&&g.body.ct?await dec(S.s,g.body.iv,g.body.ct):{v:1,keys:{}};
        // la contraseña se cambió en otro dispositivo: hay que entrar otra vez
        if(remote.moved){save({email:S.email,relogin:true});return {ok:false,err:'relogin'};}
        const rrev=g.body&&g.body.rev||0,now=Date.now(),L=snap(),D=dirty(),keys=remote.keys||{},nb={},push=new Set();
        applying=true;
        try{
          new Set([...Object.keys(L),...Object.keys(B),...Object.keys(keys)]).forEach(k=>{
            if(!mine(k))return;
            const lv=k in L?L[k]:null,bv=k in B?B[k]:null,re=keys[k],rv=re?re.v:null,tl=D[k]||now;
            const lc=lv!==bv,rc=rv!==bv;
            const fin=!rc?lv:!lc?rv:lv===rv?lv:mergeVal(bv,lv,rv,tl>=(re&&re.t||0));
            if(fin!==rv){keys[k]={v:fin,t:fin===lv?tl:now};push.add(k);}
            if(fin!==lv){if(fin===null)localStorage.removeItem(k);else try{localStorage.setItem(k,fin);}catch(e){}got.add(k);}
            if(fin!==null)nb[k]=fin;
          });
        }finally{applying=false;}
        // lo que llegó ya es común; lo que hay que subir sigue contando como «cambio de aquí» hasta que suba
        const fb={...nb};push.forEach(k=>{if(k in B)fb[k]=B[k];else delete fb[k];});
        S.base=fb;save(S);
        if(push.size||!rrev){
          Object.keys(keys).forEach(k=>{if(!mine(k)||(keys[k].v===null&&now-(keys[k].t||0)>TOMB))delete keys[k];});
          const e=await enc(S.s,{v:1,keys});
          const p=await call({a:'put',k:S.k,rev:rrev,iv:e.iv,ct:e.ct},opt&&opt.keepalive);
          if(p.status===409)continue; // otro aparato guardó a la vez: se vuelve a juntar
          const S2=st()||S;S2.rev=p.body.rev;S2.base=nb;S2.at=Date.now();save(S2);
          // ya subido: se olvida su hora, salvo que haya vuelto a cambiar mientras subía
          const D2=dirty();push.forEach(k=>{if(D2[k]===D[k])delete D2[k];});try{localStorage.setItem(DK,JSON.stringify(D2));}catch(e){}
        }else{S.rev=rrev;S.at=Date.now();save(S);}
        if(got.size)try{window.dispatchEvent(new CustomEvent('quico-sync',{detail:{changed:got.size,keys:[...got]}}));}catch(e){}
        return {ok:true,changed:got.size,keys:[...got]};
      }
      return {ok:false,err:'busy'};
    })().catch(e=>({ok:false,err:errOf(e)})).finally(()=>{busy=null;if(again){again=false;setTimeout(()=>sync(),50);}});
    return busy;
  }
  /* ¿Hay cambios de aquí sin subir? */
  function pending(){const S=st();if(!S||!S.s)return false;const B=S.base||{},L=snap();return Object.keys(L).some(k=>L[k]!==B[k])||Object.keys(B).some(k=>mine(k)&&!(k in L));}
  const API_OBJ={
    linked(){const S=st();return !!(S&&S.s);},
    email(){const S=st();return S&&S.email||'';},
    needsRelogin(){const S=st();return !!(S&&S.relogin);},
    lastSync(){const S=st();return S&&S.at||0;},
    /* ¿Hay servidor? */
    async available(){try{const r=await call({a:'get',k:'0'.repeat(64)});return r.status===200;}catch(e){return false;}},
    /* Entrar con email y contraseña. Si no hay datos con esa combinación devuelve err:'no_account'
       (puede ser un error al escribir); con create:true crea la cuenta con los datos de este móvil.
       Al entrar, lo que existe en los dos sitios lo manda la cuenta; lo que solo tiene este móvil se suma. */
    async login(email,pw,create){
      try{
        const s=await secretOf(email,pw),k=await hashOf(s),g=await call({a:'get',k});
        const remote=g.body&&g.body.ct?await dec(s,g.body.iv,g.body.ct):null;
        if(remote&&remote.moved)return {ok:false,err:'old_password'};
        if(!remote&&!create)return {ok:false,err:'no_account'};
        const L=snap(),base={};
        if(remote)Object.keys(L).forEach(x=>{if(remote.keys&&remote.keys[x])base[x]=L[x];});
        save({s,k,rev:0,base,at:0,email:normEmail(email)});
        const res=await sync();return {ok:res.ok,changed:res.changed||0,err:res.err,created:!remote};
      }catch(e){return {ok:false,err:errOf(e)};}
    },
    /* Cambiar la contraseña desde un dispositivo donde ya estás dentro (sirve también si la olvidaste) */
    async changePassword(pw){
      const S=st();if(!S||!S.s||!S.email)return {ok:false,err:'nolink'};
      try{
        const r=await sync();if(!r.ok)return r;
        const s=await secretOf(S.email,pw),k=await hashOf(s);
        if(k===S.k)return {ok:true};
        const g=await call({a:'get',k});if(g.body&&g.body.ct)return {ok:false,err:'exists'};
        const now=Date.now(),L=snap(),keys={};Object.keys(L).forEach(x=>{keys[x]={v:L[x],t:now};});
        const e=await enc(s,{v:1,keys}),p=await call({a:'put',k,rev:0,iv:e.iv,ct:e.ct});
        if(p.status!==200)return {ok:false,err:'busy'};
        // el paquete viejo avisa a los demás dispositivos de que la contraseña cambió
        const g0=await call({a:'get',k:S.k}),m=await enc(S.s,{v:1,moved:true});
        await call({a:'put',k:S.k,rev:g0.body&&g0.body.rev||0,iv:m.iv,ct:m.ct});
        save({s,k,rev:p.body.rev,base:L,at:now,email:S.email});
        return {ok:true};
      }catch(e){return {ok:false,err:errOf(e)};}
    },
    sync,watch,pending,
    _m3:m3,
    /* Salir en este dispositivo (los datos se quedan aquí; la cuenta sigue en los demás) */
    unlink(){save(null);}
  };
  window.QSYNC=API_OBJ;
})();
