/* Atajos del icono de Quico (Android: mantener pulsado el icono): cada uno abre su sitio */
const { abrir, igual, cierto } = require('./lib.cjs');
module.exports = async ({ browser, base, ROOT, fail, ok }) => {
  const m = JSON.parse(require('fs').readFileSync(require('path').join(ROOT, 'manifest.json'), 'utf8'));
  igual(fail, 'el manifiesto tiene 4 atajos', (m.shortcuts || []).length, 4);
  for (const [q, esperado] of [['meditar', /rescate-emocional\.html#meditaciones/], ['ejercicio', /ejercicios-hiit\.html/], ['calma', /rescate-emocional\.html$/], ['apuntar', null]]) {
    const { ctx, page, errs } = await abrir(browser, { time: '2026-12-22T10:00:00+01:00', storage: { cris_onboarded: '1', cris_areas_v1: '["trabajo"]' } });
    await page.goto(base + 'index.html?abrir=' + q); await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({ src: (document.getElementById('moduleFrame') || {}).src || '', foco: document.activeElement && document.activeElement.id, url: location.search }));
    if (esperado) cierto(fail, `atajo «${q}» abre su apartado (${r.src.split('/').pop()})`, esperado.test(r.src));
    else igual(fail, 'atajo «apuntar» deja el cursor listo para escribir', r.foco, 'tp-in');
    igual(fail, `y la dirección queda limpia (${q})`, r.url, '');
    if (errs.length) fail(q + ': errores: ' + errs.join(' | '));
    await ctx.close();
  }
  ok('atajos del icono');
};
