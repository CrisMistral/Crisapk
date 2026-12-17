/* 📜 Lo que ha hecho otros días: al cambiar de día, lo tachado (tareas suyas y actividades de Quico; las clases no)
   se guarda en cris_dia_hist_v1 y se ve en «Otros días», con hoy arriba. 60 días como mucho. Datos inventados. */
const { abrir, igual, cierto } = require('./lib.cjs');

module.exports = async ({ browser, base, fail, ok }) => {
  // ayer (martes 15): dos tareas hechas, una sin hacer, meditación hecha desde su apartado y una clase (que no cuenta)
  const ayer = { day: '2026-12-15', pending: [], items: [
    { id: 'a1', t: 'Devolver los libros', mod: null, e: '📚', done: true, min: 15 },
    { id: 'a2', t: 'Llamar al banco', mod: null, e: '', done: false, min: 0 },
    { id: 'a3', t: 'Meditar', mod: 'meditar', e: '🪷', done: false, min: 0 },
    { id: 'a4', t: 'Regar las plantas', mod: null, e: '', done: true, min: 0 },
    { id: 'a5', t: 'Clase inventada', mod: 'clase', e: '🎓', done: true, min: 0, cls: { occ: 'x1', st: '10:00', en: '11:00' } }] };
  // un histórico viejo de 60 días (del 16 de octubre al 14 de diciembre): al guardar ayer, el más antiguo sobra
  const viejo = {}; for (let i = 0; i < 60; i++) { const d = new Date(Date.UTC(2026, 9, 16 + i)); viejo[d.toISOString().slice(0, 10)] = [{ t: 'Algo ' + i }]; }
  const { ctx, page, errs } = await abrir(browser, { time: '2026-12-16T09:00:00+01:00', viewport: { width: 390, height: 1200 },
    storage: { cris_onboarded: '1', cris_areas_v1: JSON.stringify(['trabajo', 'calendario']), cris_dia_v1: JSON.stringify(ayer),
      'cris_meditar_v1_2026-12-15': '1', cris_dia_hist_v1: JSON.stringify(viejo) } });
  await page.goto(base + 'index.html'); await page.waitForTimeout(300);

  const h = await page.evaluate(() => ({ hist: QDIA.history(), raw: JSON.parse(localStorage.getItem('cris_dia_hist_v1')) }));
  igual(fail, 'al empezar el día, lo que se hizo ayer pasa al histórico (sin lo que no se hizo ni la clase)',
    h.hist[0], { day: '2026-12-15', items: [{ id: 'a1', t: 'Devolver los libros', e: '📚', n: 15 }, { id: 'a3', t: 'Meditar', e: '🪷', m: 'meditar', n: 10 }, { id: 'a4', t: 'Regar las plantas' }] });
  igual(fail, 'se guardan 60 días como mucho (el más antiguo se va)', [Object.keys(h.raw).length, '2026-10-16' in h.raw, '2026-10-17' in h.raw], [60, false, true]);
  igual(fail, 'lo que no se hizo sigue como pendiente, como siempre', await page.evaluate(() => QDIA.pending().map((i) => i.t)), ['Llamar al banco']);

  // hoy: una tarea hecha y otra no
  await page.evaluate(() => { QDIA.add('Hacer la compra · 20 min'); QDIA.add('Escribir a la tutora'); const i = QDIA.items().find((x) => /compra/.test(x.t)); QDIA.setDone(i.id, true); renderToday(); });
  cierto(fail, 'el botón «📜 Otros días» está en «Hoy»', await page.evaluate(() => !!document.querySelector('#today-panel .tp-hist')));
  await page.click('#today-panel .tp-hist'); await page.waitForTimeout(450);
  const v = await page.evaluate(() => ({ abierta: document.getElementById('daySheet').classList.contains('open'), tit: document.getElementById('daySheet').textContent,
    dias: [...document.querySelectorAll('#daySheetList .hist-day')].map((d) => d.querySelector('.hist-h').textContent), filas: [...document.querySelectorAll('#daySheetList .hist-day')].slice(0, 2).map((d) => [...d.querySelectorAll('.hist-i')].map((r) => r.textContent.trim())) }));
  cierto(fail, 'se abre la hoja «Lo que has hecho»', v.abierta && /Lo que has hecho/.test(v.tit));
  igual(fail, 'hoy arriba, luego ayer con su fecha, y los días viejos después', v.dias.slice(0, 2), ['Hoy1 hecha · ⏱ 20 min', 'Ayer · martes, 15 de diciembre3 hechas · ⏱ 25 min']);
  igual(fail, 'con lo que se hizo, cada cosa con su tiempo si lo tiene', v.filas, [['✓Hacer la compra⏱ 20 min'], ['✓📚 Devolver los libros⏱ 15 min', '✓🪷 Meditar⏱ 10 min', '✓Regar las plantas']]);
  igual(fail, 'en total, hoy + 60 días guardados', v.dias.length, 61);
  // cerrar y abrir «Editar» vuelve a ser la lista de hoy (no se queda en el histórico)
  await page.evaluate(() => closeDayEdit()); await page.waitForTimeout(400);
  await page.evaluate(() => openDayEdit()); await page.waitForTimeout(450);
  cierto(fail, '«Editar» sigue siendo la lista de hoy', await page.evaluate(() => document.querySelectorAll('#daySheetList .de-row').length === 2 && !document.querySelector('#daySheetList .hist-day')));
  await page.evaluate(() => closeDayEdit()); await page.waitForTimeout(400);

  // en inglés y francés, la fecha y los textos en su idioma
  for (const [lang, re] of [['en', /^Yesterday · Tuesday 15 December/], ['fr', /^Hier · mardi 15 décembre/]]) {
    const t = await page.evaluate((l) => { setLang(l); openHist(); return [...document.querySelectorAll('#daySheetList .hist-day .hist-h')].map((d) => d.textContent)[1]; }, lang);
    cierto(fail, `${lang}: «${t}»`, re.test(t));
    await page.evaluate(() => closeDayEdit()); await page.waitForTimeout(400);
  }
  if (errs.length) fail('errores: ' + errs.join(' | '));
  await ctx.close();

  // sin nada guardado: un mensaje amable, no una hoja vacía
  const q = await abrir(browser, { time: '2026-12-16T09:00:00+01:00', storage: { cris_onboarded: '1', cris_areas_v1: JSON.stringify(['trabajo']) } });
  await q.page.goto(base + 'index.html'); await q.page.waitForTimeout(300);
  const vacio = await q.page.evaluate(() => { openHist(); return document.querySelector('#daySheetList').textContent; });
  cierto(fail, `sin nada hecho todavía, lo dice (${vacio.slice(0, 40)}…)`, /Aún no hay días guardados/.test(vacio));
  if (q.errs.length) fail('vacío: errores: ' + q.errs.join(' | '));
  await q.ctx.close();
  // los minutos de una actividad son los de ESE día: «Limpieza» del martes cuenta la zona del martes, no la de hoy (miércoles)
  const z = await abrir(browser, { time: '2026-12-16T09:00:00+01:00', storage: { cris_onboarded: '1', cris_areas_v1: JSON.stringify(['limpieza']),
    cris_lim_mins: JSON.stringify({ 2: 15, 3: 25, express: 12 }),
    cris_dia_v1: JSON.stringify({ day: '2026-12-15', pending: [], items: [{ id: 'l1', t: 'Limpieza', mod: 'limpieza', e: '🧹', done: true, min: 0 }] }) } });
  await z.page.goto(base + 'index.html'); await z.page.waitForTimeout(300);
  igual(fail, 'la limpieza del martes cuenta los minutos del martes', await z.page.evaluate(() => QDIA.history()[0].items[0].n), 15);
  await z.ctx.close();
  ok('histórico: se guarda al cambiar de día, 60 días, hoy arriba, en tres idiomas');
};
