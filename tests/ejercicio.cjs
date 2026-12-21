/* Calistenia: el circuito de lunes a viernes se hace UNA vez (lo pidió ella; antes eran dos),
   sin textos de «Ronda 1 de 1» ni «×2 rondas», en los tres idiomas */
const { abrir, igual, cierto } = require('./lib.cjs');

module.exports = async ({ browser, base, fail, ok }) => {
  for (const lang of ['es', 'en', 'fr']) {
    const { ctx, page, errs } = await abrir(browser, { time: '2026-12-02T10:00:00+01:00', lang });
    await page.goto(base + 'modules/ejercicios-hiit.html');
    const r = await page.evaluate(() => [0, 1, 2, 3, 4].map((i) => {
      const d = buildDay(i), main = d.items.filter((x) => x.sec === 'main');
      return { main: main.length, slots: WEEK[i].circuit.length, rondas: [...new Set(main.map((x) => x.rounds))], rep: main.some((x) => x.repeat), mins: d.mins };
    }));
    r.forEach((d, i) => {
      igual(fail, `${lang}: día ${i + 1}, el circuito se hace una vez`, [d.main, d.rondas, d.rep], [d.slots, [1], false]);
    });
    // con una sola ronda, lo que se hace con un lado se hace a la derecha y luego a la izquierda en el mismo ejercicio
    const lados = await page.evaluate(() => ['lunge', 'lunge_short', 'lunge_knee', 'deadbug_easy', 'birddog_easy', 'birddog_crunch', 'bridge1leg', 'floordip_leg', 'donkey', 'sldl', 'sideplank']
      .filter((id) => EX[id].sd !== 2));
    igual(fail, `${lang}: los ejercicios de un solo lado se hacen a los dos lados`, lados, []);
    const zancada = await page.evaluate(() => { localStorage.setItem('cris_calis_level', '1'); const d = buildDay(0); return d.items.find((x) => x.id === 'lunge'); });
    igual(fail, `${lang}: la zancada (lunes, nivel medio) va derecha e izquierda en el mismo ejercicio`, zancada && zancada.sides, 2);
    await page.evaluate(() => openDay(0));
    const txt = await page.textContent('#ex-list');
    cierto(fail, `${lang}: la lista no habla de dos rondas`, !/×2 (rondas|rounds|tours)|2 (rondas|rounds|tours)/.test(txt));
    const lbl = await page.evaluate(() => secLabel(CUR.items.find((x) => x.sec === 'main')));
    cierto(fail, `${lang}: en la sesión no pone «Ronda 1 de 1» (${lbl})`, !/1 (de|of|sur) 1/.test(lbl.split('·')[0]));
    if (lang === 'es') {
      // silenciar el ejercicio: solo aquí y en este aparato (los ajustes que viajan con la cuenta no cambian)
      const m = await page.evaluate(() => { const antes = localStorage.getItem('cris_cfg'); xsToggleMute(); const r = { mudo: !__allow('voice') && !__allow('sound'), local: localStorage.getItem('cris_hiit_mute'), cfg: localStorage.getItem('cris_cfg') === antes };
        xsToggleMute(); r.vuelve = __allow('voice') && __allow('sound') && localStorage.getItem('cris_hiit_mute') === null; return r; });
      igual(fail, 'silenciar el ejercicio no toca los ajustes que viajan, y se puede deshacer', m, { mudo: true, local: '1', cfg: true, vuelve: true });
      const viejo = await page.evaluate(() => { localStorage.setItem('cris_cfg', JSON.stringify({ voice: false, sound: false, _aud: { voice: true, sound: true } })); xsToggleMute(); const c = JSON.parse(localStorage.getItem('cris_cfg')); return [c.voice, c.sound, '_aud' in c]; });
      igual(fail, 'un silencio de antes (guardado en los ajustes) se quita con el mismo botón', viejo, [true, true, false]);
    }
    if (lang === 'es') ok(`sesiones de ${r.map((d) => d.mins).join(', ')} min`);
    if (errs.length) fail(`${lang}: errores: ` + errs.join(' | '));
    await ctx.close();
  }

  /* 🩹 Hombro (manguito rotador): 5 minutos, en las dos pestañas, y en los tres idiomas */
  for (const lang of ['es', 'en', 'fr']) {
    const { ctx, page, errs } = await abrir(browser, { time: '2026-12-21T10:00:00+01:00', lang });
    await page.goto(base + 'modules/ejercicios-hiit.html'); await page.waitForTimeout(300);
    const r = await page.evaluate(() => { const v = []; ['pil', 'cal'].forEach((m) => { setMode(m); v.push(!!document.querySelector('#sh-zone .sh-z')); });
      openPilZone('hombro'); return { tarjeta: v, mins: CUR.mins, n: CUR.items.length, nombres: CUR.items.map((x) => x.name), sin: CUR.items.filter((x) => !x.name || !x.desc || !x.voice).length }; });
    igual(fail, `${lang}: hombro en pilates y calistenia, ~5 min, 6 ejercicios con sus textos`, [r.tarjeta, r.mins, r.n, r.sin], [[true, true], 5, 6, 0]);
    if (lang !== 'es') cierto(fail, `${lang}: nombres traducidos (${r.nombres[1]})`, !/lado que duele|Juntar/.test(r.nombres.join(' ')));
    if (errs.length) fail(`hombro ${lang}: errores: ` + errs.join(' | '));
    await ctx.close();
  }

  /* Pilates con voz: aunque se pulse ⏭ o pausa en cada descanso y cada cuenta atrás (lo que corta el aviso
     «Siguiente: …»), cada ejercicio se oye nombrado entero al empezar. Voz de mentira que apunta qué frases
     terminan y cuáles se cortan. */
  for (const modo of ['salta', 'pausa']) {
    const { ctx, page, errs } = await abrir(browser, { time: '2026-12-16T10:00:00+01:00', storage: { cris_ex_mode: '"pil"' } });
    await ctx.addInitScript(() => {
      window.__ok = []; window.__cut = [];
      const ss = { speaking: false, pending: false, paused: false, _t: null, _u: null, getVoices: () => [], addEventListener() {},
        speak(u) { if (this._t) { clearTimeout(this._t); window.__cut.push(this._u.text); }
          this.speaking = true; this._u = u; if (u.onstart) u.onstart();
          this._t = setTimeout(() => { this.speaking = false; this._t = null; window.__ok.push(u.text); if (u.onend) u.onend(); }, Math.max(700, u.text.length * 80)); },
        cancel() { if (!this._t) return; clearTimeout(this._t); this._t = null; this.speaking = false; window.__cut.push(this._u.text); if (this._u.onerror) this._u.onerror({ error: 'interrupted' }); },
        resume() {}, pause() {} };
      Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true });
      window.SpeechSynthesisUtterance = function (t) { this.text = t; };
      window.requestAnimationFrame = () => 0; // la figura no hace falta: solo se escucha la voz
    });
    await page.goto(base + 'modules/ejercicios-hiit.html');
    await page.evaluate(() => { const s = pilState(); s.lv = 1; localStorage.setItem('cris_pil_v1', JSON.stringify(s)); openPilDay(2); beginAll(); });
    let antes = '';
    for (let i = 0; i < 4000; i++) {
      await page.clock.runFor(500);
      const st = await page.evaluate(() => S.phase + ':' + S.exIdx);
      if (st.startsWith('done')) break;
      if (st !== antes && /^(rest|prep):/.test(st) && !st.endsWith(':0')) {
        await page.clock.runFor(500);
        if (modo === 'salta') await page.evaluate(() => skipPhase());
        else { await page.evaluate(() => togglePlay()); await page.clock.runFor(2000); await page.evaluate(() => togglePlay()); }
      }
      antes = st;
    }
    const v = await page.evaluate(() => ({ fin: S.phase, nombres: CUR.items.map((x) => x.name), ok: window.__ok, cortes: window.__cut.length }));
    const sinOir = v.nombres.filter((n) => !v.ok.some((l) => l.includes(n)));
    igual(fail, `pilates (${modo === 'salta' ? '⏭ en cada descanso' : 'pausa en cada descanso'}): todos los ejercicios se oyen nombrados`, [v.fin, sinOir], ['done', []]);
    cierto(fail, `pilates (${modo}): la prueba de verdad corta avisos (${v.cortes})`, v.cortes > 5);
    if (errs.length) fail(`pilates ${modo}: errores: ` + errs.join(' | '));
    await ctx.close();
  }
};
