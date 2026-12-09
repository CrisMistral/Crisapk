/* Lo que pidió ella: los idiomas plegados en el menú; «Meditar» como apartado propio (fuera del botiquín);
   y «📅 Apuntar con fecha» en su día (devolver libros de la biblioteca, entregas…) con aviso el día antes.
   Datos inventados. */
const { abrir, igual, cierto } = require('./lib.cjs');

module.exports = async ({ browser, base, fail, ok }) => {
  const { ctx, page, errs } = await abrir(browser, { time: '2026-12-09T08:00:00+01:00', storage: { cris_onboarded: '1', cris_areas_v1: JSON.stringify(['trabajo', 'calendario', 'botiquin']), cris_notif: JSON.stringify({ on: true, m: '10:00', n: '22:30' }) } });
  await page.goto(base + 'index.html');
  await page.waitForTimeout(300);

  /* Idiomas: una línea que se despliega */
  const l0 = await page.evaluate(() => ({ oculto: document.getElementById('langRow').hidden, txt: document.getElementById('langCur').textContent }));
  igual(fail, 'los idiomas salen plegados', l0.oculto, true);
  cierto(fail, `y la línea dice el actual (${l0.txt})`, /Idioma: 🇪🇸 Español/.test(l0.txt));
  await page.evaluate(() => toggleLangRow());
  igual(fail, 'al tocarla se despliegan', await page.evaluate(() => document.getElementById('langRow').hidden), false);
  await page.evaluate(() => setLang('en'));
  const l1 = await page.evaluate(() => ({ oculto: document.getElementById('langRow').hidden, txt: document.getElementById('langCur').textContent }));
  cierto(fail, 'al elegir uno se vuelve a plegar y lo dice', l1.oculto && /Language: 🇬🇧 English/.test(l1.txt));
  await page.evaluate(() => setLang('es'));

  /* Meditar: en el menú y en «De Quico», y abre directa en Meditaciones */
  const mods = await page.evaluate(() => modules.map((m) => m.id));
  cierto(fail, 'Meditar está en el menú, antes del botiquín', mods.indexOf('meditar') >= 0 && mods.indexOf('meditar') === mods.indexOf('botiquin') - 1);
  cierto(fail, '«🪷 Meditar» está en «De Quico»', await page.evaluate(() => quicoChips().some((c) => c[0] === 'meditar')));
  await page.evaluate(() => dayAddMod('meditar'));
  const it = await page.evaluate(() => { const i = QDIA.items().find((x) => x.mod === 'meditar'); return i && { done: QDIA.isDone(i), f: modBuild().meditar().f }; });
  igual(fail, 'añadirlo a tu día abre Meditaciones', it, { done: false, f: 'modules/rescate-emocional.html#meditaciones' });
  await page.evaluate(() => openModule('modules/rescate-emocional.html#meditaciones')); await page.waitForTimeout(600);
  const m = page.frame({ url: /rescate/ });
  igual(fail, 'Meditar abre directa en Meditaciones', await m.evaluate(() => S.view), 'meditations');
  igual(fail, 'y el atrás del móvil la cierra (vuelve al inicio, no al botiquín)', await m.evaluate(() => window.__crisBack()), false);
  await m.evaluate(() => markMeditarDone());
  cierto(fail, 'terminar una meditación tacha «Meditar» en tu día', await page.evaluate(() => QDIA.isDone(QDIA.items().find((x) => x.mod === 'meditar'))));
  await m.evaluate(() => { setTimeout(medListBack, 0); }); await page.waitForTimeout(400);
  cierto(fail, 'su ← vuelve al inicio de Quico', !(await page.evaluate(() => document.body.classList.contains('mod-open'))));
  await page.evaluate(() => openModule('modules/rescate-emocional.html')); await page.waitForTimeout(600);
  igual(fail, 'el botiquín ya no tiene la tarjeta «Meditar»', await page.frame({ url: /rescate/ }).evaluate(() => !!document.querySelector('[data-sub="c-calm"]')), false);
  await page.evaluate(() => closeViewer());

  /* Apuntar con fecha */
  cierto(fail, '«📅 Apuntar con fecha» es lo primero de «De Quico»', await page.evaluate(() => quicoChips()[0][0] === 'fecha'));
  await page.evaluate(() => dayAddMod('fecha')); await page.waitForTimeout(200);
  igual(fail, 'abre tu día con el apartado desplegado', await page.evaluate(() => [document.getElementById('daySheet').classList.contains('open'), document.querySelector('#dayCal details').open]), [true, true]);
  await page.evaluate(() => dcSave());
  cierto(fail, 'sin texto: te pide qué recordar', /Escribe qué/.test(await page.textContent('#dcMsg')));
  await page.evaluate(() => dcQuick('lib'));
  const f = await page.evaluate(() => ({ t: document.getElementById('dcT').value, d: document.getElementById('dcD').value, on: [...document.querySelectorAll('#dcWhen button.on')].map((b) => b.dataset.d) }));
  igual(fail, '«📚 Libros de la biblioteca» rellena el texto y pone 3 semanas', f, { t: 'Devolver los libros de la biblioteca', d: '2026-12-30', on: ['21'] });
  await page.evaluate(() => dcSave());
  const ev = await page.evaluate(() => QCAL.events().map((e) => ({ t: e.t, date: e.date, a: e.a, rem: e.rem, day: e.day, e: e.e, type: e.type })));
  igual(fail, 'se guarda en el calendario, a las 9, con aviso el día antes, en su día y con 📚', ev, [{ t: 'Devolver los libros de la biblioteca', date: '2026-12-30', a: '09:00', rem: 1440, day: true, e: '📚', type: 'cita' }]);
  cierto(fail, 'y lo confirma con el día', /📚 Apuntado para el miércoles, 30 de diciembre/.test(await page.textContent('#dcMsg')));
  cierto(fail, 'y sale en «Lo que tienes apuntado»', /Devolver los libros/.test(await page.textContent('#dcList')));

  // una entrega para mañana: emoji solo, aviso hoy a las 9 (también con Quico cerrado)
  await page.fill('#dcT', 'Entrega del trabajo de historia (prueba)');
  await page.evaluate(() => { dcDays(1); dcSave(); });
  const ent = await page.evaluate(() => QCAL.events().find((e) => /historia/.test(e.t)));
  igual(fail, 'una entrega se reconoce sola (📝) y va a mañana', [ent.e, ent.date], ['📝', '2026-12-10']);
  const aviso = await page.evaluate(() => pushItems().find((x) => /historia/.test(x.t)));
  cierto(fail, 'el aviso del día antes va en la lista del servidor (hoy a las 9)', !!aviso && new Date(aviso.at).toISOString() === '2026-12-09T08:00:00.000Z' && /Mañana a las 09:00/.test(aviso.t));

  // fecha pasada: no
  await page.fill('#dcT', 'Algo pasado'); await page.fill('#dcD', '2026-12-01');
  await page.evaluate(() => dcSave());
  cierto(fail, 'un día que ya pasó: te pide elegir el día', /Elige el día/.test(await page.textContent('#dcMsg')));

  // hoy y «ponerlo en tu día»: entra ya
  await page.fill('#dcT', 'Recoger el carné (prueba)');
  await page.evaluate(() => { document.getElementById('dcD').value = QCAL.today(); dcSave(); });
  cierto(fail, 'para hoy y marcado: entra ya en tu día', await page.evaluate(() => QDIA.items().some((i) => /Recoger el carné/.test(i.t))));

  // borrar desde la lista
  await page.evaluate(() => { window.confirm = () => true; const e = QCAL.events().find((x) => /historia/.test(x.t)); dcDel(e.id); });
  cierto(fail, 'se puede borrar desde la lista', !(await page.evaluate(() => QCAL.events().some((x) => /historia/.test(x.t)))));
  if (errs.length) fail('errores: ' + errs.join(' | '));
  await ctx.close();

  // en los tres idiomas, sin errores
  for (const lang of ['en', 'fr']) {
    const q = await abrir(browser, { lang, storage: { cris_onboarded: '1' } });
    await q.page.goto(base + 'index.html'); await q.page.evaluate(() => openDayCal()); await q.page.waitForTimeout(200);
    const txt = await q.page.textContent('#dayCal');
    cierto(fail, `${lang}: el apartado está traducido`, lang === 'en' ? /Note with a date/.test(txt) : /Noter avec une date/.test(txt));
    if (q.errs.length) fail(`${lang}: errores: ` + q.errs.join(' | '));
    await q.ctx.close();
  }
  ok('idiomas plegados, Meditar como apartado y apuntar con fecha (biblioteca y entregas)');
};
