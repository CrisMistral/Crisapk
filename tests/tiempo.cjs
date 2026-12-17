/* Lo que pidió ella: que todas las actividades digan cuánto tiempo llevan (y que cuenten en el total del día), y poder
   ordenar el día más rápido (arrastrando). Datos inventados. */
const { abrir, igual, cierto } = require('./lib.cjs');

module.exports = async ({ browser, base, ROOT, fail, ok }) => {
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

  /* ⏳ «¿Cuánto tiempo tienes?»: dice qué cabe, en su orden, y lo que no cabe se apaga. ☀️ «Mi mañana»: lo que ella
     hace al levantarse (ordenar, ejercicio, meditar, ducha, ordenador, limpiar), arriba y en ese orden */
  {
    const r = await abrir(browser, { time: '2026-12-16T07:30:00+01:00', viewport: { width: 390, height: 1500 }, storage: { cris_onboarded: '1', cris_areas_v1: AREAS } });
    await r.page.goto(base + 'index.html'); await r.page.waitForTimeout(300);
    await r.page.evaluate(() => { QDIA.add('Leer el tema 3 · 20 min'); renderToday(); });
    await r.page.click('#today-panel .tp-bud-q');
    const op = await r.page.evaluate(() => [...document.querySelectorAll('#today-panel .tb-chips .tb-c')].map((b) => b.textContent.trim()));
    igual(fail, '«¿Cuánto tiempo tienes?» ofrece 30 min, 1 h, 1 h 30, 2 h, «Hasta las» y, por la mañana, «Mi mañana»', op, ['30 min', '1 h', '1 h 30 min', '2 h', 'Hasta las', '☀️ Mi mañana']);
    await r.page.click('#today-panel .tb-man');
    const man = await r.page.evaluate(() => QDIA.view().map((i) => [i.t, QDIA.itemMin(i)]));
    igual(fail, '«Mi mañana» pone arriba, en su orden y con su tiempo, lo de primera hora', man,
      [['Ordenar un poco la habitación', 10], ['Ejercicio', 12], ['Meditar', 10], ['Ducharme', 15], ['Una tarea en el ordenador', 25], ['Limpiar algo de la casa rápido', 10], ['Leer el tema 3', 20]]);
    igual(fail, 'pulsarlo otra vez no duplica nada', await r.page.evaluate(() => { addManana(); return QDIA.view().length; }), 7);
    await r.page.click('#today-panel .tb-chips .tb-c:nth-child(2)'); // 1 h
    const ver = () => r.page.evaluate(() => { const c = document.querySelector('#today-panel .tp-bud');
      return { card: c ? c.textContent.replace(/\s+/g, ' ') : '', si: [...document.querySelectorAll('#today-panel .tp-row.bud-fit .tp-t')].map((x) => x.firstChild.textContent),
        no: [...document.querySelectorAll('#today-panel .tp-row.bud-no .tp-t')].map((x) => x.textContent) }; });
    let b = await ver();
    cierto(fail, `con 1 h, lo dice de un vistazo (${b.card.slice(0, 70)}…)`, /Tienes 1 h/.test(b.card) && /Te da para 5 cosas · 57 min/.test(b.card) && /acabas ~08:27/.test(b.card));
    igual(fail, 'lo que cabe, en su orden (si algo no cabe, sigue mirando lo siguiente más corto)', b.si, ['Ordenar un poco la habitación', 'Pilates', 'Meditar', 'Ducharme', 'Limpiar algo de la casa rápido']);
    igual(fail, 'lo que no cabe lleva «no da»', b.no, ['Una tarea en el ordenador⏱ 25 minno da', 'Leer el tema 3⏱ 20 minno da']);
    // el tiempo corre solo, y lo hecho ya no cuenta
    await r.page.clock.runFor(20 * 60e3 + 5e3);
    b = await ver();
    cierto(fail, `a los 20 min quedan 40 (${b.card.slice(0, 40)}…)`, /Tienes 40 min/.test(b.card) && /Te da para 3 cosas · 32 min/.test(b.card));
    await r.page.evaluate(() => { QDIA.setDone(QDIA.view()[0].id, true); renderToday(); });
    b = await ver();
    igual(fail, 'al tachar «Ordenar», entra la ducha', b.si, ['Pilates', 'Meditar', 'Ducharme']);
    await r.page.click('#today-panel .tb-x');
    cierto(fail, '✕ quita el tiempo', await r.page.evaluate(() => !document.querySelector('#today-panel .tp-bud') && !localStorage.getItem('cris_dia_budget') && !!document.querySelector('#today-panel .tp-bud-q')));
    // «Hasta las 9:00» (son las 7:50)
    await r.page.evaluate(() => budUntil('09:00'));
    cierto(fail, '«Hasta las 9:00» a las 7:50 son 1 h 10 min', /Tienes 1 h 10 min/.test((await ver()).card));
    await r.page.evaluate(() => budClear());
    await r.page.clock.setSystemTime(new Date('2026-12-16T13:05:00+01:00'));
    igual(fail, 'por la tarde no sale «Mi mañana»', await r.page.evaluate(() => { _budOpen = true; renderToday(); return !!document.querySelector('#today-panel .tb-man'); }), false);
    if (r.errs.length) fail('tiempo que tienes: errores: ' + r.errs.join(' | '));
    await r.ctx.close();
  }
  cierto(fail, 'el tiempo que tienes es de este aparato (no viaja con la cuenta)', /SKIP=new Set\([^)]*'cris_dia_budget'/.test(require('fs').readFileSync(require('path').join(ROOT, 'shared/sync.js'), 'utf8')));

  /* 🕑 La hora a la que quiere hacer algo (además de lo que dura): «algo de 10 min, pero a las dos de la tarde» */
  {
    const r = await abrir(browser, { time: '2026-12-16T10:00:00+01:00', viewport: { width: 390, height: 1500 },
      storage: { cris_onboarded: '1', cris_areas_v1: AREAS, cris_notif: JSON.stringify({ on: true, m: '07:00', n: '23:00' }) } });
    await r.page.goto(base + 'index.html'); await r.page.waitForTimeout(300);
    // al escribirla: lo que dura y la hora, en cualquier orden
    const p = await r.page.evaluate(() => { QDIA.add('Leer el tema 3'); QDIA.add('Llamar al médico 10 min a las 2'); QDIA.add('Recoger el paquete a las 17:30 · 15 min'); renderToday();
      return QDIA.items().map((i) => [i.t, i.min, i.at || '']); });
    igual(fail, 'al escribirla, entiende lo que dura y la hora («a las 2» por la mañana = las 14)', p, [['Leer el tema 3', 0, ''], ['Llamar al médico', 10, '14:00'], ['Recoger el paquete', 15, '17:30']]);
    const otras = await r.page.evaluate(() => ['Call mum at 6pm', 'Rappeler à 14h30', 'Leer 2 temas', 'Look at 3 options', 'Reunión 9:15'].map((x) => QDIA.parseAt(x).at));
    igual(fail, 'también en inglés y francés, y una cifra suelta no es una hora', otras, ['18:00', '14:30', '', '', '09:15']);
    const fila = (t) => r.page.evaluate((t) => { const f = [...document.querySelectorAll('#today-panel .tp-row')].find((x) => x.textContent.includes(t)); return f ? f.textContent.replace(/\s+/g, ' ').trim() : ''; }, t);
    cierto(fail, `en «Hoy» se ve la hora y hasta cuándo (${await fila('médico')})`, /🕑 14:00–14:10/.test(await fila('médico')));
    // se pone la primera: aun así, a las 10 no es «ahora» (lo es «Leer el tema 3»)
    await r.page.evaluate(() => { const i = QDIA.items().find((x) => x.at === '14:00'); QDIA.moveTo(i.id, 0); renderToday(); });
    const badge = () => r.page.evaluate(() => { const n = document.querySelector('#today-panel .tp-badge.now'); return n ? n.closest('.tp-row').textContent : ''; });
    cierto(fail, 'con hora para la tarde, por la mañana no es «ahora»', /Leer el tema 3/.test(await badge()));
    // ⏳ con 1 h, lo de las 14:00 no cuenta (es para luego)
    await r.page.evaluate(() => { QDIA.setMin(QDIA.items().find((x) => /Leer/.test(x.t)).id, 20); budSet(60); });
    const b = await r.page.evaluate(() => ({ si: [...document.querySelectorAll('#today-panel .tp-row.bud-fit')].map((x) => x.textContent), no: [...document.querySelectorAll('#today-panel .tp-row.bud-no')].map((x) => x.textContent) }));
    cierto(fail, '«¿Cuánto tiempo tienes?» no cuenta lo que tiene hora para más tarde', b.si.length === 1 && /Leer/.test(b.si[0]) && !b.no.length);
    await r.page.evaluate(() => budClear());
    // el aviso de esa hora va en la lista del servidor (con Quico cerrado)
    const av = await r.page.evaluate(() => pushItems().filter((x) => /^q-at-/.test(x.g)).map((x) => [x.t, new Date(x.at).toTimeString().slice(0, 5)]));
    igual(fail, 'aviso a su hora (Quico cerrado)', av, [['🕑 14:00 · Ahora toca: Llamar al médico', '14:00'], ['🕑 17:30 · Ahora toca: Recoger el paquete', '17:30']]);
    // a las 13:35 pasa a ser «ahora»; a las 14:00, con Quico abierto, aviso amable abajo
    await r.page.clock.setSystemTime(new Date('2026-12-16T13:35:00+01:00')); await r.page.evaluate(() => renderToday());
    cierto(fail, 'media hora antes, pasa a ser «ahora»', /médico/.test(await badge()));
    await r.page.clock.runFor(25 * 60e3 + 5e3);
    cierto(fail, 'a su hora, con Quico abierto, avisa abajo', await r.page.evaluate(() => document.getElementById('tmToast').classList.contains('show') && /Ahora toca: Llamar al médico/.test(document.getElementById('tmToastT').textContent)));
    const n1 = await r.page.evaluate(() => JSON.parse(localStorage.getItem('cris_ag_rem_v1') || '[]').length); await r.page.clock.runFor(60e3);
    igual(fail, 'y solo una vez', await r.page.evaluate(() => JSON.parse(localStorage.getItem('cris_ag_rem_v1') || '[]').length), n1);
    // hecha: su aviso de la lista se va
    await r.page.evaluate(() => { const i = QDIA.items().find((x) => x.at === '17:30'); toggleItem(i.id); });
    igual(fail, 'al tacharla, su aviso se quita', await r.page.evaluate(() => pushItems().filter((x) => /^q-at-/.test(x.g)).length), 0);
    // en «Editar»: el selector de hora, en las tareas y en las actividades; ✕ la quita
    await r.page.evaluate(() => { dayAddMod('meditar'); openDayEdit(); }); await r.page.waitForTimeout(450);
    const ed = await r.page.evaluate(() => [...document.querySelectorAll('#daySheetList .de-row')].map((x) => !!x.querySelector('.de-at-in')));
    cierto(fail, `cada fila de «Editar» tiene su hora (${ed.join(',')})`, ed.length === 4 && ed.every(Boolean));
    const id = await r.page.evaluate(() => QDIA.items().find((x) => x.mod === 'meditar').id);
    await r.page.fill(`#daySheetList [data-id="${id}"] .de-at-in`, '19:00');
    await r.page.dispatchEvent(`#daySheetList [data-id="${id}"] .de-at-in`, 'change');
    igual(fail, 'poner la hora a una actividad (meditar a las 19:00)', await r.page.evaluate((id) => QDIA.get(id).at, id), '19:00');
    cierto(fail, 'y su ✕ aparece', await r.page.evaluate((id) => getComputedStyle(document.querySelector(`#daySheetList [data-id="${id}"] .de-at-x`)).display !== 'none', id));
    await r.page.click(`#daySheetList [data-id="${id}"] .de-at-x`);
    igual(fail, '✕ quita la hora', await r.page.evaluate((id) => QDIA.get(id).at || '', id), '');
    if (r.errs.length) fail('hora: errores: ' + r.errs.join(' | '));
    await r.ctx.close();
  }
  // al escribir la tarea (por el mismo camino que la app), a las 10:00: horas bien leídas y frases normales intactas
  {
    const r = await abrir(browser, { time: '2026-12-16T10:00:00+01:00', storage: { cris_onboarded: '1' } });
    await r.page.goto(base + 'index.html'); await r.page.waitForTimeout(200);
    const casos = [
      ['Médico a las 14h', 'Médico', 0, '14:00'], ['Médico a las 14 · 10 min', 'Médico', 10, '14:00'], ['Llamar 10 min a las 2', 'Llamar', 10, '14:00'],
      ['Comer a la 1 menos cuarto', 'Comer', 0, '12:45'], ['Médico a las 5 y media', 'Médico', 0, '17:30'], ['Cita a las 5 con Ana', 'Cita con Ana', 0, '17:00'],
      ['Llamar, a las 14h, al banco', 'Llamar, al banco', 0, '14:00'], ['Reunión 10:30', 'Reunión', 0, '10:30'], ['a las 14 - 10 min', 'a las 14 - 10 min', 10, '14:00'],
      ['Dar de comer a las 2 gatas', 'Dar de comer a las 2 gatas', 0, ''], ['Hablar sobre las 3 opciones', 'Hablar sobre las 3 opciones', 0, ''],
      ['Correr 5:30 el km', 'Correr 5:30 el km', 0, ''], ['Estudiar 2h', 'Estudiar', 120, ''], ['10 min', '10 min', 0, ''],
      ['Meeting at 14h', 'Meeting', 0, '14:00'], ['Call mum at 6pm', 'Call mum', 0, '18:00'], ['Look at 3 options', 'Look at 3 options', 0, ''],
      ['Rappeler à 14h30', 'Rappeler', 0, '14:30'], ['Dîner à 21h', 'Dîner', 0, '21:00'], ['Réunion à 9h', 'Réunion', 0, '09:00'], ['Acheter du pain à 3 heures', 'Acheter du pain', 0, '15:00']];
    const res = await r.page.evaluate((c) => c.map(([x]) => { QDIA.add(x); const i = QDIA.items()[QDIA.items().length - 1]; return [x, i.t, i.min, i.at || '']; }), casos);
    const mal = res.filter((x, k) => JSON.stringify(x) !== JSON.stringify(casos[k]));
    igual(fail, 'al escribirla: hora y duración bien leídas en es/en/fr, y las frases normales no se tocan', mal, []);
    if (r.errs.length) fail('escribir con hora: errores: ' + r.errs.join(' | '));
    await r.ctx.close();
  }
  ok('tiempos en el inicio, total, editar, arrastrar, dentro de los apartados, «¿Cuánto tiempo tienes?», «Mi mañana» y la hora de cada cosa');
};
