/* Rutina nocturna (la de siempre, que volvió a petición suya): mismos pasos en los tres idiomas,
   personalización que se guarda y minutos que el inicio usa en el aviso de la noche */
const { abrir, igual, cierto } = require('./lib.cjs');

module.exports = async ({ browser, base, fail, ok }) => {
  for (const lang of ['es', 'en', 'fr']) {
    const { ctx, page, errs } = await abrir(browser, { time: '2026-11-18T23:00:00+01:00', lang });
    await page.goto(base + 'modules/rutina-nocturna.html');
    const r = await page.evaluate(() => {
      const med = steps.findIndex((s) => s.meditation);
      return { fases: med >= 0 ? stepL(med).meditation.steps.length : 0, faseEs: med >= 0 ? steps[med].meditation.steps.length : 0,
        tareas: steps.map((_, i) => (stepL(i).tasks || []).length), tareasEs: steps.map((s) => (s.tasks || []).length),
        titulos: steps.map((_, i) => stepL(i).title).every((x) => x && x.length > 2), min: planMinutes([]) };
    });
    igual(fail, `${lang}: la meditación tiene las mismas fases que en español`, r.fases, r.faseEs);
    igual(fail, `${lang}: cada paso tiene las mismas tareas que en español`, r.tareas, r.tareasEs);
    cierto(fail, `${lang}: todos los pasos con título`, r.titulos);
    if (lang === 'es') { igual(fail, 'el plan completo dura 23 min, como antes', r.min, 23); ok(`plan completo: ${r.min} min`); }
    if (errs.length) fail(`${lang}: errores: ` + errs.join(' | '));
    await ctx.close();
  }

  // los minutos guardados por la versión que se quitó (v:2, 27 min) se corrigen al abrir la rutina, y quitar un paso los baja
  {
    const { ctx, page, errs } = await abrir(browser, { time: '2026-11-18T23:00:00+01:00', storage: { cris_noche_cfg: JSON.stringify({ off: [], min: 27, v: 2, snd: 'brown' }) } });
    await page.goto(base + 'modules/rutina-nocturna.html');
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('cris_noche_cfg')));
    igual(fail, 'al abrirla guarda sus minutos de verdad (sin el sonido de la otra versión)', [c.min, c.v, c.snd], [23, 3, undefined]);
    const id = await page.evaluate(() => steps[0].id);
    await page.evaluate((id) => toggleStep(id), id);
    const c2 = await page.evaluate(() => JSON.parse(localStorage.getItem('cris_noche_cfg')));
    cierto(fail, 'quitar un paso se guarda y baja los minutos', c2.off.includes(id) && c2.min < 23 && c2.v === 3);
    if (errs.length) fail('errores: ' + errs.join(' | '));
    await ctx.close();
  }

  const q = await abrir(browser, { storage: { cris_onboarded: '1' } });
  await q.page.goto(base + 'index.html');
  const mins = await q.page.evaluate(() => {
    const r = [];
    localStorage.setItem('cris_noche_cfg', JSON.stringify({ off: [], min: 27, v: 2 })); r.push(nocheMin());
    localStorage.setItem('cris_noche_cfg', JSON.stringify({ off: ['higiene'], min: 19, v: 3 })); r.push(nocheMin());
    localStorage.removeItem('cris_noche_cfg'); r.push(nocheMin());
    return r;
  });
  igual(fail, 'el aviso de la noche usa los minutos de esta rutina (no los de la que se quitó)', mins, [23, 19, 23]);
  await q.ctx.close();
};
