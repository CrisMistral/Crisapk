/* Menú con menos ruido (lo pidió ella): los apartados, plegados en una línea «🧩 Apartados»; lo poco usado (tu nombre,
   recorrido, cuenta, copia, Kindle, privacidad), dentro de «⋯ Más». En los tres idiomas. Datos inventados. */
const { abrir, igual, cierto } = require('./lib.cjs');

module.exports = async ({ browser, base, fail, ok }) => {
  const AREAS = JSON.stringify(['trabajo', 'clases', 'calendario', 'ejercicios', 'comida', 'limpieza', 'noche', 'botiquin', 'meditar', 'intereses', 'juego']);
  const { ctx, page, errs } = await abrir(browser, { time: '2026-12-21T12:00:00+01:00', storage: { cris_onboarded: '1', cris_areas_v1: AREAS } });
  await page.goto(base + 'index.html'); await page.waitForTimeout(300);
  await page.evaluate(() => openDrawer()); await page.waitForTimeout(400);
  const est = () => page.evaluate(() => ({ mods: !document.getElementById('modsBox').hidden, exp: document.getElementById('modsCur').getAttribute('aria-expanded'),
    mas: !document.getElementById('moreBox').hidden, n: document.querySelectorAll('#moduleList button, #moduleList a, #moduleList [onclick]').length }));
  const e0 = await est();
  igual(fail, 'al abrir el menú, los apartados y «Más» están plegados', [e0.mods, e0.exp, e0.mas], [false, 'false', false]);
  await page.click('#modsCur');
  const e1 = await est();
  cierto(fail, `«🧩 Apartados» los despliega (${e1.n})`, e1.mods && e1.exp === 'true' && e1.n >= 5);
  await page.click('#modsCur');
  igual(fail, 'y se vuelven a plegar', (await est()).mods, false);
  const dentro = await page.evaluate(() => ['nameInput', 'tourBtn', 'syncBtn', 'backupBtn'].map((id) => !!document.querySelector('#moreBox #' + id)));
  igual(fail, '«⋯ Más» guarda tu nombre, el recorrido, la cuenta y la copia', dentro, [true, true, true, true]);
  await page.click('#moreCur');
  cierto(fail, '«⋯ Más» se despliega', (await est()).mas);
  const alto = await page.evaluate(() => { toggleFold('moreCur', 'moreBox', false); return document.getElementById('drawer').scrollHeight; });
  cierto(fail, `el menú plegado es mucho más corto (${alto} px)`, alto < 1500);
  for (const [lang, re] of [['en', /Sections/], ['fr', /Rubriques/]]) {
    const tx = await page.evaluate((l) => { setLang(l); return document.getElementById('modsCur').textContent + '|' + document.getElementById('moreCur').textContent; }, lang);
    cierto(fail, `${lang}: ${tx.replace(/[▾\s]+/g, ' ')}`, re.test(tx) && /⋯/.test(tx));
  }
  if (errs.length) fail('errores: ' + errs.join(' | '));
  await ctx.close();
  ok('menú: apartados y «Más» plegados, en tres idiomas');
};
