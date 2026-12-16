/* Lo que pidió ella: que todas las actividades digan cuánto tiempo llevan (y que cuenten en el total del día), y poder
   ordenar el día más rápido (arrastrando). Datos inventados. */
const { abrir, igual, cierto } = require('./lib.cjs');

module.exports = async ({ browser, base, fail, ok }) => {
  const AREAS = JSON.stringify(['trabajo', 'calendario', 'ejercicios', 'comida', 'limpieza', 'noche', 'botiquin', 'intereses', 'juego']);
  const { ctx, page, errs } = await abrir(browser, { time: '2026-12-16T10:00:00+01:00', viewport: { width: 390, height: 1500 },
    storage: { cris_onboarded: '1', cris_areas_v1: AREAS, cris_noche_cfg: JSON.stringify({ off: ['higiene'], min: 18, v: 3 }) } });
  await page.goto(base + 'index.html'); await page.waitForTimeout(300);

  /* «De Quico»: cada actividad con su tiempo (la rutina nocturna, con tus pasos) */
  const chips = await page.evaluate(() => { showQuicoChips = true; renderToday(); return Object.fromEntries([...document.querySelectorAll('#tp-chips .tp-chip')].map((b) => [b.dataset.mod, b.textContent.trim()])); });
  cierto(fail, `«De Quico» con tiempos (${chips.noche}, ${chips.trabajo})`, /· 18 min$/.test(chips.noche) && /· 25 min$/.test(chips.trabajo) && /· 10 min$/.test(chips.meditar) && /· 30 min$/.test(chips.comida));
  cierto(fail, '«Apuntar con fecha» no lleva tiempo (no es una actividad)', !/min/.test(chips.fecha));

  /* En tu día y en el total */
  await page.evaluate(() => { ['trabajo', 'noche', 'meditar'].forEach((id) => dayAddMod(id)); QDIA.add('Leer el tema 3 · 20 min'); renderToday(); });
  const dia = await page.evaluate(() => ({ tot: QDIA.totalMin(), txt: document.querySelector('.tp-total').textContent, fila: [...document.querySelectorAll('#today-panel .tp-row')].map((r) => r.textContent).find((x) => /Rutina nocturna/.test(x)) }));
  igual(fail, 'el total suma tareas y actividades (25 + 18 + 10 + 20)', dia.tot, 73);
  cierto(fail, `y dice a qué hora acabas (${dia.txt})`, /1 h 13 min · acabas ~11:13/.test(dia.txt));
  cierto(fail, 'cada actividad enseña su tiempo en «Hoy»', /⏱ 18 min/.test(dia.fila));
  // si a ella le lleva otra cosa, lo cambia en «Editar» (y el total con ello)
  await page.evaluate(() => { const i = QDIA.items().find((x) => x.mod === 'meditar'); QDIA.setMin(i.id, 30); renderToday(); });
  igual(fail, 'cambiar el tiempo de una actividad cambia el total', await page.evaluate(() => QDIA.totalMin()), 93);
  await page.evaluate(() => openDayEdit()); await page.waitForTimeout(450); // la hoja sube con una animación
  const sel = await page.evaluate(() => [...document.querySelectorAll('#daySheetList .de-row')].map((r) => { const s = r.querySelector('.de-min'); return s ? s.options[0].textContent : null; }));
  cierto(fail, `en «Editar», las actividades proponen su tiempo de siempre (${sel[1]})`, /~25 min \(lo normal\)/.test(sel[0]) && /~18 min/.test(sel[1]));

  /* Ordenar arrastrando por el asa ⠿ (con el ratón; con el dedo va igual, son los mismos eventos) */
  const antes = await page.evaluate(() => QDIA.view().map((i) => i.t || i.mod));
  const hs = await page.$$('#daySheetList .de-drag');
  const a = await hs[3].boundingBox(), z = await hs[0].boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + (z.y - a.y) * i / 8);
  await page.mouse.up(); await page.waitForTimeout(200);
  const despues = await page.evaluate(() => QDIA.view().map((i) => i.t || i.mod));
  igual(fail, 'arrastrar la última al principio la deja la primera, de una vez', despues, [antes[3], antes[0], antes[1], antes[2]]);
  // lo hecho se queda siempre al final
  const fin = await page.evaluate(() => { const v = QDIA.view(); QDIA.setDone(v[0].id, true); const w = QDIA.view(); QDIA.moveTo(w[w.length - 1].id, 0); return QDIA.view().map((i) => QDIA.isDone(i)); });
  igual(fail, 'lo hecho no se puede subir por encima de lo pendiente', fin, [false, false, false, true]);
  if (errs.length) fail('inicio: errores: ' + errs.join(' | '));
  await ctx.close();

  /* Dentro de los apartados */
  const q = await abrir(browser, { time: '2026-12-16T10:00:00+01:00' });
  const ver = async (url, fn) => { await q.page.goto(base + url); await q.page.waitForTimeout(300); return q.page.evaluate(fn); };
  const bot = await ver('modules/rescate-emocional.html', () => { go('techniques'); const n = document.querySelectorAll('#tech-list .titem').length, d = document.querySelectorAll('#tech-list .tdur').length; go('pp'); return { n, d, pp: document.querySelectorAll('.tdur').length > 0 }; });
  cierto(fail, `botiquín: cada técnica con su tiempo (${bot.d}/${bot.n})`, bot.n > 0 && bot.d === bot.n && bot.pp);
  igual(fail, 'Trabajo: las 7 herramientas con su tiempo', await ver('modules/rutina-diaria.html', () => document.querySelectorAll('.wrow .wdur').length), 7);
  igual(fail, 'juegos: cada misterio con su tiempo', await ver('modules/juegos.html', () => { renderPicker(); return document.querySelectorAll('.pick-card .pdur').length === CASES.length; }), true);
  igual(fail, 'intereses: cada interés con sus minutos', await ver('modules/intereses.html', () => document.querySelectorAll('#int-grid .ic-min').length === allInterests().length), true);
  const ex = await ver('modules/ejercicios-hiit.html', () => { setMode('cal'); const w = document.querySelectorAll('#week-grid .wd-min').length; setMode('pil'); return [w, document.querySelectorAll('#pil-grid .pd-min').length]; });
  igual(fail, 'ejercicio: los 7 días de la semana y los 28 del reto con sus minutos', ex, [7, 28]);
  igual(fail, 'rutina nocturna: cada paso con sus minutos', await ver('modules/rutina-nocturna.html', () => document.querySelectorAll('.stp .stp-min').length === steps.length), true);
  const lim = await ver('modules/limpieza.html', () => ({ exp: document.getElementById('pill-exp').textContent, plan: document.getElementById('pill-plan').textContent, m: JSON.parse(localStorage.getItem('cris_lim_mins')) }));
  cierto(fail, `limpieza: los tiempos salen de sus tareas (${lim.exp}, ${lim.plan})`, lim.exp === '~' + lim.m.express + ' min' && /^\d+–\d+ min\/día$/.test(lim.plan));
  await q.page.goto(base + 'index.html'); await q.page.waitForTimeout(200);
  igual(fail, 'y «Limpieza» en tu día lleva los minutos de la zona de hoy (miércoles)', await q.page.evaluate(() => QDIA.actMin('limpieza')), lim.m[3]);
  if (q.errs.length) fail('apartados: errores: ' + q.errs.join(' | '));
  await q.ctx.close();
  ok('tiempos en el inicio, total, editar, arrastrar y dentro de los apartados');
};
