/* La tablet en pantalla fija pasa días abierta: si se publica una versión nueva, se recarga sola, pero solo cuando
   no molesta (sin módulo abierto, sin alarma ni temporizador, sin escribir, tras 3 min sin tocarla, nunca cerca de
   la hora de una alarma ni de noche). Y al cambiar de día, un módulo abierto se pone al día. Datos inventados. */
const { abrir, igual, cierto } = require('./lib.cjs');

module.exports = async ({ browser, base, fail, ok }) => {
  const { ctx, page, errs } = await abrir(browser, { time: '2026-12-10T12:00:00+01:00', storage: { cris_onboarded: '1', cris_notif: JSON.stringify({ on: true, m: '07:00', n: '22:30' }) } });
  await page.goto(base + 'index.html');
  const v = await page.evaluate(() => verGet());
  cierto(fail, `lee la versión publicada (${v})`, /^cris-app-v\d+$/.test(v || ''));
  const safe = (fn) => page.evaluate(fn);
  await safe(() => { _verAtLoad = 'cris-app-v1'; _verNew = true; _lastTouch = 0; });
  igual(fail, 'con versión nueva, sin tocarla y sin nada abierto: se puede recargar', await safe(() => verSafe()), true);
  igual(fail, 'recién tocada: espera', await safe(() => { _lastTouch = Date.now(); const r = verSafe(); _lastTouch = 0; return r; }), false);
  igual(fail, 'con un módulo abierto: espera', await safe(() => { document.body.classList.add('mod-open'); const r = verSafe(); document.body.classList.remove('mod-open'); return r; }), false);
  igual(fail, 'con el menú abierto: espera', await safe(() => { document.getElementById('drawer').classList.add('open'); const r = verSafe(); document.getElementById('drawer').classList.remove('open'); return r; }), false);
  igual(fail, 'con una alarma pitando: espera', await safe(() => { _ringKind = 'm'; const r = verSafe(); _ringKind = null; return r; }), false);
  await page.clock.setSystemTime(new Date('2026-12-10T06:50:00+01:00'));
  igual(fail, 'a 10 min de la alarma de despertar: espera (si no, no pitaría en pantalla)', await safe(() => verSafe()), false);
  await page.clock.setSystemTime(new Date('2026-12-10T22:40:00+01:00'));
  igual(fail, 'a 10 min de la de dormir, también', await safe(() => verSafe()), false);
  await page.clock.setSystemTime(new Date('2026-12-11T03:00:00+01:00'));
  igual(fail, 'de madrugada (entre la de dormir y la de despertar): espera, que tras recargar la alarma solo vibraría', await safe(() => verSafe()), false);
  await page.clock.setSystemTime(new Date('2026-12-11T16:00:00+01:00'));
  igual(fail, 'por la tarde, lejos de las alarmas: sí', await safe(() => verSafe()), true);
  igual(fail, 'sin versión nueva: nunca', await safe(() => { _verNew = false; return verSafe(); }), false);

  // cambio de día con un módulo abierto: queda marcado para ponerse al día (calendario y clases se recargan solos)
  await safe(() => { _verNew = false; openModule('modules/calendario.html'); _modStale = false; _shownDay = '2000-01-01'; homeTick(); });
  igual(fail, 'al cambiar de día con el calendario abierto, se pone al día', await safe(() => _modStale), true);
  if (errs.length) fail('errores: ' + errs.join(' | '));
  await ctx.close();
  ok('versión nueva sin molestar y cambio de día');
};
