"""VideoBot · Formato «museo»: dibuja todo lo que va alrededor del vídeo.

Uso: python3 -I museo.py encargo.json
Lee el encargo (lo prepara worker/lib/museo.js) y deja en su carpeta de salida:
  decor.png            pared pastel con grano, sombra, marco dorado con rosetas, lamparita y zócalo
  banda_<k>.ffconcat   cartelita y subtítulos de cada trozo de charla (PNG transparentes con su duración)
  capitulo_<k>.ffconcat  cartela de capítulo, con el texto apareciendo como con una máscara
  musica.wav           música original (vals de clavecín o tic-tac) que baja cuando hablas
  portada.jpg / miniatura.jpg  portada vertical y miniatura de YouTube, sin tu cara
  museo.json           dónde va cada cosa (para FFmpeg)
Solo usa Pillow y numpy. No imprime textos del vídeo (los registros de GitHub son públicos).
"""
import json
import math
import os
import sys
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


def hexa(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


PINK, MINT, SKY, LILAC = hexa('#EBC0C2'), hexa('#A8D5BA'), hexa('#A9CFE6'), hexa('#C9B6E4')
MUST, MUSTL, MUSTD = hexa('#D9A441'), hexa('#F0C978'), hexa('#A9782A')
BURG, RED, CREAM, PAPER = hexa('#7A1F2B'), hexa('#C8323C'), hexa('#FFF4E0'), hexa('#F3E6CC')
PAREDES = {'rosa': PINK, 'menta': MINT, 'cielo': SKY, 'lila': LILAC, 'mostaza': hexa('#EED9A0')}
ZOCALO = {'rosa': MINT, 'menta': PINK, 'cielo': PINK, 'lila': MINT, 'mostaza': SKY}
FPS = 30


def eout(u):
    u = min(1.0, max(0.0, u))
    return 1 - (1 - u) ** 3


# ───────────── tipografías ─────────────
class Letras:
    """Jost (mayúsculas espaciadas), Cormorant cursiva, Lexend (subtítulos). Si faltan: DejaVu."""

    def __init__(self, carpeta):
        self.carpeta = carpeta or ''
        self.cache = {}
        self.reserva = {
            'J': '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
            'CI': '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
            'LX': '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        }
        self.archivos = {'J': 'Jost.ttf', 'CI': 'Cormorant-Italic.ttf', 'LX': 'Lexend.ttf'}

    def __call__(self, k, tam, peso=None):
        tam = max(6, int(round(tam)))
        clave = (k, tam, peso)
        if clave not in self.cache:
            ruta = os.path.join(self.carpeta, self.archivos[k])
            try:
                f = ImageFont.truetype(ruta, tam)
                if peso:
                    try:
                        f.set_variation_by_axes([peso])
                    except Exception:
                        pass
            except Exception:
                f = ImageFont.truetype(self.reserva[k], tam) if os.path.exists(self.reserva[k]) else ImageFont.load_default()
            self.cache[clave] = f
        return self.cache[clave]


def ancho(f, txt, espacio=0):
    if not espacio:
        return f.getlength(txt)
    return sum(f.getlength(c) for c in txt) + espacio * max(0, len(txt) - 1)


def texto_img(f, txt, color, espacio=0):
    """Texto en una imagen RGBA recortada a lo que ocupa."""
    asc, desc = f.getmetrics()
    w = int(math.ceil(ancho(f, txt, espacio))) + 16
    h = asc + desc + 16
    im = Image.new('RGBA', (max(4, w), h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if not espacio:
        d.text((8, 8), txt, font=f, fill=color + (255,))
    else:
        x = 8
        for c in txt:
            d.text((x, 8), c, font=f, fill=color + (255,))
            x += f.getlength(c) + espacio
    caja = im.getbbox()
    return im.crop(caja) if caja else im


def ajustar(letras, k, tam, peso, txt, color, maxw, minimo, espacio=0):
    while True:
        im = texto_img(letras(k, tam, peso), txt, color, espacio)
        if im.width <= maxw or tam <= minimo:
            return im
        tam -= 1


def partir(f, txt, maxw, espacio=0):
    """Parte en líneas; si salen dos, las equilibra."""
    pal = txt.split()
    lineas, cur = [], ''
    for p in pal:
        t = (cur + ' ' + p).strip()
        if ancho(f, t, espacio) > maxw and cur:
            lineas.append(cur)
            cur = p
        else:
            cur = t
    if cur:
        lineas.append(cur)
    if len(lineas) == 2:
        mejor = None
        for q in range(1, len(pal)):
            a, b = ' '.join(pal[:q]), ' '.join(pal[q:])
            la, lb = ancho(f, a, espacio), ancho(f, b, espacio)
            if la <= maxw and lb <= maxw and (mejor is None or abs(la - lb) < mejor[0]):
                mejor = (abs(la - lb), [a, b])
        if mejor:
            lineas = mejor[1]
    return lineas or ['']


def pegar_centro(base, im, cx, cy):
    base.alpha_composite(im, (int(round(cx - im.width / 2)), int(round(cy - im.height / 2))))


# ───────────── geometría ─────────────
def geometria(lienzo):
    if lienzo == 'horizontal':
        W, H = 1920, 1080
        g = dict(W=W, H=H, X0=710, Y0=106, IW=500, IH=654, MO=30, PLY=850, SUBY=984, BANDY=790,
                 ZY=1046, k=0.74, lamp=(12, 40, 64), barra=260)
    else:
        W, H = 1080, 1920
        g = dict(W=W, H=H, X0=150, Y0=236, IW=780, IH=1020, MO=46, PLY=1386, SUBY=1566, BANDY=1300,
                 ZY=1692, k=1.0, lamp=(70, 128, 164), barra=400)
    g['X1'], g['Y1'] = g['X0'] + g['IW'], g['Y0'] + g['IH']
    return g


def ruido(h, w, escala, sigma, semilla):
    r = np.random.default_rng(semilla)
    n = r.standard_normal((max(2, h // escala), max(2, w // escala))).astype(np.float32)
    im = Image.fromarray(((n * 40) + 128).clip(0, 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
    if sigma:
        im = im.filter(ImageFilter.GaussianBlur(sigma))
    return (np.asarray(im, np.float32) - 128) / 40


def pared(g, color, semilla=7, zocalo=None):
    W, H = g['W'], g['H']
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    a = np.empty((H, W, 3), np.float32)
    a[:] = color
    a *= (1 + ruido(H, W, 40, 8, semilla)[..., None] * 0.012)
    a *= (1 + ruido(H, W, 3, 0, semilla + 1)[..., None] * 0.018)          # grano fino
    a *= (1.03 - 0.07 * (yy / H))[..., None]
    luz = np.exp(-((xx - W / 2) / (430 * g['k'])) ** 2 - ((yy - (g['Y0'] + 14)) / (330 * g['k'])) ** 2) * 0.10
    a *= (1 + luz[..., None])
    if zocalo:
        z = g['ZY']
        a[z + 20:] *= 0.93
        a[z:z + 20] = zocalo
        a[z + 3:z + 5] = BURG
        a[z + 16:z + 18] = BURG
    return a


def dentro(g, xx, yy, o):
    return (xx >= g['X0'] - o) & (xx < g['X1'] + o) & (yy >= g['Y0'] - o) & (yy < g['Y1'] + o)


def circulo(im, cx, cy, r, relleno, borde=None, grosor=0):
    """Círculo suave (dibujado a 4x y reducido)."""
    s = 4
    t = int(math.ceil(r + grosor + 2))
    capa = Image.new('RGBA', (2 * t * s, 2 * t * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(capa)
    c = t * s
    d.ellipse([c - r * s, c - r * s, c + r * s, c + r * s], fill=relleno + (255,),
              outline=(borde + (255,)) if borde else None, width=int(grosor * s))
    capa = capa.resize((2 * t, 2 * t), Image.LANCZOS)
    im.alpha_composite(capa, (int(round(cx - t)), int(round(cy - t))))


def decor(g, nombre_pared):
    W, H, MO = g['W'], g['H'], g['MO']
    color = PAREDES.get(nombre_pared, PINK)
    a = pared(g, color, zocalo=ZOCALO.get(nombre_pared, MINT))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    # sombra del cuadro en la pared
    som = Image.new('L', (W, H), 0)
    ImageDraw.Draw(som).rectangle([g['X0'] - MO + 14 * g['k'], g['Y0'] - MO + 22 * g['k'],
                                   g['X1'] + MO + 14 * g['k'], g['Y1'] + MO + 22 * g['k']], fill=255)
    som = np.asarray(som.filter(ImageFilter.GaussianBlur(16 * g['k'])), np.float32) / 255 * 0.42
    a *= (1 - som)[..., None]
    # moldura dorada: anillos, biseles y luz según el lado
    m = lambda o0, o1: dentro(g, xx, yy, o1) & ~dentro(g, xx, yy, o0)
    marco = m(0, MO)
    tono = 1 + 0.18 * (((W / 2 - xx) / W) + ((H / 2 - yy) / H))
    a[marco] = (np.array(MUST, np.float32)[None, :] * tono[marco][:, None])
    q = lambda v: max(1, int(round(v * g['k'])))
    for o0, o1, col in ((MO - q(8), MO - q(4), MUSTL), (q(18), q(21), MUSTD), (q(30), q(33), MUSTL), (q(4), q(7), MUSTD), (0, q(4), BURG)):
        a[m(o0, o1)] = col
    X0, Y0, X1, Y1 = g['X0'], g['Y0'], g['X1'], g['Y1']
    arriba = (yy < Y0) & (xx > yy - Y0 + X0 - 1) & (xx < X1 + (Y0 - yy))
    izq = (xx < X0) & ~arriba
    abajo = (yy >= Y1) & ~izq
    der = (xx >= X1) & (yy < Y1) & (yy >= Y0)
    for zona, f in ((arriba, 1.08), (izq, 1.04), (abajo, 0.86), (der, 0.92)):
        a[zona & marco] *= f
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).convert('RGBA')
    # rosetas en las esquinas
    for cx, cy in ((X0 - MO / 2, Y0 - MO / 2), (X1 + MO / 2, Y0 - MO / 2), (X0 - MO / 2, Y1 + MO / 2), (X1 + MO / 2, Y1 + MO / 2)):
        circulo(im, cx, cy, 17 * g['k'], MUSTL, BURG, 3 * g['k'])
        circulo(im, cx, cy, 7 * g['k'], RED)
    # lamparita de latón encima del cuadro
    d = ImageDraw.Draw(im)
    cx = W / 2
    top, y0, y1 = g['lamp']
    k, bw = g['k'], g['barra'] / 2
    d.rounded_rectangle([cx - 26 * k, top, cx + 26 * k, top + 34 * k], int(8 * k), fill=MUSTD + (255,), outline=BURG + (255,), width=max(2, int(3 * k)))
    d.line([cx, top + 34 * k, cx, y0], fill=MUSTD + (255,), width=max(4, int(8 * k)))
    for i in range(30):
        u = i / 29
        w_ = min(1.0, abs(u - 0.35) * 1.4)
        col = tuple(int(round(MUSTL[j] + (MUSTD[j] - MUSTL[j]) * w_)) for j in range(3))
        yv = y0 + u * (y1 - y0 - 2)
        d.rectangle([cx - bw, yv, cx + bw, yv + 2], fill=col + (255,))
    d.rounded_rectangle([cx - bw, y0, cx + bw, y1], int(14 * k), outline=BURG + (255,), width=max(2, int(3 * k)))
    for sx in (-1, 1):
        d.ellipse([cx + sx * bw - 12 * k, y0, cx + sx * bw + 12 * k, y1], fill=MUSTD + (255,), outline=BURG + (255,), width=max(2, int(3 * k)))
    return im.convert('RGB')


# ───────────── cartelita, subtítulos y frases clave ─────────────
class Dibujos:
    def __init__(self, letras, g):
        self.l, self.g, self.cache = letras, g, {}

    def cartela(self, l1, l2):
        clave = ('c', l1, l2)
        if clave in self.cache:
            return self.cache[clave]
        k = self.g['k']
        W_, H_ = int(640 * k), int(112 * k)
        p = int(12 * k) + 4
        im = Image.new('RGBA', (W_ + 2 * p, H_ + 2 * p + 8), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([p, p + 8 * k, W_ + p, H_ + p + 8 * k], int(10 * k), fill=(90, 40, 40, 70))
        im = im.filter(ImageFilter.GaussianBlur(6 * k))
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([p, p, W_ + p, H_ + p], int(10 * k), fill=MUSTD + (255,))
        d.rounded_rectangle([p + 5 * k, p + 5 * k, W_ + p - 5 * k, H_ + p - 5 * k], int(8 * k), fill=CREAM + (255,))
        d.rounded_rectangle([p + 11 * k, p + 11 * k, W_ + p - 11 * k, H_ + p - 11 * k], int(6 * k), outline=MUST + (255,), width=2)
        if l1:
            t1 = ajustar(self.l, 'J', 30 * k, 600, l1.upper(), BURG, W_ - 60 * k, 16 * k, espacio=5 * k)
            pegar_centro(im, t1, im.width / 2, p + 34 * k)
        if l2:
            t2 = ajustar(self.l, 'CI', 40 * k, 600, l2, BURG, W_ - 50 * k, 20 * k)
            pegar_centro(im, t2, im.width / 2, p + (76 if l1 else 56) * k)
        self.cache[clave] = im
        return im

    def subtitulo(self, txt):
        clave = ('s', txt)
        if clave in self.cache:
            return self.cache[clave]
        k = self.g['k']
        f = self.l('LX', 50 * k, 500)
        lineas = partir(f, txt, 880 * k if self.g['W'] < self.g['H'] else 1300 * k)
        ims = [texto_img(f, x, CREAM) for x in lineas]
        paso = 70 * k
        asc = f.getmetrics()[0]
        wt = max(i.width for i in ims)
        ht = paso * (len(ims) - 1) + asc
        W_, H_ = int(wt + 60 * k), int(ht + 40 * k)
        im = Image.new('RGBA', (W_, H_), (0, 0, 0, 0))
        ImageDraw.Draw(im).rounded_rectangle([0, 0, W_ - 1, H_ - 1], int(18 * k), fill=(58, 14, 24, 222))
        for i, x in enumerate(ims):
            pegar_centro(im, x, W_ / 2, 20 * k + asc / 2 + i * paso + 2)
        self.cache[clave] = im
        return im

    def clave(self, txt):
        clave = ('k', txt)
        if clave in self.cache:
            return self.cache[clave]
        k = self.g['k']
        f = self.l('LX', 58 * k, 600)
        lineas = partir(f, txt, 860 * k if self.g['W'] < self.g['H'] else 1200 * k)
        ims = [texto_img(f, x, BURG) for x in lineas]
        paso = 76 * k
        asc = f.getmetrics()[0]
        wt = max(i.width for i in ims)
        ht = paso * (len(ims) - 1) + asc
        W_, H_ = int(wt + 110 * k), int(ht + 66 * k)
        m = int(20 * k)
        im = Image.new('RGBA', (W_ + 2 * m, H_ + 2 * m), (0, 0, 0, 0))
        ImageDraw.Draw(im).rounded_rectangle([m, m + 8 * k, W_ + m, H_ + m + 8 * k], int(18 * k), fill=(80, 20, 30, 90))
        im = im.filter(ImageFilter.GaussianBlur(9 * k))
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([m, m, W_ + m - 1, H_ + m - 1], int(18 * k), fill=CREAM + (255,))
        d.rounded_rectangle([m + 11 * k, m + 11 * k, W_ + m - 12 * k, H_ + m - 12 * k], int(11 * k), outline=BURG + (255,), width=max(2, int(3 * k)))
        for i, x in enumerate(ims):
            pegar_centro(im, x, (W_ + 2 * m) / 2, m + 33 * k + asc / 2 + i * paso)
        self.cache[clave] = im
        return im


def escalar(im, sx, sy, alfa=1.0):
    w, h = max(1, int(round(im.width * sx))), max(1, int(round(im.height * sy)))
    out = im.resize((w, h), Image.LANCZOS) if (w, h) != im.size else im.copy()
    if alfa < 1:
        a = np.asarray(out, np.float32)
        a[..., 3] *= alfa
        out = Image.fromarray(a.clip(0, 255).astype(np.uint8), 'RGBA')
    return out


def banda(g, dib, seg, carpeta, nombre, almacen):
    """Lista ffconcat con la cartelita y los subtítulos de un trozo de charla."""
    dur = max(1.0 / FPS, float(seg['dur']))
    nf = max(1, int(round(dur * FPS)))
    W, BH = g['W'], g['H'] - g['BANDY']
    cartelas = sorted(seg.get('cartelas') or [], key=lambda c: c['t'])
    subs = sorted(seg.get('subtitulos') or [], key=lambda s: s['t0'])
    marcas = {0, nf}
    giros = []
    for i, c in enumerate(cartelas):
        f0 = int(round(c['t'] * FPS))
        if i > 0 and 0 <= f0 < nf:
            giros.append(f0)
            for j in range(0, 9):
                marcas.add(min(nf, f0 + j))
    for s in subs:
        a, b = int(round(s['t0'] * FPS)), int(round(s['t1'] * FPS))
        for j in (0, 1, 2, 3):
            marcas.add(min(nf, max(0, a + j)))
        marcas.add(min(nf, max(0, b)))
    marcas = sorted(m for m in marcas if 0 <= m <= nf)

    def cartela_en(f):
        cur, prev = None, None
        for c in cartelas:
            if int(round(c['t'] * FPS)) <= f:
                prev, cur = cur, c
        return prev, cur

    def estado(f):
        prev, cur = cartela_en(f)
        giro = None
        if cur is not None and prev is not None:
            f0 = int(round(cur['t'] * FPS))
            if 0 <= f - f0 < 8:
                giro = (f - f0) / 8.0
        sub = None
        for s in subs:
            a, b = int(round(s['t0'] * FPS)), int(round(s['t1'] * FPS))
            if a <= f < b:
                sub = (s['txt'], bool(s.get('clave')), min(3, f - a))
        return (prev['l1'], prev['l2']) if (giro is not None and giro < 0.5) else ((cur['l1'], cur['l2']) if cur else None), giro, sub

    lineas = ['ffconcat version 1.0']
    ult = None
    for i in range(len(marcas) - 1):
        f, f2 = marcas[i], marcas[i + 1]
        if f2 <= f:
            continue
        est = estado(f)
        ruta = almacen.get(est)
        if ruta is None:
            im = Image.new('RGBA', (W, BH), (0, 0, 0, 0))
            cart, giro, sub = est
            if cart:
                c = dib.cartela(*cart)
                sy = abs(math.cos(math.pi * giro)) if giro is not None else 1.0
                if sy > 0.03:
                    pegar_centro(im, escalar(c, 1.0, sy), W / 2, g['PLY'] - g['BANDY'])
            if sub:
                txt, es_clave, paso = sub
                s_im = dib.clave(txt) if es_clave else dib.subtitulo(txt)
                u = eout((paso + 1) / 4.0)
                pegar_centro(im, escalar(s_im, 0.94 + 0.06 * u, 0.94 + 0.06 * u, 0.35 + 0.65 * u), W / 2, g['SUBY'] - g['BANDY'] + (6 if es_clave else 0))
            ruta = os.path.join(carpeta, 'b%05d.png' % len(almacen))
            im.save(ruta, compress_level=1)
            almacen[est] = ruta
        lineas.append("file '%s'" % os.path.basename(ruta))
        lineas.append('duration %.6f' % ((f2 - f) / FPS))
        ult = ruta
    if ult:
        lineas.append("file '%s'" % os.path.basename(ult))   # el último se repite (cosas de FFmpeg)
    with open(os.path.join(carpeta, nombre), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(lineas) + '\n')


# ───────────── cartelas de capítulo ─────────────
def capitulo(g, letras, cap, color, carpeta, nombre, semilla):
    W, H, k = g['W'], g['H'], g['k']
    vert = H > W
    a = np.empty((H, W, 3), np.float32)
    a[:] = color
    a *= (1 + ruido(H, W, 8, 2, semilla)[..., None] * 0.02)
    a *= (1 + ruido(H, W, 3, 0, semilla + 5)[..., None] * 0.015)
    fondo = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).convert('RGBA')
    d = ImageDraw.Draw(fondo)
    m1, m2 = int(70 * k), int(88 * k)
    d.rectangle([m1, m1, W - m1, H - m1], outline=BURG + (255,), width=max(3, int(5 * k)))
    d.rectangle([m2, m2, W - m2, H - m2], outline=BURG + (255,), width=2)
    for x, y in ((m2, m2), (W - m2, m2), (m2, H - m2), (W - m2, H - m2)):
        circulo(fondo, x, y, 9 * k, BURG)
    # piezas: (imagen o 'raya', centro y)
    base_y = 760 if vert else 330
    piezas = []
    num = 'CAPÍTULO ' + str(cap.get('n') or 'I')
    piezas.append((texto_img(letras('J', 44 * k, 600), num, BURG, espacio=14 * k), base_y))
    piezas.append(('raya', base_y + 80 * k))
    tam = 120 * k if vert else 110 * k
    f = letras('CI', tam, 600)
    maxw = (W - 2 * m2 - 80 * k)
    lineas = partir(f, cap.get('titulo') or '', maxw)
    while (len(lineas) > 3 or max(ancho(f, x) for x in lineas) > maxw) and tam > 44 * k:
        tam -= 6
        f = letras('CI', tam, 600)
        lineas = partir(f, cap.get('titulo') or '', maxw)
    y = base_y + 80 * k + 40 * k + tam * 0.62
    for x in lineas:
        piezas.append((texto_img(f, x, BURG), y))
        y += tam * 1.08
    cuadros = 18
    lineas_cc = ['ffconcat version 1.0']
    for i in range(cuadros + 1):
        t = i / FPS
        im = fondo.copy()
        di = ImageDraw.Draw(im)
        for j, (p, cy) in enumerate(piezas):
            u = eout((t - 0.05 - 0.07 * j) / 0.4) if i < cuadros else 1.0
            if u <= 0:
                continue
            if p == 'raya':
                w_ = int(260 * k * u)
                if w_ > 2:
                    di.line([W / 2 - 30 * k - w_, cy, W / 2 - 30 * k, cy], fill=BURG + (255,), width=3)
                    di.line([W / 2 + 30 * k, cy, W / 2 + 30 * k + w_, cy], fill=BURG + (255,), width=3)
                    r = 9 * k
                    di.polygon([(W / 2, cy - r), (W / 2 + r, cy), (W / 2, cy + r), (W / 2 - r, cy)], fill=BURG + (255,))
                continue
            vis = int(p.height * u)            # el texto aparece de arriba abajo, como con una máscara
            if vis > 0:
                trozo = p.crop((0, 0, p.width, vis))
                im.alpha_composite(trozo, (int(W / 2 - p.width / 2), int(cy - p.height / 2)))
        ruta = os.path.join(carpeta, '%s_%02d.jpg' % (nombre, i))
        im.convert('RGB').save(ruta, quality=92)
        lineas_cc.append("file '%s'" % os.path.basename(ruta))
        lineas_cc.append('duration %.6f' % ((1.0 / FPS) if i < cuadros else max(0.5, cap['dur'] - cuadros / FPS)))
    lineas_cc.append("file '%s'" % os.path.basename(ruta))
    with open(os.path.join(carpeta, nombre + '.ffconcat'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(lineas_cc) + '\n')


# ───────────── portada y miniatura (sin tu cara) ─────────────
def portada(g, letras, fondo, frase, cart, ruta):
    im = fondo.convert('RGBA')
    X0, Y0, IW, IH = g['X0'], g['Y0'], g['IW'], g['IH']
    papel = np.empty((IH, IW, 3), np.float32)
    papel[:] = PAPER
    papel *= (1 + ruido(IH, IW, 6, 1, 11)[..., None] * 0.025)
    im.paste(Image.fromarray(np.clip(papel, 0, 255).astype(np.uint8)), (X0, Y0))
    tam = 132
    while True:
        f = letras('CI', tam, 600)
        lineas = partir(f, frase, IW - 110)
        alto = len(lineas) * tam * 1.05
        if (len(lineas) <= 5 and alto <= IH - 160 and max(ancho(f, x) for x in lineas) <= IW - 110) or tam <= 50:
            break
        tam -= 6
    y = Y0 + IH / 2 - alto / 2 + tam * 0.52
    for x in lineas:
        pegar_centro(im, texto_img(f, x, BURG), g['W'] / 2, y)
        y += tam * 1.05
    if cart:
        pegar_centro(im, Dibujos(letras, g).cartela(cart.get('l1', ''), cart.get('l2', '')), g['W'] / 2, g['PLY'])
    im.convert('RGB').save(ruta, quality=92)


def miniatura(letras, color, frase, ruta):
    W, H = 1280, 720
    a = np.empty((H, W, 3), np.float32)
    a[:] = color
    a *= (1 + ruido(H, W, 8, 2, 21)[..., None] * 0.02)
    a *= (1 + np.exp(-((np.arange(W)[None, :] - 900) / 500.0) ** 2 - ((np.arange(H)[:, None] - 200) / 380.0) ** 2) * 0.08)[..., None]
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).convert('RGBA')
    d = ImageDraw.Draw(im)
    d.rectangle([28, 28, W - 28, H - 28], outline=BURG + (255,), width=5)
    d.rectangle([40, 40, W - 40, H - 40], outline=BURG + (255,), width=2)
    # cuadrito dorado a la derecha, con su sombra
    gx0, gy0, gw, gh, mo = 930, 190, 220, 290, 22
    sombra = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sombra).rectangle([gx0 - mo + 10, gy0 - mo + 14, gx0 + gw + mo + 10, gy0 + gh + mo + 14], fill=(60, 20, 20, 90))
    im.alpha_composite(sombra.filter(ImageFilter.GaussianBlur(10)))
    d = ImageDraw.Draw(im)
    d.rectangle([gx0 - mo, gy0 - mo, gx0 + gw + mo, gy0 + gh + mo], fill=MUST + (255,), outline=BURG + (255,), width=3)
    d.rectangle([gx0 - mo + 8, gy0 - mo + 8, gx0 + gw + mo - 8, gy0 + gh + mo - 8], outline=MUSTL + (255,), width=3)
    d.rectangle([gx0, gy0, gx0 + gw, gy0 + gh], fill=CREAM + (255,), outline=MUSTD + (255,), width=3)
    for cx, cy in ((gx0 - mo / 2, gy0 - mo / 2), (gx0 + gw + mo / 2, gy0 - mo / 2), (gx0 - mo / 2, gy0 + gh + mo / 2), (gx0 + gw + mo / 2, gy0 + gh + mo / 2)):
        circulo(im, cx, cy, 9, MUSTL, BURG, 2)
        circulo(im, cx, cy, 4, RED)
    d = ImageDraw.Draw(im)
    cx, cy, r = gx0 + gw / 2, gy0 + gh / 2, 34
    d.polygon([(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)], fill=BURG + (255,))
    d.line([gx0 + 30, cy, cx - r - 10, cy], fill=BURG + (255,), width=3)
    d.line([cx + r + 10, cy, gx0 + gw - 30, cy], fill=BURG + (255,), width=3)
    # 3 a 5 palabras grandes (sin dejar un «que» o un «de» colgando al final)
    pal = (frase or '').split()[:5]
    sueltas = {'que', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'o', 'a', 'en', 'con', 'por', 'para', 'un', 'una', 'lo', 'se', 'su', 'mi', 'tu', 'al'}
    while len(pal) > 2 and pal[-1].lower().strip('.,;:¿?¡!«»"') in sueltas:
        pal.pop()
    texto = ' '.join(pal).upper()
    tam = 150
    while True:
        f = letras('J', tam, 700)
        lineas = partir(f, texto, 700, espacio=2)
        alto = len(lineas) * tam * 1.02
        if (len(lineas) <= 3 and alto <= 560 and max(ancho(f, x, 2) for x in lineas) <= 700) or tam <= 54:
            break
        tam -= 6
    y = H / 2 - alto / 2 + tam * 0.5
    for x in lineas:
        t = texto_img(f, x, BURG, espacio=2)
        im.alpha_composite(t, (90, int(y - t.height / 2)))
        y += tam * 1.02
    im.convert('RGB').save(ruta, quality=90)


# ───────────── música original ─────────────
SR = 48000


def nota_clave(f, dur, cache):
    k = (round(f, 2), round(dur, 3))
    if k in cache:
        return cache[k]
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    y = np.zeros(n, np.float32)
    for h in range(1, 16):
        fh = f * h * (1 + 0.0004 * h * h)
        if fh > SR * 0.45:
            break
        amp = (1.0 / h ** 0.85) * (0.6 if h % 2 == 0 else 1.0)
        y += amp * np.exp(-(2.0 + 0.6 * h) * t) * np.sin(2 * np.pi * fh * t + h * 0.7)
    y *= np.minimum(1.0, t / 0.002)
    ataque = int(0.004 * SR)
    y[:ataque] += np.random.default_rng(int(f * 10)).standard_normal(ataque).astype(np.float32) * 0.15
    cola = min(n, int(0.03 * SR))
    y[n - cola:] *= np.linspace(1, 0, cola, dtype=np.float32)
    y /= max(1e-6, float(np.abs(y).max()))
    cache[k] = y
    return y


def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12.0)


def vals(dur, semilla):
    r = np.random.default_rng(semilla)
    raiz = int(r.choice([60, 62, 65, 67]))
    negra = 60.0 / 168
    compas = 3 * negra
    grados = [(0, 'M'), (9, 'm'), (5, 'M'), (7, 'M'), (0, 'M'), (5, 'M'), (2, 'm'), (7, 'M')]
    n = int(SR * (dur + 2))
    izq = np.zeros(n, np.float32)
    der = np.zeros(n, np.float32)
    cache = {}

    def poner(m, t, d, amp, pan=0.0):
        y = nota_clave(midi(m), d, cache) * amp
        i = int(t * SR)
        if i >= n:
            return
        j = min(n, i + len(y))
        izq[i:j] += y[:j - i] * (1 - max(0, pan))
        der[i:j] += y[:j - i] * (1 + min(0, pan))

    t, b, mel = 0.0, 0, raiz + 12
    ritmos = [[3], [1, 1, 1], [2, 1], [1, 2], [1, 1, 1]]
    while t < dur + compas:
        g_, tipo = grados[b % len(grados)]
        fund = raiz + g_
        triada = [fund, fund + (4 if tipo == 'M' else 3), fund + 7]
        poner(fund - 24, t, compas * 0.9, 0.55, -0.2)
        for tiempo in (1, 2):
            for nt in triada:
                poner(nt - 12, t + tiempo * negra, negra * 0.95, 0.16, 0.25)
        ritmo = ritmos[int(r.integers(len(ritmos)))]
        tt = t
        for dn in ritmo:
            cand = [x + 12 * o for x in triada for o in (0, 1) if raiz + 7 <= x + 12 * o <= raiz + 26]
            cand.sort(key=lambda x: abs(x - mel) + r.random() * 3)
            mel = cand[0] if cand else mel
            poner(mel, tt, dn * negra * 0.98, 0.34, 0.0)
            tt += dn * negra
        t += compas
        b += 1
    return izq, der


def tictac(dur, semilla):
    r = np.random.default_rng(semilla)
    n = int(SR * (dur + 2))
    izq = np.zeros(n, np.float32)
    der = np.zeros(n, np.float32)
    cache = {}

    def golpe(f, t, amp, pan):
        d = int(0.09 * SR)
        tt = np.arange(d, dtype=np.float32) / SR
        y = (np.sin(2 * np.pi * f * tt) * np.exp(-70 * tt) + r.standard_normal(d).astype(np.float32) * np.exp(-300 * tt) * 0.4) * amp
        i = int(t * SR)
        j = min(n, i + d)
        izq[i:j] += y[:j - i] * (1 - max(0, pan))
        der[i:j] += y[:j - i] * (1 + min(0, pan))

    escala = [72, 74, 76, 79, 81, 84]
    t, i = 0.0, 0
    while t < dur + 1:
        golpe(2600 if i % 2 == 0 else 1900, t, 0.5, 0.3 if i % 2 == 0 else -0.3)
        if i % 8 == 0:
            y = nota_clave(midi(int(r.choice(escala))), 2.5, cache) * 0.22
            a = int(t * SR)
            b = min(n, a + len(y))
            izq[a:b] += y[:b - a]
            der[a:b] += y[:b - a]
        t += 0.5
        i += 1
    return izq, der


def musica(tipo, dur, habla, semilla, ruta):
    izq, der = (tictac if tipo == 'tictac' else vals)(dur, semilla)
    n = int(SR * dur)
    izq, der = izq[:n], der[:n]
    pico = max(1e-6, float(max(np.abs(izq).max(), np.abs(der).max())))
    izq *= 0.42 / pico
    der *= 0.42 / pico
    # baja cuando hablas: rápido al empezar, despacio al acabar
    paso = 100
    m = np.zeros(int(dur * paso) + 2, np.float32)
    for a, b in habla:
        m[max(0, int(a * paso)):max(0, int(math.ceil(b * paso)))] = 1
    env = np.ones_like(m)
    g = 1.0
    for i, v in enumerate(m):
        obj = 0.25 if v else 1.0
        g += (obj - g) * (0.45 if obj < g else 0.035)
        env[i] = g
    env_s = np.interp(np.arange(n) / SR * paso, np.arange(len(env)), env).astype(np.float32)
    ent = np.minimum(1.0, np.arange(n) / (0.6 * SR))
    sal = np.clip((n - np.arange(n)) / (1.5 * SR), 0, 1)
    k = (env_s * ent * sal).astype(np.float32)
    izq *= k
    der *= k
    est = np.stack([izq, der], 1)
    datos = (np.clip(est, -1, 1) * 32767).astype('<i2').tobytes()
    with wave.open(ruta, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(datos)


# ───────────── todo junto ─────────────
def main():
    with open(sys.argv[1], encoding='utf-8') as fh:
        e = json.load(fh)
    out = e['salida']
    os.makedirs(out, exist_ok=True)
    g = geometria(e.get('lienzo', 'vertical'))
    letras = Letras(e.get('fuentes'))
    nombre_pared = e.get('pared') or 'rosa'
    fondo = decor(g, nombre_pared)
    fondo.save(os.path.join(out, 'decor.png'), compress_level=3)
    dib = Dibujos(letras, g)
    almacen = {}
    otras = [p for p in ['menta', 'rosa', 'cielo', 'lila'] if p != nombre_pared]
    ncap = 0
    for i, seg in enumerate(e.get('segmentos') or []):
        if seg['tipo'] == 'capitulo':
            capitulo(g, letras, seg, PAREDES[otras[ncap % len(otras)]], out, 'capitulo_%d' % i, 30 + i)
            ncap += 1
        else:
            banda(g, dib, seg, out, 'banda_%d.ffconcat' % i, almacen)
    if e.get('musica') and e['musica'].get('tipo') in ('vals', 'tictac'):
        mu = e['musica']
        musica(mu['tipo'], float(mu['duracion']), mu.get('habla') or [], int(mu.get('semilla') or 1), os.path.join(out, 'musica.wav'))
    if e.get('portada'):
        p = e['portada']
        portada(g, letras, fondo, p.get('frase') or '', p.get('cartela'), os.path.join(out, 'portada.jpg'))
        miniatura(letras, PAREDES.get(nombre_pared, PINK), p.get('frase') or '', os.path.join(out, 'miniatura.jpg'))
    with open(os.path.join(out, 'museo.json'), 'w', encoding='utf-8') as fh:
        json.dump({k: g[k] for k in ('W', 'H', 'X0', 'Y0', 'IW', 'IH', 'BANDY')}, fh)


if __name__ == '__main__':
    main()
