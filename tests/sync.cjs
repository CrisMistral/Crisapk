/* Sincronización entre dos aparatos (móvil y tablet), con el shared/sync.js y shared/dia.js REALES y el
   netlify/functions/sync.mjs REAL sobre un Netlify Blobs de mentira. Datos y cuenta inventados.
   Cada caso es un fallo que existió: cambios perdidos durante la subida, lo recibido tomado por propio,
   «gana el último que sincroniza», Mi día borrado al cambiar de día, keepalive con paquetes grandes,
   claves de cada aparato que viajaban, dos subidas a la vez, borrados que no se olvidan. */
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), { pathToFileURL } = require('url');
const { abrir, igual, cierto } = require('./lib.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* Netlify Blobs de mentira, con etag y escritura condicional (onlyIfMatch / onlyIfNew) */
function blobs(modo) {
  const stores = new Map(); let n = 0;
  blobs.viejo = false;
  globalThis.__quicoBlobs = { getStore({ name }) {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      async get(k, o) { await sleep(2); const v = m.get(k); return v == null ? null : (o && o.type === 'json' ? JSON.parse(v.d) : v.d); },
      async getWithMetadata(k, o) { await sleep(2); const v = m.get(k); return v == null ? null : { data: o && o.type === 'json' ? JSON.parse(v.d) : v.d, etag: v.e }; },
      async setJSON(k, v, o = {}) { await sleep(5); const cur = m.get(k);
        if (blobs.viejo) { m.set(k, { d: JSON.stringify(v), e: 'e' + (++n) }); return undefined; } // como @netlify/blobs 8.x: ni condición ni respuesta
        if ((o.onlyIfMatch && (!cur || cur.e !== o.onlyIfMatch)) || (o.onlyIfNew && cur)) return { modified: false };
        m.set(k, { d: JSON.stringify(v), e: 'e' + (++n) }); return { modified: true }; },
      async delete(k) { m.delete(k); },
      async list() { return { blobs: [...m.keys()].map((key) => ({ key })) }; },
    };
  } };
  return stores;
}
async function servidor(ROOT) {
  const src = fs.readFileSync(path.join(ROOT, 'netlify/functions/sync.mjs'), 'utf8')
    .replace("import { getStore } from '@netlify/blobs';", 'const { getStore } = globalThis.__quicoBlobs;');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'quico-sync-')), 'sync.mjs');
  fs.writeFileSync(f, src);
  return (await import(pathToFileURL(f).href)).default;
}

/* Un aparato: su propio localStorage (con Storage.prototype, como en el navegador) y el sync.js real */
function aparato(ROOT, handler, nombre) {
  const SRC = fs.readFileSync(path.join(ROOT, 'shared/sync.js'), 'utf8'), DIA = fs.readFileSync(path.join(ROOT, 'shared/dia.js'), 'utf8');
  const dev = { nombre, hooks: {}, puts: [], gets: [], eventos: [], cambios: [] };
  const ctx = { location: { hostname: 'localhost' }, navigator: { onLine: true }, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob, console, setTimeout, clearTimeout, Date };
  vm.createContext(ctx);
  vm.runInContext(`class Storage { constructor(){ this._m = new Map(); } get length(){ return this._m.size; } key(i){ return [...this._m.keys()][i] ?? null; }
    getItem(k){ return this._m.has(k) ? this._m.get(k) : null; } setItem(k, v){ this._m.set(String(k), String(v)); } removeItem(k){ this._m.delete(String(k)); } }
    var localStorage = new Storage(); var window = this; var _ev = {};
    function addEventListener(t, f){ (_ev[t] = _ev[t] || []).push(f); }
    function dispatchEvent(e){ (_ev[e.type] || []).forEach((f) => f(e)); }
    class CustomEvent { constructor(t, o){ this.type = t; this.detail = o && o.detail; } }`, ctx);
  ctx.fetch = async (url, init) => {
    const body = init.body, o = JSON.parse(body);
    if (o.a === 'put') dev.puts.push({ n: body.length, keepalive: !!init.keepalive }); else dev.gets.push(o);
    // regla del navegador: keepalive con 64 KB o más → error de red
    if (init.keepalive && Buffer.byteLength(body) >= 65536) throw new TypeError('Failed to fetch');
    await sleep(3);
    if (o.a === 'put' && dev.hooks.antesDePut) { const h = dev.hooks.antesDePut; dev.hooks.antesDePut = null; await h(); }
    if (o.a === 'put' && dev.hooks.fallaPut) throw new TypeError('Failed to fetch');
    const res = await handler(new Request('http://x/api/sync', { method: 'POST', body }));
    const txt = await res.text();
    return { ok: res.ok, status: res.status, json: async () => JSON.parse(txt) };
  };
  vm.runInContext(SRC, ctx); vm.runInContext(DIA, ctx);
  ctx.addEventListener('quico-sync', (e) => dev.eventos.push(e.detail));
  dev.ctx = ctx; dev.Q = ctx.QSYNC; dev.D = ctx.QDIA; dev.ls = ctx.localStorage;
  dev.Q.watch((k) => dev.cambios.push(k));
  dev.set = (k, v) => ctx.localStorage.setItem(k, v);
  dev.get = (k) => ctx.localStorage.getItem(k);
  dev.dia = (o) => ctx.localStorage.setItem('cris_dia_v1', JSON.stringify(o));
  dev.leeDia = () => JSON.parse(ctx.localStorage.getItem('cris_dia_v1'));
  return dev;
}

module.exports = async ({ ROOT, browser, base, fail, ok }) => {
  blobs();
  const handler = await servidor(ROOT);
  let cuenta = 0;
  const pareja = async () => {
    const email = `prueba${++cuenta}@ejemplo.com`, pw = 'contrasena-de-prueba';
    const m = aparato(ROOT, handler, 'móvil'), t = aparato(ROOT, handler, 'tablet');
    igual(fail, 'entrar en el móvil (cuenta nueva)', (await m.Q.login(email, pw, true)).ok, true);
    igual(fail, 'entrar en la tablet', (await t.Q.login(email, pw, false)).ok, true);
    return { m, t };
  };
  const hoy = (() => { const d = new Date(), p = (x) => String(x).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
  const item = (id, t) => ({ id, t, mod: null, e: '', done: false, min: 0 });

  // 1. Lo básico, y que «watch» ve los cambios de aquí pero no lo que llega
  { const { m, t } = await pareja();
    m.cambios.length = 0; m.set('cris_name_x', 'hola');
    igual(fail, 'watch avisa de un cambio hecho aquí', m.cambios, ['cris_name_x']);
    cierto(fail, 'hay algo sin subir', m.Q.pending());
    await m.Q.sync(); cierto(fail, 'subido: ya no queda nada pendiente', !m.Q.pending());
    t.cambios.length = 0; const r = await t.Q.sync();
    igual(fail, 'la tablet lo recibe', [t.get('cris_name_x'), r.changed], ['hola', 1]);
    igual(fail, 'y avisa de qué claves llegaron', t.eventos.pop().keys, ['cris_name_x']);
    igual(fail, 'lo que llega no cuenta como cambio de aquí', t.cambios, []);
    t.gets.length = 0; const r2 = await t.Q.sync();
    igual(fail, 'sin novedades: «¿hay algo nuevo?» barato (sin bajar el paquete)', [r2.ok, t.gets[0].have > 0], [true, true]);
    m.ls.removeItem('cris_name_x'); await m.Q.sync(); await t.Q.sync();
    igual(fail, 'borrar en un aparato lo borra en el otro', t.get('cris_name_x'), null);
  }

  // 2. Un cambio hecho MIENTRAS se sube no se pierde
  { const { m, t } = await pareja();
    m.set('cris_a', '1');
    m.hooks.antesDePut = async () => { m.set('cris_b', 'durante'); };
    await m.Q.sync();
    cierto(fail, 'lo cambiado durante la subida sigue pendiente', m.Q.pending());
    await m.Q.sync(); await t.Q.sync();
    igual(fail, 'y llega en la siguiente', [t.get('cris_a'), t.get('cris_b')], ['1', 'durante']);
  }

  // 3. Si la subida falla, lo recibido no se toma por «mío» ni pisa lo nuevo del otro
  { const { m, t } = await pareja();
    t.set('cris_k', 'tablet-1'); await t.Q.sync();
    m.set('cris_otra', 'x'); m.hooks.fallaPut = true;
    await m.Q.sync(); m.hooks.fallaPut = false;
    igual(fail, 'el móvil recibió lo de la tablet aunque su subida fallara', m.get('cris_k'), 'tablet-1');
    t.set('cris_k', 'tablet-2'); await t.Q.sync();
    await m.Q.sync(); await t.Q.sync();
    igual(fail, 'lo nuevo de la tablet gana (no lo pisa lo que el móvil recibió antes)', [m.get('cris_k'), t.get('cris_k'), t.get('cris_otra')], ['tablet-2', 'tablet-2', 'x']);
  }

  // 4. Los dos cambian lo mismo: gana el cambio más reciente, no el último en sincronizar
  { const { m, t } = await pareja();
    t.set('cris_lang', 'en'); await sleep(15); m.set('cris_lang', 'fr');
    await m.Q.sync(); await t.Q.sync(); await m.Q.sync();
    igual(fail, 'gana el cambio más reciente (el del móvil) aunque la tablet sincronice después', [m.get('cris_lang'), t.get('cris_lang')], ['fr', 'fr']);
  }

  // 5. Mi día: lo apuntado en los dos aparatos se junta (por tarea)
  { const { m, t } = await pareja();
    m.dia({ day: hoy, items: [item('a', 'Comprar pan')], pending: [] }); await m.Q.sync(); await t.Q.sync();
    const dm = m.leeDia(); dm.items.push(item('m1', 'Llamar')); m.dia(dm);
    const dt = t.leeDia(); dt.items.push(item('t1', 'Regar')); dt.items[0].done = true; t.dia(dt);
    await m.Q.sync(); await t.Q.sync(); await m.Q.sync();
    const a = m.leeDia(), b = t.leeDia();
    igual(fail, 'Mi día junta las tareas de los dos', a.items.map((i) => i.id).sort(), ['a', 'm1', 't1']);
    igual(fail, 'y lo marcado como hecho en la tablet sigue hecho', a.items.find((i) => i.id === 'a').done, true);
    igual(fail, 'los dos aparatos quedan iguales', JSON.stringify(a), JSON.stringify(b));
    // borrar una tarea en un aparato mientras el otro añade otra
    const c = m.leeDia(); c.items = c.items.filter((i) => i.id !== 'm1'); m.dia(c);
    const d = t.leeDia(); d.items.push(item('t2', 'Leer')); t.dia(d);
    await t.Q.sync(); await m.Q.sync(); await t.Q.sync();
    igual(fail, 'borrar en uno y añadir en otro: se hacen las dos cosas', t.leeDia().items.map((i) => i.id).sort(), ['a', 't1', 't2']);
  }

  // 6. Cambio de día: el primer vistazo del móvil no borra lo que ya apuntó en la tablet
  { const { m, t } = await pareja();
    m.dia({ day: '2000-01-01', items: [item('v', 'De ayer')], pending: [] }); await m.Q.sync(); await t.Q.sync();
    t.D.items(); const dt = t.leeDia(); dt.items.push(item('n', 'Nueva de hoy')); t.dia(dt); await t.Q.sync();
    m.D.items(); // el móvil abre: día nuevo en blanco (lo de ayer, a pendientes)
    await m.Q.sync(); await t.Q.sync();
    igual(fail, 'al cambiar de día, lo apuntado hoy en la tablet sigue en el móvil', m.leeDia().items.map((i) => i.id), ['n']);
    igual(fail, 'y lo de ayer sin hacer está en pendientes una sola vez', m.leeDia().pending.map((i) => i.id), ['v']);
  }

  // 6b. Histórico: los dos aparatos cambian de día por su cuenta (cada uno guarda lo hecho ayer) → al juntarse, nada repetido
  { const { m, t } = await pareja();
    m.dia({ day: '2000-01-01', items: [{ ...item('h1', 'Comprar fruta'), done: true, min: 15 }, { ...item('h2', 'Regar'), done: true }], pending: [] });
    await m.Q.sync(); await t.Q.sync();
    m.D.items(); t.D.items(); // los dos abren el día nuevo antes de volver a sincronizar
    // en la tablet, otro cálculo de los minutos: con el id de cada tarea se juntan igual (antes salían dos «Comprar fruta»)
    const ht = JSON.parse(t.get('cris_dia_hist_v1')); ht['2000-01-01'][0].n = 20; t.set('cris_dia_hist_v1', JSON.stringify(ht));
    await m.Q.sync(); await t.Q.sync(); await m.Q.sync();
    const h = JSON.parse(m.get('cris_dia_hist_v1'))['2000-01-01'];
    igual(fail, 'histórico: dos aparatos que cambian de día a la vez no repiten nada', h.map((x) => x.id).sort(), ['h1', 'h2']);
    igual(fail, 'y los dos quedan iguales', m.get('cris_dia_hist_v1'), t.get('cris_dia_hist_v1'));
  }

  // 7. Paquete grande y app que se cierra: la subida no usa keepalive si no cabe (y funciona)
  { const { m, t } = await pareja();
    m.set('cris_grande', 'x'.repeat(90000));
    const r = await m.Q.sync({ keepalive: true });
    igual(fail, 'paquete de más de 64 KB al cerrar la app: se sube igual', r.ok, true);
    igual(fail, 'sin keepalive (que no admite tanto)', m.puts[m.puts.length - 1].keepalive, false);
    await t.Q.sync(); igual(fail, 'y llega', (t.get('cris_grande') || '').length, 90000);
  }

  // 8. Lo que es de cada aparato no viaja
  { const { m, t } = await pareja();
    ['cris_notif_local', 'cris_pantalla', 'cris_clases_cache_v1', 'cris_sync_d'].forEach((k) => m.set(k, k === 'cris_sync_d' ? '{}' : '1'));
    m.set('cris_notif', '{"on":true,"m":"07:00"}'); await m.Q.sync(); await t.Q.sync();
    igual(fail, 'marcas de avisos, pantalla fija y caché de clases se quedan en su aparato', ['cris_notif_local', 'cris_pantalla', 'cris_clases_cache_v1'].map((k) => t.get(k)), [null, null, null]);
    igual(fail, 'los ajustes de avisos sí viajan', t.get('cris_notif'), '{"on":true,"m":"07:00"}');
  }

  // 9. Servidor: dos subidas a la vez con el mismo rev no pasan las dos
  { const { m } = await pareja();
    const S = JSON.parse(m.get('cris_sync_v1'));
    const put = () => handler(new Request('http://x/api/sync', { method: 'POST', body: JSON.stringify({ a: 'put', k: S.k, rev: S.rev, iv: 'AAAAAAAAAAAAAAAA', ct: 'BBBB' }) })).then((r) => r.status);
    const st = await Promise.all([put(), put()]);
    igual(fail, 'dos subidas a la vez: una entra y la otra tiene que volver a juntar', st.sort(), [200, 409]);
  }

  // 10. Los dos aparatos suben a la vez cosas distintas: no se pierde ninguna
  { const { m, t } = await pareja();
    m.set('cris_p', 'móvil'); t.set('cris_q', 'tablet');
    await Promise.all([m.Q.sync(), t.Q.sync()]); await m.Q.sync(); await t.Q.sync();
    igual(fail, 'subidas a la vez: llegan las dos', [m.get('cris_q'), t.get('cris_p')], ['tablet', 'móvil']);
  }

  // 11. La mezcla a tres bandas, suelta
  { const { m } = await pareja(); const m3 = m.Q._m3;
    igual(fail, 'objetos: cada campo de su lado', m3({ a: 1, b: 1 }, { a: 2, b: 1 }, { a: 1, b: 3 }, true), { a: 2, b: 3 });
    igual(fail, 'mismo campo en los dos: el más reciente', m3({ a: 1 }, { a: 2 }, { a: 3 }, false), { a: 3 });
  }
  // 13. Con una librería de almacenamiento sin escrituras condicionales, dos subidas a la vez tampoco se pisan
  { blobs.viejo = true; const { m, t } = await pareja();
    m.set('cris_p2', 'móvil'); t.set('cris_q2', 'tablet');
    await Promise.all([m.Q.sync(), t.Q.sync()]); await m.Q.sync(); await t.Q.sync(); await m.Q.sync();
    igual(fail, 'sin escritura condicional: las dos subidas llegan igual', [m.get('cris_q2'), t.get('cris_p2'), m.get('cris_p2'), t.get('cris_q2')], ['tablet', 'móvil', 'móvil', 'tablet']);
    blobs.viejo = false;
  }

  // 14. Listas sin id: días de regla (por su inicio) y volcado de ideas (por contenido)
  { const { m, t } = await pareja();
    m.set('cris_cal_x', JSON.stringify({ ev: [], per: [{ s: '2030-01-01', e: null }] })); m.set('cris_volcado_x', JSON.stringify([{ t: 'idea A' }]));
    await m.Q.sync(); await t.Q.sync();
    m.set('cris_cal_x', JSON.stringify({ ev: [], per: [{ s: '2030-01-01', e: null }, { s: '2030-01-29', e: null }] }));
    m.set('cris_volcado_x', JSON.stringify([{ t: 'idea A' }, { t: 'idea móvil' }]));
    t.set('cris_cal_x', JSON.stringify({ ev: [], per: [{ s: '2030-01-01', e: '2030-01-05' }] }));
    t.set('cris_volcado_x', JSON.stringify([{ t: 'idea A' }, { t: 'idea tablet' }]));
    await m.Q.sync(); await t.Q.sync(); await m.Q.sync();
    igual(fail, 'regla: el fin corregido en la tablet y la regla nueva del móvil, las dos', JSON.parse(t.get('cris_cal_x')).per, [{ s: '2030-01-01', e: '2030-01-05' }, { s: '2030-01-29', e: null }]);
    igual(fail, 'volcado: las ideas de los dos', JSON.parse(m.get('cris_volcado_x')).map((x) => x.t).sort(), ['idea A', 'idea móvil', 'idea tablet']);
  }

  // 15. Mi día con un aparato aún en el día de ayer: lo de ayer va a pendientes, nunca a «hoy», y sin duplicados
  { const { m, t } = await pareja();
    m.dia({ day: '2000-01-01', items: [item('v', 'De ayer')], pending: [item('p', 'Pendiente')] }); await m.Q.sync(); await t.Q.sync();
    const dm = m.leeDia(); dm.items.push(item('y2', 'Apuntada ayer en el móvil')); m.dia(dm); // el móvil sigue en ayer
    t.D.items(); const dt = t.leeDia(); dt.items.push(item('n', 'Hoy')); dt.items.push({ ...dt.pending.find((i) => i.id === 'p') }); dt.pending = dt.pending.filter((i) => i.id !== 'p'); t.dia(dt);
    await t.Q.sync(); await m.Q.sync(); await t.Q.sync();
    const d = t.leeDia();
    igual(fail, 'lo apuntado ayer en el móvil va a pendientes, no a hoy', [d.items.map((i) => i.id).sort(), d.pending.map((i) => i.id).sort()], [['n', 'p'], ['v', 'y2']]);
  }

  // 16. Al cerrar la app: subida rápida (sin preguntar antes), pequeña y con keepalive
  { const { m, t } = await pareja();
    await m.Q.sync(); m.set('cris_rapida', 'antes de cerrar'); m.gets.length = 0;
    const r = await m.Q.flush();
    igual(fail, 'al cerrar sube sin preguntar antes y con keepalive', [r.ok, m.gets.length, m.puts[m.puts.length - 1].keepalive], [true, 0, true]);
    cierto(fail, 'y no queda nada pendiente', !m.Q.pending());
    await t.Q.sync(); igual(fail, 'la tablet lo recibe', t.get('cris_rapida'), 'antes de cerrar');
    t.set('cris_rapida', 'tablet'); await t.Q.sync(); m.set('cris_otra2', '1');
    igual(fail, 'si el otro subió entretanto, la rápida no pisa nada (409)', (await m.Q.flush()).ok, false);
    await m.Q.sync(); igual(fail, 'y se junta en la siguiente', [m.get('cris_rapida'), t.get('cris_rapida')], ['tablet', 'tablet']);
  }

  // 17. Contraseña cambiada en otro aparato: al volver a entrar, lo que no había subido aquí no se pierde
  { const email = 'cambio@ejemplo.com', m = aparato(ROOT, handler, 'móvil'), t = aparato(ROOT, handler, 'tablet');
    await m.Q.login(email, 'contrasena-uno', true); await t.Q.login(email, 'contrasena-uno', false);
    t.set('cris_sin_subir', 'tablet'); t.hooks.fallaPut = true; await t.Q.sync(); t.hooks.fallaPut = false;
    igual(fail, 'cambiar la contraseña en el móvil', (await m.Q.changePassword('contrasena-dos')).ok, true);
    igual(fail, 'la tablet se entera de que hay que volver a entrar', (await t.Q.sync()).err, 'relogin');
    await t.Q.login(email, 'contrasena-dos', false); await m.Q.sync();
    igual(fail, 'al volver a entrar, lo no subido de la tablet llega al móvil', m.get('cris_sin_subir'), 'tablet');
  }

  // 18. Una cita que entra sola en «Mi día» de los dos aparatos (ids distintos) queda una sola vez
  { const { m, t } = await pareja();
    const cita = { occ: 'cal:x1', name: 'Devolver libros (prueba)', st: Date.now(), en: Date.now() + 3600e3, l: '', e: '📚', ad: true };
    m.dia({ day: hoy, items: [], pending: [] }); await m.Q.sync(); await t.Q.sync();
    m.D.addTimed(cita, 'cita', true); t.D.addTimed(cita, 'cita', true);
    await m.Q.sync(); await t.Q.sync(); await m.Q.sync();
    igual(fail, 'la misma cita metida en los dos aparatos sale una vez', [m.leeDia().items.length, t.leeDia().items.length], [1, 1]);
    igual(fail, 'y conserva «para ese día» (sin hora)', m.leeDia().items[0].cls.ad, true);
  }

  // 12. En el inicio: marcas de avisos solo de este aparato, repintado al recibir y módulo abierto que se pone al día
  { const { ctx, page, errs } = await abrir(browser, { storage: { cris_onboarded: '1', cris_notif: JSON.stringify({ on: true, m: '07:00', n: '22:30', lastM: '2026-11-30' }) } });
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => new EventTarget() } }));
    await page.goto(base + 'index.html');
    const r = await page.evaluate(() => { const a = getNotifCfg().lastM; const n = getNotifCfg(); n.lastN = '2026-11-30'; setNotifCfg(n);
      return [a, JSON.parse(localStorage.getItem('cris_notif')), JSON.parse(localStorage.getItem('cris_notif_local'))]; });
    igual(fail, 'las marcas de «ya avisé» pasan a la clave propia del aparato (sin perder las de antes)', r, ['2026-11-30', { on: true, m: '07:00', n: '22:30' }, { lastM: '2026-11-30', lastN: '2026-11-30' }]);
    await page.evaluate(() => { localStorage.setItem('cris_lang', 'en'); window.dispatchEvent(new CustomEvent('quico-sync', { detail: { changed: 1, keys: ['cris_lang'] } })); });
    igual(fail, 'si llega otro idioma, el inicio se repinta en ese idioma', await page.evaluate(() => document.documentElement.lang), 'en');
    await page.evaluate(() => openModule('modules/limpieza.html')); await page.waitForTimeout(600);
    const limp = await page.evaluate(async () => { const w = document.getElementById('moduleFrame').contentWindow; w.__marca = 1;
      _modStale = true; _lastTouch = 0; modRefresh(); await new Promise((r) => setTimeout(r, 600)); return document.getElementById('moduleFrame').contentWindow.__marca === 1; });
    cierto(fail, 'un módulo que no dice que se puede recargar (limpieza) no se recarga solo', limp);
    await page.evaluate(() => openModule('modules/calendario.html')); await page.waitForTimeout(600);
    const recarga = async () => page.evaluate(async () => { const w = document.getElementById('moduleFrame').contentWindow; w.__marca = 1;
      _modStale = true; _lastTouch = 0; modRefresh(); await new Promise((r) => setTimeout(r, 600)); return document.getElementById('moduleFrame').contentWindow.__marca !== 1; });
    cierto(fail, 'módulo abierto sin tocar y llegan datos: se recarga solo', await recarga());
    await page.evaluate(async () => { const w = document.getElementById('moduleFrame').contentWindow; if (w.navigator.wakeLock) await w.navigator.wakeLock.request('screen').catch(() => {}); });
    const ocupado = await page.evaluate(() => { const w = document.getElementById('moduleFrame').contentWindow; return w.__wlN > 0; });
    cierto(fail, 'el inicio ve que el módulo pidió la pantalla encendida', ocupado);
    cierto(fail, 'con la pantalla encendida pedida (rutina, ejercicio…), no se recarga', !(await recarga()));
    if (errs.length) fail('inicio: errores: ' + errs.join(' | '));
    await ctx.close();
  }
  ok('17 casos: dos aparatos: subida durante la subida, fallos, más reciente, Mi día, cambio de día, paquete grande, claves propias, servidor');
};
