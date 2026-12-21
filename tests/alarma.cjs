/* Alarmas de despertar y de dormir: con Quico a la vista pitan a pantalla completa hasta «Vale»;
   con Quico cerrado, el aviso push lleva la marca de alarma y se repite a los 5 y 10 min salvo que
   ya lo haya visto; la pantalla fija no se apaga y de noche se queda oscura con un reloj.
   Horas y datos inventados. */
const { abrir, igual, cierto } = require('./lib.cjs');

const DIA = '2026-11-19', MAN = '2026-11-20';
const cfg = (o) => JSON.stringify({ on: true, m: '07:00', n: '22:30', lastM: '2026-11-18', lastN: '2026-11-18', ...o });

const WL = () => { window.__wl = []; Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { const o = new EventTarget(); o.release = () => window.__wl.push('suelta'); window.__wl.push('pide'); return o; } } }); };
// voz de mentira: apunta lo que se dice (cada frase «suena» 1,5 s)
const VOZ = () => { window.__voz = []; const ss = { speaking: false, pending: false, paused: false, getVoices: () => [], addEventListener() {},
  speak(u) { if (String(u.text).trim()) window.__voz.push(u.text); this.speaking = true; setTimeout(() => { this.speaking = false; if (u.onend) u.onend(); }, 1500); },
  cancel() { this.speaking = false; }, resume() {}, pause() {} };
  Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true }); window.SpeechSynthesisUtterance = function (t) { this.text = t; }; };
// voz que no arranca nunca (iPhone sin un toque previo): speak() no hace nada ni avisa
const VOZ_MUDA = () => { window.__voz = []; const ss = { speaking: false, pending: false, paused: false, getVoices: () => [], addEventListener() {},
  speak(u) { window.__voz.push(u.text); }, cancel() {}, resume() {}, pause() {} };
  Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true }); window.SpeechSynthesisUtterance = function (t) { this.text = t; }; };
// audio que suena (y se para) de mentira, y la vibración apuntada
const SUENA = () => { HTMLMediaElement.prototype.play = function () { Object.defineProperty(this, 'paused', { value: false, configurable: true }); return Promise.resolve(); };
  HTMLMediaElement.prototype.pause = function () { Object.defineProperty(this, 'paused', { value: true, configurable: true }); };
  window.__vib = []; Object.defineProperty(navigator, 'vibrate', { value: (p) => { window.__vib.push(p); return true; }, configurable: true }); };
// el móvil no deja sonar nada sin un toque reciente (lo que le pasa a ella: solo vibra)
const BLOQUEADO = () => { HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException('sin toque', 'NotAllowedError')); }; };
const hora = (h) => new Date(`${h}+01:00`).getTime();
const deHoy = (page, g) => page.evaluate((g) => pushItems().filter((x) => x.g === g), g);
const visible = (page, id) => page.evaluate((id) => document.getElementById(id).classList.contains('show'), id);

module.exports = async ({ browser, base, ROOT, fail, ok }) => {
  /* Abre el inicio a esa hora; sin servidor de avisos ni altavoz: apunta lo que mandaría y cada pitido con su volumen */
  async function cargar(time, storage, { permiso = false, abierto, voz = false, bloqueado = false, muda = false, suena = false } = {}) {
    const q = await abrir(browser, { time: time + '+01:00', storage: { cris_onboarded: '"1"', ...storage } });
    // permiso de avisos concedido (el navegador de pruebas los deniega): se apuntan en vez de enseñarse
    if (permiso) await q.page.addInitScript(() => { window.__notifs = []; const N = function (t, o) { window.__notifs.push([t, o]); };
      N.permission = 'granted'; N.requestPermission = async () => 'granted'; window.Notification = N; });
    await q.page.addInitScript(WL);
    if (voz) await q.page.addInitScript(VOZ);
    if (bloqueado) await q.page.addInitScript(BLOQUEADO);
    if (muda) await q.page.addInitScript(VOZ_MUDA);
    if (suena) await q.page.addInitScript(SUENA);
    await q.page.goto(base + 'index.html');
    await q.page.evaluate((abierto) => {
      window.__sched = []; window.__beeps = [];
      QPUSH.supported = () => true; QPUSH.shown = () => Promise.resolve([]);
      QPUSH.schedule = (items, force) => { window.__sched.push({ n: items.length, force: !!force }); return Promise.resolve({ ok: true }); };
      window.beepTones = (v) => window.__beeps.push(v);
      if (abierto) openModule(abierto);
    }, abierto);
    return q;
  }

  /* A. Pantalla fija en la mesa, a la vista desde antes de las 7:00 */
  {
    const { ctx, page, errs } = await cargar(`${DIA}T06:55:00`, { cris_notif: cfg(), cris_pantalla: '1' }, { permiso: true });
    const m = await deHoy(page, 'q-m-' + DIA);
    igual(fail, 'el aviso de despertar va como alarma y se repite a los 5 y 10 min', m.map((x) => [x.a, x.at]), [[1, hora(`${DIA}T07:00:00`)], [1, hora(`${DIA}T07:05:00`)], [1, hora(`${DIA}T07:10:00`)]]);
    igual(fail, 'el pre-aviso de la noche no es alarma', (await deHoy(page, 'q-pre-' + DIA)).map((x) => x.a), [undefined]);
    igual(fail, 'el de dormir también es alarma, con sus repeticiones', (await deHoy(page, 'q-n-' + DIA)).length, 3);
    await page.clock.runFor(3500);
    cierto(fail, 'pantalla fija: pide que no se apague', (await page.evaluate(() => window.__wl)).includes('pide'));
    await page.clock.runFor(3 * 60e3 + 10e3);
    cierto(fail, 'de noche, sin tocarla 3 min, se queda oscura con el reloj', await visible(page, 'nightClock'));
    igual(fail, 'el reloj marca la hora', await page.textContent('#nightClock'), '06:58');
    await page.clock.runFor(2.5 * 60e3);
    cierto(fail, 'a las 7:00 pita a pantalla completa', await visible(page, 'alarmBox'));
    cierto(fail, 'y el reloj de noche se quita', !(await visible(page, 'nightClock')));
    const av = (await page.evaluate(() => window.__notifs)).find(([, o]) => o && o.tag === 'q-m-' + DIA);
    cierto(fail, 'el aviso del sistema también va como alarma (vibra, suena otra vez, se queda)', !!av && av[1].renotify === true && av[1].requireInteraction === true && Array.isArray(av[1].vibrate));
    cierto(fail, 'por la mañana solo hay «Vale»', await page.evaluate(() => document.getElementById('alGo').hidden));
    await page.clock.runFor(30e3);
    // suena con el <audio> (si el navegador lo deja) o, si no, con el sonido generado
    const b = await page.evaluate(() => ({ beeps: window.__beeps, audio: alarmSounding(), vol: _alAudio ? _alAudio.volume : 0 }));
    cierto(fail, `pita (audio: ${b.audio}, pitidos generados: ${b.beeps.length})`, b.audio || b.beeps.length >= 10);
    cierto(fail, 'cada vez un poco más fuerte', (b.audio && b.vol > 0.5) || (b.beeps.length > 1 && b.beeps[b.beeps.length - 1] > b.beeps[0]));
    await page.click('#alOk');
    cierto(fail, '«Vale» la apaga', !(await visible(page, 'alarmBox')));
    cierto(fail, 'y el sonido para', !(await page.evaluate(() => alarmSounding())));
    const n1 = await page.evaluate(() => window.__beeps.length); await page.clock.runFor(10e3);
    igual(fail, 'y no vuelve a pitar', await page.evaluate(() => window.__beeps.length), n1);
    igual(fail, 'cuenta como vista', await page.evaluate(() => getNotifCfg().seenM), DIA);
    cierto(fail, 'y avisa al servidor enseguida', (await page.evaluate(() => window.__sched)).some((x) => x.force));
    igual(fail, 'hoy ya no se repite', (await deHoy(page, 'q-m-' + DIA)).length, 0);
    igual(fail, 'mañana sí suena, con sus repeticiones', (await deHoy(page, 'q-m-' + MAN)).length, 3);
    if (errs.length) fail('A: errores: ' + errs.join(' | '));
    await ctx.close();
  }

  /* A2. Sin permiso de avisos (tablet, o dijo que no): se activan igual y «Probar la alarma» suena */
  {
    const q = await cargar(`${DIA}T12:00:00`, {});
    await q.page.evaluate(() => { Notification.requestPermission = async () => 'denied'; });
    await q.page.evaluate(() => toggleNotif()); await q.page.waitForTimeout(100);
    igual(fail, 'sin permiso de avisos, los recordatorios (y la alarma) se activan igual', await q.page.evaluate(() => getNotifCfg().on), true);
    igual(fail, 'el botón «Probar la alarma» está en los ajustes', await q.page.evaluate(() => getComputedStyle(document.getElementById('nt-try')).display), 'block');
    await q.page.evaluate(() => document.getElementById('nt-try').click());
    cierto(fail, '«Probar la alarma» pita a pantalla completa', await visible(q.page, 'alarmBox'));
    await q.page.clock.runFor(4000);
    const r = await q.page.evaluate(() => ({ a: alarmSounding(), n: window.__beeps.length }));
    cierto(fail, `y suena (audio: ${r.a}, pitidos: ${r.n})`, r.a || r.n > 0);
    const antes = await q.page.evaluate(() => localStorage.getItem('cris_notif_local'));
    await q.page.click('#alOk');
    igual(fail, 'probarla no cambia las marcas de alarma vista', await q.page.evaluate(() => localStorage.getItem('cris_notif_local')), antes);
    if (q.errs.length) fail('A2: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }

  /* B. La abre después de la hora (el aviso del móvil ya la despertó): ni pita ni se repite */
  {
    const q = await cargar(`${DIA}T07:01:00`, { cris_notif: cfg({ lastM: DIA }) }, { permiso: true });
    await q.page.clock.runFor(40e3);
    cierto(fail, 'abrirla después de la hora no hace pitar', !(await q.page.evaluate(() => document.getElementById('alarmBox').classList.contains('show'))));
    igual(fail, 'abrirla cuenta como vista', await q.page.evaluate(() => getNotifCfg().seenM), DIA);
    if (q.errs.length) fail('B: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }

  /* C. Hora de dormir en una tablet sin permiso de avisos: pita igual y lleva a la rutina */
  {
    const q = await cargar(`${DIA}T22:29:00`, { cris_notif: cfg() });
    await q.page.clock.runFor(100e3);
    cierto(fail, 'sin permiso de avisos, la alarma de dormir pita en pantalla', await q.page.evaluate(() => document.getElementById('alarmBox').classList.contains('show')));
    igual(fail, 'con botón para empezar la rutina', await q.page.textContent('#alGo'), await q.page.evaluate(() => t('al_go_n')));
    await q.page.clock.runFor(5.5 * 60e3);
    cierto(fail, 'si nadie toca, a los 5 min el cartel se quita (no se queda encendido toda la noche)', !(await visible(q.page, 'alarmBox')));
    await q.page.evaluate(() => alarmRing('n', t('notif_n_title'), '', () => openModule('modules/rutina-nocturna.html')));
    await q.page.click('#alGo');
    cierto(fail, 'que abre la rutina nocturna', await q.page.evaluate(() => modIs('rutina-nocturna')));
    if (q.errs.length) fail('C: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }

  /* D. Ya está con la rutina abierta: no pita */
  {
    const q = await cargar(`${DIA}T22:28:00`, { cris_notif: cfg() }, { abierto: 'modules/rutina-nocturna.html' });
    await q.page.clock.runFor(3 * 60e3);
    cierto(fail, 'con la rutina abierta, la alarma de dormir no salta', !(await q.page.evaluate(() => document.getElementById('alarmBox').classList.contains('show'))));
    await q.ctx.close();
  }

  /* E. Sin «como alarma»: avisos de siempre, sin repeticiones ni pitido */
  {
    const q = await cargar(`${DIA}T06:57:00`, { cris_notif: cfg({ al: false }) });
    igual(fail, 'sin «como alarma», un solo aviso y sin marca', (await deHoy(q.page, 'q-m-' + DIA)).map((x) => x.a), [undefined]);
    await q.page.clock.runFor(4 * 60e3);
    cierto(fail, 'y no pita en pantalla', !(await q.page.evaluate(() => document.getElementById('alarmBox').classList.contains('show'))));
    await q.ctx.close();
  }

  /* F. Pantalla fija: de día no se oscurece; tocar el reloj de noche la enciende; quitarla suelta la pantalla */
  {
    const q = await cargar(`${DIA}T12:00:00`, {});
    await q.page.evaluate(() => togglePantalla()); await q.page.waitForTimeout(50);
    igual(fail, 'activarla pide la pantalla encendida', await q.page.evaluate(() => window.__wl), ['pide']);
    igual(fail, 'se guarda solo en este aparato', await q.page.evaluate(() => localStorage.getItem('cris_pantalla')), '1');
    await q.page.clock.runFor(5 * 60e3);
    cierto(fail, 'de día no se oscurece', !(await q.page.evaluate(() => document.getElementById('nightClock').classList.contains('show'))));
    await q.page.clock.setSystemTime(new Date(`${DIA}T23:30:00+01:00`)); await q.page.clock.runFor(10e3);
    cierto(fail, 'de noche sí', await q.page.evaluate(() => document.getElementById('nightClock').classList.contains('show')));
    await q.page.evaluate(() => openModule('modules/limpieza.html')); await q.page.evaluate(() => { _lastTouch = 0; pantTick(); });
    cierto(fail, 'con un módulo abierto, el reloj de noche no lo tapa', !(await visible(q.page, 'nightClock')));
    await q.page.evaluate(() => { closeViewer(); _lastTouch = 0; pantTick(); });
    await q.page.mouse.click(200, 400);
    cierto(fail, 'un toque la vuelve a encender', !(await q.page.evaluate(() => document.getElementById('nightClock').classList.contains('show'))));
    await q.page.evaluate(() => togglePantalla());
    igual(fail, 'quitarla suelta la pantalla', await q.page.evaluate(() => window.__wl), ['pide', 'suelta']);
    if (q.errs.length) fail('F: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }
  /* G. 💬 Su frase para despertarse: la elige la víspera (en el cartel de dormir o en Ajustes); la alarma de la mañana
     la enseña en grande y la dice en voz alta, y va en el aviso del móvil */
  {
    const q = await cargar(`${DIA}T22:29:00`, { cris_notif: cfg() });
    await q.page.clock.runFor(100e3);
    const f = await q.page.evaluate(() => { const z = document.getElementById('alFrase'); return { ve: !z.hidden, q: z.querySelector('label').textContent, sug: [...z.querySelectorAll('.alf-sug button')].map((b) => b.textContent) }; });
    cierto(fail, `al irse a dormir, pregunta con qué frase despertarse (${f.q})`, f.ve && /despertarte mañana/.test(f.q) && f.sug.length === 4);
    await q.page.click('#alFrase .alf-sug button:nth-child(2)'); await q.page.clock.runFor(600);
    igual(fail, 'elegir una propuesta la guarda', await q.page.evaluate(() => [localStorage.getItem('cris_alarm_frase'), document.getElementById('alFraseIn').value]), [f.sug[1], f.sug[1]]);
    await q.page.fill('#alFraseIn', 'Hoy   empiezo   por lo fácil'); await q.page.clock.runFor(600);
    igual(fail, 'o escribir la suya (sin espacios de más)', await q.page.evaluate(() => localStorage.getItem('cris_alarm_frase')), 'Hoy empiezo por lo fácil');
    await q.page.click('#alOk');
    igual(fail, 'y el aviso de mañana la lleva', (await deHoy(q.page, 'q-m-' + MAN)).map((x) => x.b), ['💬 Hoy empiezo por lo fácil', '💬 Hoy empiezo por lo fácil', '💬 Hoy empiezo por lo fácil']);
    if (q.errs.length) fail('G noche: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }
  {
    const q = await cargar(`${DIA}T06:59:00`, { cris_notif: cfg(), cris_alarm_frase: 'Hoy empiezo por lo fácil' }, { voz: true });
    await q.page.clock.runFor(70e3);
    const m = await q.page.evaluate(() => ({ ve: document.getElementById('alarmBox').classList.contains('show'), b: document.getElementById('alB').textContent, big: document.getElementById('alB').classList.contains('big'), sin: document.getElementById('alFrase').hidden }));
    igual(fail, 'por la mañana, su frase en grande (y sin la pregunta de la noche)', m, { ve: true, b: '💬 Hoy empiezo por lo fácil', big: true, sin: true });
    await q.page.clock.runFor(40e3);
    const dichas = await q.page.evaluate(() => window.__voz.filter((x) => x === 'Hoy empiezo por lo fácil').length);
    cierto(fail, `y la dice en voz alta, cada poco (${dichas} veces)`, dichas >= 2);
    await q.page.click('#alOk');
    const n = await q.page.evaluate(() => window.__voz.length); await q.page.clock.runFor(60e3);
    igual(fail, '«Vale» la calla', await q.page.evaluate(() => window.__voz.length), n);
    // también se cambia en Ajustes
    await q.page.evaluate(() => { const i = document.getElementById('nt-frase'); i.value = 'Paso a paso'; i.dispatchEvent(new Event('input')); }); await q.page.clock.runFor(600);
    igual(fail, 'en Ajustes también se cambia', await q.page.evaluate(() => localStorage.getItem('cris_alarm_frase')), 'Paso a paso');
    if (q.errs.length) fail('G mañana: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }

  /* G2. Si la voz no llega a hablar (iPhone sin un toque antes), la alarma NO se queda callada */
  {
    const q = await cargar(`${DIA}T06:59:00`, { cris_notif: cfg(), cris_alarm_frase: 'Paso a paso 💛' }, { muda: true, suena: true });
    await q.page.clock.runFor(60e3 + 20e3);
    const r = await q.page.evaluate(() => ({ ve: document.getElementById('alarmBox').classList.contains('show'), suena: alarmSounding(), dicho: window.__voz }));
    cierto(fail, `con la voz muda, el sonido sigue (suena: ${r.suena})`, r.ve && r.suena);
    igual(fail, 'la frase se intenta decir, sin leer el emoji', r.dicho.filter((x) => x.trim()).slice(0, 1), ['Paso a paso']);
    await q.page.click('#alOk');
    if (q.errs.length) fail('G2: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }
  /* G3. Al irse a dormir, mientras escribe su frase la alarma se calla, y el cartel espera a «Vale» */
  {
    const q = await cargar(`${DIA}T22:29:00`, { cris_notif: cfg() }, { suena: true });
    await q.page.clock.runFor(100e3);
    cierto(fail, 'la alarma de dormir suena', await q.page.evaluate(() => document.getElementById('alarmBox').classList.contains('show') && alarmSounding()));
    await q.page.focus('#alFraseIn'); await q.page.keyboard.type('Hoy descanso'); // con teclado (sin tocar): también se calla
    const n0 = await q.page.evaluate(() => ({ b: window.__beeps.length, v: window.__vib.filter((x) => x && x !== 0 && !(Array.isArray(x) && !x.length)).length }));
    await q.page.clock.runFor(30e3);
    const n1 = await q.page.evaluate(() => ({ b: window.__beeps.length, v: window.__vib.filter((x) => x && x !== 0 && !(Array.isArray(x) && !x.length)).length, suena: alarmSounding() }));
    igual(fail, 'escribiendo la frase: ni sonido, ni pitidos, ni vibración', [n1.suena, n1.b - n0.b, n1.v - n0.v], [false, 0, 0]);
    await q.page.clock.runFor(6 * 60e3);
    cierto(fail, 'y el cartel no se va solo mientras escribe (espera a «Vale»)', await visible(q.page, 'alarmBox'));
    igual(fail, 'lo escrito se guarda', await q.page.evaluate(() => localStorage.getItem('cris_alarm_frase')), 'Hoy descanso');
    await q.page.click('#alOk');
    cierto(fail, '«Vale» lo cierra', !(await visible(q.page, 'alarmBox')));
    // con el dedo, igual: tocar el cuadro de la frase la calla
    await q.page.evaluate(() => alarmRing('n', t('notif_n_title'), '', () => {})); await q.page.clock.runFor(3000);
    await q.page.dispatchEvent('#alFrase', 'pointerdown');
    cierto(fail, 'tocar el cuadro de la frase también la calla', await q.page.evaluate(() => _ringQuiet && !alarmSounding()));
    await q.page.click('#alOk');
    if (q.errs.length) fail('G3: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }

  /* H. Si el móvil no la deja sonar (solo vibraría): un botón grande «Toca aquí para oírla», y al probarla, qué mirar */
  {
    const q = await cargar(`${DIA}T12:00:00`, {}, { bloqueado: true });
    await q.page.evaluate(() => alarmTry()); await q.page.clock.runFor(2500);
    const h = await q.page.evaluate(() => ({ tap: !document.getElementById('alTap').hidden, txt: document.getElementById('alTap').textContent, pista: document.getElementById('alB').textContent }));
    cierto(fail, `si no suena, sale «${h.txt}»`, h.tap && /Toca aquí para oírla/.test(h.txt));
    cierto(fail, `al probarla, dice qué mirar (${h.pista})`, /volumen multimedia/.test(h.pista));
    await q.page.evaluate(() => { HTMLMediaElement.prototype.play = function () { Object.defineProperty(this, 'paused', { value: false, configurable: true }); return Promise.resolve(); }; });
    await q.page.click('#alTap'); await q.page.clock.runFor(100);
    cierto(fail, 'con el toque suena, y el botón se va', await q.page.evaluate(() => alarmSounding() && document.getElementById('alTap').hidden));
    await q.page.click('#alOk');
    if (q.errs.length) fail('H: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }

  /* I. Con versión nueva, la pantalla fija no se recarga de noche (tras recargar, el móvil no deja sonar la alarma sin un toque) */
  {
    const q = await cargar(`${DIA}T12:00:00`, { cris_notif: cfg() });
    const en = async (h, o) => { if (o) await q.page.evaluate((o) => localStorage.setItem('cris_notif', o), o);
      await q.page.clock.setSystemTime(new Date(`${DIA}T${h}:00+01:00`)); return q.page.evaluate(() => nearAlarm()); };
    const r = [await en('15:00'), await en('22:00'), await en('22:20'), await en('03:00'), await en('07:10'), await en('07:20')];
    igual(fail, 'no recarga de la alarma de dormir (22:30) a la de despertar (7:00), con un margen', r, [false, false, true, true, true, false]);
    const s = [await en('22:30', cfg({ n: '' })), await en('23:30')];
    igual(fail, 'sin alarma de dormir: las 8 h antes de despertar', s, [false, true]);
    await q.ctx.close();
  }
  /* J. 📱 Despertador en este móvil: de noche la pantalla se queda encendida (oscura), a la hora suena Quico, y de día
     el móvil vuelve a ser normal. Con la pantalla apagada solo avisaría el móvil, que en vibración no suena */
  {
    const q = await cargar(`${DIA}T22:20:00`, { cris_notif: cfg(), cris_desp: '1' }, { suena: true });
    await q.page.clock.runFor(30e3);
    igual(fail, 'despertador: antes de la hora de dormir, la pantalla va como siempre', await q.page.evaluate(() => window.__wl), []);
    await q.page.clock.runFor(11 * 60e3);
    cierto(fail, 'de noche (desde la hora de dormir) mantiene la pantalla encendida', (await q.page.evaluate(() => window.__wl)).includes('pide'));
    await q.page.click('#alOk'); // la alarma de dormir de las 22:30
    await q.page.clock.setSystemTime(new Date(`${MAN}T06:59:00+01:00`)); await q.page.clock.runFor(90e3);
    const r = await q.page.evaluate(() => ({ ve: document.getElementById('alarmBox').classList.contains('show'), suena: alarmSounding() }));
    igual(fail, 'a las 7:00 suena en Quico (estaba a la vista toda la noche)', r, { ve: true, suena: true });
    // dormida, sin pulsar «Vale»: a los 5 min se calla, y vuelve a sonar aquí a las 7:05 y a las 7:10
    await q.page.clock.runFor(4 * 60e3 + 20e3);
    cierto(fail, 'sin «Vale», a las 7:05 vuelve a sonar en Quico', await q.page.evaluate(() => document.getElementById('alarmBox').classList.contains('show') && alarmSounding()));
    await q.page.clock.runFor(5 * 60e3);
    cierto(fail, 'y a las 7:10 otra vez', await q.page.evaluate(() => document.getElementById('alarmBox').classList.contains('show') && alarmSounding()));
    await q.page.click('#alOk');
    await q.page.clock.runFor(6 * 60e3);
    cierto(fail, 'con «Vale», ya no vuelve', !(await visible(q.page, 'alarmBox')));
    await q.page.clock.setSystemTime(new Date(`${MAN}T12:00:00+01:00`)); await q.page.clock.runFor(10e3);
    cierto(fail, 'de día, la pantalla queda libre (se apaga como siempre)', (await q.page.evaluate(() => window.__wl)).includes('suelta'));
    if (q.errs.length) fail('J: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }
  {
    const q = await cargar(`${DIA}T22:29:00`, { cris_notif: cfg() }, { suena: true });
    await q.page.clock.runFor(100e3);
    cierto(fail, 'sin el despertador, de noche la pantalla no se queda encendida', !(await q.page.evaluate(() => window.__wl)).includes('pide'));
    cierto(fail, 'el cartel de dormir pregunta «📱 ¿Que te despierte este móvil?»', /Que te despierte este móvil/.test(await q.page.textContent('#alFrase')));
    await q.page.click('#alFrase .alf-desp-b');
    igual(fail, 'tocarlo lo activa (solo en este aparato) y recuerda dejarlo abierto', await q.page.evaluate(() => [localStorage.getItem('cris_desp'), document.querySelector('#alFrase .alf-ok') && document.querySelector('#alFrase .alf-ok').textContent]),
      ['1', '📱 Déjalo abierto y cargando: te despierta aquí.']);
    await q.page.clock.runFor(6e3);
    cierto(fail, 'y la pantalla se queda encendida', (await q.page.evaluate(() => window.__wl)).includes('pide'));
    await q.page.click('#alOk');
    // si apaga la pantalla y vuelve, de noche: se lo recuerda
    await q.page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    cierto(fail, 'al volver de noche con la pantalla apagada, recuerda dejar Quico abierto', await q.page.evaluate(() => document.getElementById('tmToast').classList.contains('show') && /deja Quico abierto/.test(document.getElementById('tmToastT').textContent)));
    if (q.errs.length) fail('J2: errores: ' + q.errs.join(' | '));
    await q.ctx.close();
  }
  {
    // puesto, pero con «que pite como alarma» apagado: no enciende la pantalla de noche (no va a sonar nada)
    const q = await cargar(`${DIA}T23:30:00`, { cris_notif: cfg({ al: false }), cris_desp: '1' });
    await q.page.clock.runFor(30e3);
    igual(fail, 'despertador puesto pero sin alarma: la pantalla no se queda encendida', await q.page.evaluate(() => window.__wl), []);
    await q.ctx.close();
    // «No, gracias» en el cartel de dormir: ya no se vuelve a ofrecer (sigue en Ajustes)
    const z = await cargar(`${DIA}T22:29:00`, { cris_notif: cfg() });
    await z.page.clock.runFor(100e3);
    await z.page.click('#alFrase .alf-desp-no');
    igual(fail, '«No, gracias» se respeta', await z.page.evaluate(() => [localStorage.getItem('cris_desp_no'), document.getElementById('alDesp').textContent]), ['1', '']);
    await z.page.click('#alOk');
    await z.page.evaluate(() => alarmRing('n', t('notif_n_title'), '', () => {}));
    igual(fail, 'y la noche siguiente no vuelve a salir', await z.page.evaluate(() => document.getElementById('alDesp').textContent), '');
    await z.page.click('#alOk');
    await z.ctx.close();
  }
  const sk = (require('fs').readFileSync(require('path').join(ROOT, 'shared/sync.js'), 'utf8').match(/SKIP=new Set\(\[([^\]]*)\]/) || [])[1] || '';
  cierto(fail, 'el despertador es de cada aparato (no viaja con la cuenta)', /'cris_desp'/.test(sk));
  cierto(fail, 'la frase viaja con la cuenta (no está entre lo que se queda en el aparato)', sk.length > 0 && !/cris_alarm_frase/.test(sk));
  ok('alarma en pantalla, repeticiones, vista al abrir, sin permiso, rutina abierta, apagada, pantalla fija, su frase, «toca para oírla», sin recargar de noche y el despertador en este móvil');
};
