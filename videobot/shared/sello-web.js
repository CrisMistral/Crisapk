/* ─── Sello en el navegador (la app del móvil) ───
   La misma receta que worker/lib/sello.js y apps-script/Codigo.gs (sellar_/abrir_), con
   WebCrypto: bloques HMAC-SHA256 mezclados con el texto, y firma HMAC-SHA256 que se comprueba
   antes de descifrar. La app usa su propia llave (VIDEOBOT_APP), no la del robot.
   Se copia dentro de apps-script/App.html con scripts/montar.js; en Node 22 también funciona
   (lo usan las pruebas). */
(function (raiz) {
  'use strict';
  var cs = (typeof crypto !== 'undefined' && crypto.subtle) ? crypto : null;
  var te = new TextEncoder(), td = new TextDecoder();

  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function deB64url(texto) {
    var s = String(texto || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function unir() {
    var n = 0, i;
    for (i = 0; i < arguments.length; i++) n += arguments[i].length;
    var out = new Uint8Array(n), off = 0;
    for (i = 0; i < arguments.length; i++) { out.set(arguments[i], off); off += arguments[i].length; }
    return out;
  }
  function clave(bytes) {
    if (!cs) return Promise.reject(new Error('Este navegador no puede cifrar: ábrelo en Chrome o Safari.'));
    return cs.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  }
  function firmar(k, datos) { return cs.subtle.sign('HMAC', k, datos).then(function (b) { return new Uint8Array(b); }); }

  function claves(llave) {
    var maestra;
    try { maestra = deB64url(llave); } catch (e) { maestra = new Uint8Array(0); }
    if (maestra.length < 32) return Promise.reject(new Error('La llave de la app no es válida: vuelve a conectarla.'));
    return clave(maestra).then(function (m) {
      return Promise.all([firmar(m, te.encode('videobot-cifrar')), firmar(m, te.encode('videobot-firmar'))]);
    }).then(function (r) { return Promise.all([clave(r[0]), clave(r[1])]); })
      .then(function (k) { return { kc: k[0], kf: k[1] }; });
  }

  /** Bloques HMAC(kc, nonce‖contador de 4 bytes) hasta tener n bytes. */
  function flujo(kc, nonce, n) {
    var bloques = [];
    for (var i = 0; i * 32 < n; i++) {
      var c = new Uint8Array([(i >>> 24) & 255, (i >>> 16) & 255, (i >>> 8) & 255, i & 255]);
      bloques.push(firmar(kc, unir(nonce, c)));
    }
    return Promise.all(bloques).then(function (bs) { return unir.apply(null, bs).subarray(0, n); });
  }

  function sellar(llave, datos) {
    var claro = te.encode(JSON.stringify(datos)), nonce = new Uint8Array(16), k;
    if (cs) cs.getRandomValues(nonce);
    return claves(llave).then(function (x) { k = x; return flujo(k.kc, nonce, claro.length); })
      .then(function (ks) {
        var cifrado = new Uint8Array(claro.length);
        for (var i = 0; i < claro.length; i++) cifrado[i] = claro[i] ^ ks[i];
        return firmar(k.kf, unir(nonce, cifrado)).then(function (f) { return b64url(unir(nonce, cifrado, f)); });
      });
  }

  /** Comprueba la firma y descifra: devuelve los bytes tal cual (la respuesta puede venir comprimida). */
  function abrirBytes(llave, sello) {
    var todo, k;
    try { todo = deB64url(sello); } catch (e) { return Promise.reject(new Error('Respuesta rota.')); }
    if (todo.length < 48) return Promise.reject(new Error('Respuesta rota.'));
    var nonce = todo.subarray(0, 16), cifrado = todo.subarray(16, todo.length - 32), firma = todo.subarray(todo.length - 32);
    return claves(llave).then(function (x) { k = x; return firmar(k.kf, unir(nonce, cifrado)); })
      .then(function (bien) {
        var dif = 0;
        for (var i = 0; i < 32; i++) dif |= firma[i] ^ bien[i];
        if (dif) throw new Error('El sello no coincide: la llave de la app ya no vale.');
        return flujo(k.kc, nonce, cifrado.length);
      })
      .then(function (ks) {
        var claro = new Uint8Array(cifrado.length);
        for (var i = 0; i < cifrado.length; i++) claro[i] = cifrado[i] ^ ks[i];
        return claro;
      });
  }
  function abrir(llave, sello) {
    return abrirBytes(llave, sello).then(function (claro) { return JSON.parse(td.decode(claro)); });
  }

  var api = { sellar: sellar, abrir: abrir, abrirBytes: abrirBytes, b64url: b64url, deB64url: deB64url };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.VBSELLO = api;
})(this);
