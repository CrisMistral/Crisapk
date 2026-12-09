/* «Tus audios» en Meditación: el enlace #audios=<índice>.<llave> guarda la llave y abre Meditaciones; el índice y el
   audio llegan CIFRADOS (aquí, de un servidor de mentira) y se descifran en el móvil; se escuchan, se recuerda por
   dónde iba, y lo descargado sirve sin conexión. Con una llave equivocada, un aviso amable. Datos inventados: un
   tono de 20 s y títulos de prueba. */
const { abrir, igual, cierto } = require('./lib.cjs');
const { webcrypto } = require('crypto');

const b64 = (u) => Buffer.from(u).toString('base64');
const b64u = (u) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = (n) => Buffer.from(webcrypto.getRandomValues(new Uint8Array(n))).toString('hex');

function wav(seg) { // tono suave inventado, 8 kHz mono
  const sr = 8000, n = sr * seg, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / sr * 2 * Math.PI * 220) * 3000), 44 + i * 2);
  return b;
}

module.exports = async ({ browser, base, fail, ok }) => {
  const raw = webcrypto.getRandomValues(new Uint8Array(32));
  const key = await webcrypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const store = new Map();
  const guarda = async (bytes) => { const iv = webcrypto.getRandomValues(new Uint8Array(12)), id = hex(32);
    store.set(id, { rev: 1, iv: b64(iv), ct: b64(new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes))) }); return id; };
  const audio = wav(20), mitad = Math.ceil(audio.length / 2);
  const chunks = [await guarda(audio.subarray(0, mitad)), await guarda(audio.subarray(mitad))];
  const man = { v: 1, groups: [{ id: 'cuerpo', t: { es: 'Para relajar el cuerpo', en: 'To relax your body', fr: 'Pour détendre le corps' } }, { id: 'dormir', t: { es: 'Para dormir', en: 'To sleep', fr: 'Pour dormir' } }],
    items: [{ id: 'a1', g: 'cuerpo', e: '🌿', t: { es: 'Audio de prueba uno', en: 'Test audio one', fr: 'Audio test un' }, d: { es: 'Descripción inventada', en: 'Made-up description', fr: 'Description inventée' }, dur: 20, type: 'audio/wav', chunks },
      { id: 'a2', g: 'dormir', e: '🌙', t: { es: 'Audio de prueba dos', en: 'Test audio two', fr: 'Audio test deux' }, dur: 20, type: 'audio/wav', chunks }] };
  const M = await guarda(new TextEncoder().encode(JSON.stringify(man)));
  let pedidos = 0, sinRed = false;
  const servidor = async (route) => {
    if (sinRed) return route.abort();
    const o = JSON.parse(route.request().postData() || '{}'); pedidos++;
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(store.get(o.k) || { rev: 0 }) });
  };

  const { ctx, page, errs } = await abrir(browser, { storage: { cris_onboarded: '1', cris_areas_v1: '[]' } });
  await ctx.route('**/api/sync', servidor);
  await page.goto(base + 'index.html#audios=' + M + '.' + b64u(raw));
  await page.waitForTimeout(1500);
  igual(fail, 'el enlace guarda la llave de sus audios', await page.evaluate(() => JSON.parse(localStorage.getItem('cris_medaudio_v1')).m), M);
  cierto(fail, 'y el enlace desaparece de la barra de direcciones', !(await page.evaluate(() => location.hash)));
  const fr = page.frameLocator('#moduleFrame');
  await fr.locator('#v-meditations.active').waitFor({ timeout: 5000 });
  await fr.locator('text=Audio de prueba uno').waitFor({ timeout: 5000 });
  const lista = await fr.locator('#med-list').textContent();
  cierto(fail, 'Meditaciones enseña sus audios por grupos, con título y duración', /Para relajar el cuerpo/.test(lista) && /Para dormir/.test(lista) && /Audio de prueba dos/.test(lista) && /1 min/.test(lista));
  cierto(fail, 'sus audios van antes que las meditaciones de siempre', lista.indexOf('Audio de prueba uno') < lista.indexOf(await page.frame({ url: /rescate/ }).evaluate(() => t('med_g_calma'))));

  await fr.locator('#med-list >> text=Audio de prueba uno').click();
  await fr.locator('#aud-play:not([disabled])').waitFor({ timeout: 5000 });
  const m = page.frame({ url: /rescate/ });
  igual(fail, 'el audio se descifra entero (los dos trozos)', await m.evaluate(() => _audEl.src.startsWith('blob:')), true);
  await fr.locator('#aud-play').click(); await page.waitForTimeout(600);
  const sonando = await m.evaluate(() => !_audEl.paused);
  cierto(fail, '«Escuchar» lo pone en marcha', sonando);
  await m.evaluate(() => { audSeek(8); _audEl.pause(); }); await page.waitForTimeout(200);
  igual(fail, 'al pausar se apunta por dónde iba', await m.evaluate(() => JSON.parse(localStorage.getItem('cris_medaudio_pos')).a1), 8);
  await fr.locator('.screen.active .back').click(); await page.waitForTimeout(300);
  cierto(fail, 'en la lista se ve por dónde iba', /⏸ 0:08/.test(await fr.locator('#med-list').textContent()));
  cierto(fail, 'sin wake lock: puede apagar la pantalla', await m.evaluate(() => !_wl));

  // sin conexión: lo descargado sigue sirviendo
  sinRed = true; const antes = pedidos;
  await fr.locator('#med-list >> text=Audio de prueba uno').click();
  await fr.locator('#aud-play:not([disabled])').waitFor({ timeout: 5000 });
  igual(fail, 'sin conexión, lo ya descargado se escucha igual', await m.evaluate(() => _audEl.src.startsWith('blob:')), true);
  cierto(fail, 'y sigue donde lo dejó', /0:08/.test(await fr.locator('#aud-st').textContent()));
  igual(fail, 'sin pedir nada al servidor', pedidos, antes);
  if (errs.length) fail('errores: ' + errs.join(' | '));
  await ctx.close();

  // llave equivocada: aviso amable, nada roto
  { const q = await abrir(browser, { storage: { cris_onboarded: '1', cris_medaudio_v1: JSON.stringify({ m: M, k: b64u(webcrypto.getRandomValues(new Uint8Array(32))) }) } });
    await q.ctx.route('**/api/sync', servidor); sinRed = false;
    await q.page.goto(base + 'modules/rescate-emocional.html#meditaciones'); await q.page.waitForTimeout(1500);
    igual(fail, 'con una llave que no vale, un aviso amable', await q.page.textContent('#med-list').then((x) => x.includes(UI_ERR)), true);
    if (q.errs.length) fail('llave mala: errores: ' + q.errs.join(' | '));
    await q.ctx.close(); }
  // sin enlace (p. ej. la app instalada en el iPhone, que no abre enlaces): se puede pegar aquí
  { const q = await abrir(browser, { storage: { cris_hidden_v1: JSON.stringify({ botiquin: ['c-calm'] }) } });
    await q.ctx.route('**/api/sync', servidor); sinRed = false;
    await q.page.goto(base + 'modules/rescate-emocional.html#meditaciones'); await q.page.waitForTimeout(500);
    const l0 = await q.page.textContent('#med-list');
    cierto(fail, 'sin enlace, solo sale «Añadir tus audios» (sin grupos)', l0.includes('Añadir tus audios') && !l0.includes('Para relajar el cuerpo'));
    await q.page.click('.aud-add summary');
    await q.page.fill('#audLink', 'https://otra-cosa.example/#nada');
    await q.page.click('.aud-add button');
    cierto(fail, 'un enlace que no es: aviso amable', (await q.page.textContent('#audMsg')).includes('no es el de tus audios'));
    await q.page.fill('#audLink', 'Mira: https://crismistral.github.io/Crisapk/#audios=' + M + '.' + b64u(raw));
    await q.page.click('.aud-add button');
    await q.page.locator('#med-list >> text=Audio de prueba uno').waitFor({ timeout: 5000 });
    cierto(fail, 'pegar el enlace en la app añade sus audios', (await q.page.textContent('#med-list')).includes('Para dormir'));
    await q.page.evaluate(() => go('home')); await q.page.reload(); await q.page.waitForTimeout(500);
    cierto(fail, 'con audios, la tarjeta «Meditar» se ve aunque estuviera escondida', await q.page.evaluate(() => getComputedStyle(document.querySelector('[data-sub="c-calm"]')).display !== 'none'));
    if (q.errs.length) fail('pegar: errores: ' + q.errs.join(' | '));
    await q.ctx.close(); }
  ok('enlace, lista por grupos, descarga cifrada, escuchar, por dónde iba, sin conexión y llave equivocada');
};
const UI_ERR = 'No he podido traer tus audios';
