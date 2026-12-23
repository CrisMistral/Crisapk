/* ─── Código QR (para abrir la app en el móvil escaneando la pantalla del ordenador) ───
   Hecho a mano para no depender de nadie ni mandar la llave a un servicio de fuera:
   modo «bytes», corrección de errores M (o L si no cabe), versiones 1 a 15 (hasta ~400 letras).
   VBQR.matriz(texto) → filas de true/false (true = negro).
   VBQR.svg(texto)    → dibujo SVG con margen blanco, listo para meter en la página.
   Se copia dentro de apps-script/App.html con scripts/montar.js; las pruebas lo leen en Node. */
(function (raiz) {
  'use strict';

  // [codewords de corrección por bloque, bloques de grupo 1, datos por bloque g1, bloques g2, datos por bloque g2]
  var TABLA = {
    L: [null, [7, 1, 19, 0, 0], [10, 1, 34, 0, 0], [15, 1, 55, 0, 0], [20, 1, 80, 0, 0], [26, 1, 108, 0, 0],
      [18, 2, 68, 0, 0], [20, 2, 78, 0, 0], [24, 2, 97, 0, 0], [30, 2, 116, 0, 0], [18, 2, 68, 2, 69],
      [20, 4, 81, 0, 0], [24, 2, 92, 2, 93], [26, 4, 107, 0, 0], [30, 3, 115, 1, 116], [22, 5, 87, 1, 88]],
    M: [null, [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
      [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44],
      [30, 1, 50, 4, 51], [22, 6, 36, 2, 37], [22, 8, 37, 1, 38], [24, 4, 40, 5, 41], [24, 5, 41, 5, 42]]
  };
  var ALINEACION = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46],
    [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70]];
  var NIVEL_BITS = { L: 1, M: 0 };

  function datosDe(v, nivel) { var t = TABLA[nivel][v]; return t[1] * t[2] + t[3] * t[4]; }

  function utf8(texto) {
    var s = unescape(encodeURIComponent(String(texto))), out = [];
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }

  /* ── Reed-Solomon en GF(256) con el polinomio 0x11D ── */
  function mult(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 255;
  }
  function divisor(grado) {
    var r = [];
    for (var i = 0; i < grado - 1; i++) r.push(0);
    r.push(1);
    var raizG = 1;
    for (i = 0; i < grado; i++) {
      for (var j = 0; j < r.length; j++) {
        r[j] = mult(r[j], raizG);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      raizG = mult(raizG, 2);
    }
    return r;
  }
  function resto(datos, div) {
    var r = div.map(function () { return 0; });
    datos.forEach(function (b) {
      var f = b ^ r.shift();
      r.push(0);
      div.forEach(function (c, i) { r[i] ^= mult(c, f); });
    });
    return r;
  }

  /* ── Bits de datos: modo bytes, longitud, texto, fin y relleno ── */
  function codewords(bytes, v, nivel) {
    var bits = [];
    var poner = function (valor, n) { for (var i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1); };
    poner(4, 4);
    poner(bytes.length, v < 10 ? 8 : 16);
    bytes.forEach(function (b) { poner(b, 8); });
    var cap = datosDe(v, nivel) * 8;
    poner(0, Math.min(4, cap - bits.length));
    while (bits.length % 8) bits.push(0);
    var out = [];
    for (var i = 0; i < bits.length; i += 8) {
      var b = 0;
      for (var j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      out.push(b);
    }
    for (var p = 0; out.length < cap / 8; p++) out.push(p % 2 ? 0x11 : 0xec);
    return out;
  }

  /* ── Bloques con su corrección, entrelazados ── */
  function entrelazar(datos, v, nivel) {
    var t = TABLA[nivel][v], div = divisor(t[0]), bloques = [], off = 0, i, j;
    for (i = 0; i < t[1] + t[3]; i++) {
      var n = i < t[1] ? t[2] : t[4];
      var trozo = datos.slice(off, off + n);
      off += n;
      bloques.push({ d: trozo, c: resto(trozo, div) });
    }
    var out = [], max = Math.max(t[2], t[4]);
    for (i = 0; i < max; i++) bloques.forEach(function (b) { if (i < b.d.length) out.push(b.d[i]); });
    for (j = 0; j < t[0]; j++) bloques.forEach(function (b) { out.push(b.c[j]); });
    return out;
  }

  /* ── La matriz ── */
  function Matriz(v) {
    this.v = v;
    this.n = v * 4 + 17;
    this.m = [];
    this.f = [];   // casillas fijas (patrones), que no llevan datos ni máscara
    for (var y = 0; y < this.n; y++) {
      this.m.push(new Array(this.n).fill(false));
      this.f.push(new Array(this.n).fill(false));
    }
  }
  Matriz.prototype.fijar = function (x, y, negro) { this.m[y][x] = !!negro; this.f[y][x] = true; };

  Matriz.prototype.patrones = function () {
    var n = this.n, self = this, i;
    for (i = 0; i < n; i++) { this.fijar(6, i, i % 2 === 0); this.fijar(i, 6, i % 2 === 0); }
    var buscador = function (cx, cy) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        var d = Math.max(Math.abs(dx), Math.abs(dy));
        self.fijar(x, y, d !== 2 && d !== 4);
      }
    };
    buscador(3, 3); buscador(n - 4, 3); buscador(3, n - 4);
    var al = ALINEACION[this.v], k = al.length;
    for (i = 0; i < k; i++) for (var j = 0; j < k; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === k - 1) || (i === k - 1 && j === 0)) continue;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++)
        this.fijar(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    this.formato(NIVEL_BITS.M, 0);   // reserva el sitio (se pinta bien al final)
    this.version();
  };

  Matriz.prototype.formato = function (nivelBits, mascara) {
    var dato = (nivelBits << 3) | mascara, r = dato, i, n = this.n;
    for (i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    var bits = ((dato << 10) | r) ^ 0x5412;
    var b = function (i) { return ((bits >>> i) & 1) === 1; };
    for (i = 0; i <= 5; i++) this.fijar(8, i, b(i));
    this.fijar(8, 7, b(6));
    this.fijar(8, 8, b(7));
    this.fijar(7, 8, b(8));
    for (i = 9; i < 15; i++) this.fijar(14 - i, 8, b(i));
    for (i = 0; i < 8; i++) this.fijar(n - 1 - i, 8, b(i));
    for (i = 8; i < 15; i++) this.fijar(8, n - 15 + i, b(i));
    this.fijar(8, n - 8, true);   // la casilla que siempre es negra
  };

  Matriz.prototype.version = function () {
    if (this.v < 7) return;
    var r = this.v, i;
    for (i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    var bits = (this.v << 12) | r;
    for (i = 0; i < 18; i++) {
      var negro = ((bits >>> i) & 1) === 1, a = this.n - 11 + (i % 3), b = Math.floor(i / 3);
      this.fijar(a, b, negro);
      this.fijar(b, a, negro);
    }
  };

  Matriz.prototype.colocar = function (cw) {
    var i = 0, n = this.n, total = cw.length * 8;
    for (var der = n - 1; der >= 1; der -= 2) {
      if (der === 6) der = 5;
      for (var paso = 0; paso < n; paso++) {
        for (var j = 0; j < 2; j++) {
          var x = der - j, sube = ((der + 1) & 2) === 0, y = sube ? n - 1 - paso : paso;
          if (!this.f[y][x] && i < total) {
            this.m[y][x] = ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
            i++;
          }
        }
      }
    }
  };

  var MASCARAS = [
    function (x, y) { return (x + y) % 2 === 0; },
    function (x, y) { return y % 2 === 0; },
    function (x) { return x % 3 === 0; },
    function (x, y) { return (x + y) % 3 === 0; },
    function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; },
    function (x, y) { return (x * y) % 2 + (x * y) % 3 === 0; },
    function (x, y) { return ((x * y) % 2 + (x * y) % 3) % 2 === 0; },
    function (x, y) { return ((x + y) % 2 + (x * y) % 3) % 2 === 0; }
  ];
  Matriz.prototype.enmascarar = function (k) {
    for (var y = 0; y < this.n; y++) for (var x = 0; x < this.n; x++)
      if (!this.f[y][x] && MASCARAS[k](x, y)) this.m[y][x] = !this.m[y][x];
  };

  /** Penalización de la norma: rachas, cuadros 2×2, falsos buscadores y equilibrio de negro. */
  Matriz.prototype.penalizacion = function () {
    var n = this.n, m = this.m, p = 0, x, y, negros = 0;
    var lineas = [];
    for (y = 0; y < n; y++) lineas.push(m[y]);
    for (x = 0; x < n; x++) { var col = []; for (y = 0; y < n; y++) col.push(m[y][x]); lineas.push(col); }
    lineas.forEach(function (l) {
      var racha = 1;
      for (var i = 1; i <= l.length; i++) {
        if (i < l.length && l[i] === l[i - 1]) racha++;
        else { if (racha >= 5) p += racha - 2; racha = 1; }
      }
      var s = l.map(function (b) { return b ? '1' : '0'; }).join('');
      var re = /(?=(10111010000|00001011101))/g;
      while (re.exec(s)) { p += 40; re.lastIndex++; }
    });
    for (y = 0; y < n - 1; y++) for (x = 0; x < n - 1; x++) {
      var c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
    }
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) if (m[y][x]) negros++;
    p += Math.floor(Math.abs(negros * 20 - n * n * 10) / (n * n)) * 10;
    return p;
  };

  function matriz(texto) {
    var bytes = utf8(texto), v, nivel = null;
    ['M', 'L'].some(function (nv) {
      for (var i = 1; i <= 15; i++) {
        var cabecera = 4 + (i < 10 ? 8 : 16);
        if (cabecera + bytes.length * 8 <= datosDe(i, nv) * 8) { v = i; nivel = nv; return true; }
      }
      return false;
    });
    if (!nivel) throw new Error('Demasiado texto para un código QR');
    var cw = entrelazar(codewords(bytes, v, nivel), v, nivel);
    var mejor = null, mejorP = Infinity;
    for (var k = 0; k < 8; k++) {
      var q = new Matriz(v);
      q.patrones();
      q.colocar(cw);
      q.enmascarar(k);
      q.formato(NIVEL_BITS[nivel], k);
      var p = q.penalizacion();
      if (p < mejorP) { mejor = q; mejorP = p; }
    }
    return mejor.m.map(function (fila) { return fila.slice(); });
  }

  function svg(texto, margen) {
    var m = matriz(texto), n = m.length, q = margen == null ? 4 : margen, d = '';
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (m[y][x]) d += 'M' + (x + q) + ' ' + (y + q) + 'h1v1h-1z';
    var t = n + 2 * q;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + t + ' ' + t + '" shape-rendering="crispEdges" role="img" aria-label="Código QR">' +
      '<rect width="' + t + '" height="' + t + '" fill="#fff"/><path fill="#000" d="' + d + '"/></svg>';
  }

  var api = { matriz: matriz, svg: svg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.VBQR = api;
})(this);
