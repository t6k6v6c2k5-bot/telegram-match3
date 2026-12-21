"""Вырезка сгенерированного предмета с ровного цветного фона и числовые ворота (ТЗ, раздел 7.3).

  python3 cut.py вход выход.png [размер] [--parts N]     предмет на цветном фоне
  python3 cut.py вход выход.png [размер] --glow          свечение на чёрном фоне
  python3 cut.py --key "#C9A24B,#3A1F7A"                 какой фон просить у генератора

Код возврата 0 — ворота пройдены, 2 — нет (картинку нужно перегенерировать).
Порядок: цвет фона по краям кадра -> ровность фона -> маска по цветности (всё, что связано с краем,
и закрытые области цвета фона) -> меры сырого кадра (оттенок фона внутри, в полосе кромки, доля
предмета в цвете фона) -> сужение маски на 2 px исходника и сглаживание -> удаление отсвета фона,
замена цвета кромки цветом нутра -> обрезка, масштаб, поля 4 px пустых + 2 px растяжки -> ворота.
Проверка: python3 tools/art/test_gates.py"""
import sys, json, colorsys
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

KEYS = {'magenta': (255, 0, 255), 'green': (0, 255, 0), 'cyan': (0, 255, 255), 'blue': (0, 0, 255)}
LIGHT = [(255, 246, 224), (255, 255, 255), (216, 245, 200)]
DARK = [(30, 15, 61), (0, 0, 0), (58, 31, 122)]
MARGIN_CLEAR, MARGIN_BLEED = 4, 2          # поля в итоговом размере: 4 px пустых + 2 px растяжки цвета
RING, REF_DEPTH = 2.5, 6.0                 # полоса кромки и глубина «нутра» для сравнения, px итогового размера

# пороги ворот (подобраны по разметке человека в fixtures/expected.json)
T_FRINGE, T_INSIDE, T_RAW_FRINGE = 0.3, 0.5, 8.0     # % пикселей оттенка фона
T_LIGHT_RIM, T_DARK_RIM = 40.0, 40.0                 # % длины кромки
T_EDGE6 = 8.0                                        # единиц светлоты L*
T_BLOB = 12                                          # px (при размере 256): связное пятно оттенка фона
T_SAME = 10.0                                        # % предмета в пределах 40° от оттенка фона
RIM_DL, RIM_DE, RIM_DARK_DL = 12.0, 15.0, 30.0       # что считать светлым/тёмным ободком в одной точке кромки


def _hue_sat(rgb):
    r, g, b = [rgb[..., i] / 255.0 for i in range(3)]
    mx = np.maximum(np.maximum(r, g), b); mn = np.minimum(np.minimum(r, g), b); d = mx - mn + 1e-6
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h, d / (mx + 1e-6)


def _hue_gap(h1, h2):
    return np.abs((np.asarray(h1, float) - h2 + 180) % 360 - 180)


def rgb2lab(rgb):
    """sRGB 0..255 -> CIELAB (D65)."""
    c = np.asarray(rgb, np.float64) / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    m = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
    xyz = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def de00(lab1, lab2):
    """Цветовая разница CIEDE2000 между двумя массивами Lab (последняя ось — L, a, b)."""
    lab1 = np.asarray(lab1, np.float64); lab2 = np.asarray(lab2, np.float64)
    L1, a1, b1 = lab1[..., 0], lab1[..., 1], lab1[..., 2]
    L2, a2, b2 = lab2[..., 0], lab2[..., 1], lab2[..., 2]
    Cm = (np.hypot(a1, b1) + np.hypot(a2, b2)) / 2
    G = 0.5 * (1 - np.sqrt(Cm ** 7 / (Cm ** 7 + 25.0 ** 7)))
    a1p, a2p = (1 + G) * a1, (1 + G) * a2
    C1, C2 = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1 = np.degrees(np.arctan2(b1, a1p)) % 360; h2 = np.degrees(np.arctan2(b2, a2p)) % 360
    dL, dC = L2 - L1, C2 - C1
    dh = h2 - h1
    dh = np.where(dh > 180, dh - 360, np.where(dh < -180, dh + 360, dh))
    dh = np.where(C1 * C2 == 0, 0.0, dh)
    dH = 2 * np.sqrt(C1 * C2) * np.sin(np.radians(dh) / 2)
    Lm, Cp = (L1 + L2) / 2, (C1 + C2) / 2
    hs = h1 + h2
    hm = np.where(np.abs(h1 - h2) <= 180, hs / 2, np.where(hs < 360, (hs + 360) / 2, (hs - 360) / 2))
    hm = np.where(C1 * C2 == 0, hs, hm)
    T = (1 - 0.17 * np.cos(np.radians(hm - 30)) + 0.24 * np.cos(np.radians(2 * hm))
         + 0.32 * np.cos(np.radians(3 * hm + 6)) - 0.20 * np.cos(np.radians(4 * hm - 63)))
    SL = 1 + 0.015 * (Lm - 50) ** 2 / np.sqrt(20 + (Lm - 50) ** 2)
    SC, SH = 1 + 0.045 * Cp, 1 + 0.015 * Cp * T
    RC = 2 * np.sqrt(Cp ** 7 / (Cp ** 7 + 25.0 ** 7))
    RT = -np.sin(np.radians(60 * np.exp(-((hm - 275) / 25) ** 2))) * RC
    return np.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH))


def _hex(c):
    c = c.lstrip('#'); return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def choose_key(expected):
    """Ключевой цвет фона по ожидаемым цветам предмета (список '#RRGGBB').
    Годен ключ, который не ближе 40° по оттенку ни к одному насыщенному цвету предмета; зелёный ключ
    не годен для жёлтых и латунных цветов (оттенок 20–75°): зелёный отсвет на жёлтом даёт жёлто-зелёный,
    а чистка его не видит (зелёный канал не выше красного). Из годных берётся тот, у которого наименьшая
    ΔE00 до цветов предмета наибольшая. Если годных нет — ok=False и наименее плохой ключ."""
    cols = [_hex(c) for c in expected]
    hues = []
    for r, g, b in cols:
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if s > 0.15 and v > 0.15: hues.append(h * 360)
    labs = rgb2lab(np.array(cols, float)) if cols else np.zeros((0, 3))
    table = {}
    for name, rgb in KEYS.items():
        kh = colorsys.rgb_to_hsv(*[x / 255 for x in rgb])[0] * 360
        gap = float(min([_hue_gap(h, kh) for h in hues] or [180.0]))
        de = float(de00(labs, rgb2lab(np.array(rgb, float))).min()) if len(labs) else 100.0
        yellow = name == 'green' and any(20 <= h <= 75 for h in hues)
        table[name] = {'hue_gap': round(gap, 1), 'min_de00': round(de, 1), 'ok': gap >= 40 and not yellow}
    good = [n for n in table if table[n]['ok']]
    if good: key = max(good, key=lambda n: table[n]['min_de00'])
    else: key = max(table, key=lambda n: (table[n]['hue_gap'], table[n]['min_de00']))
    return {'key': key, 'hue_gap': table[key]['hue_gap'], 'min_de00': table[key]['min_de00'],
            'ok': bool(good), 'keys': table}


def _despill(im, bg, k):
    key = bg / (np.linalg.norm(bg) + 1e-6)
    hi = key > key.mean(); lo = ~hi
    top = im[..., hi].min(-1) if hi.sum() > 1 else im[..., hi][..., 0]
    base = im[..., lo].max(-1) if lo.sum() > 1 else im[..., lo][..., 0]
    spill = np.clip(top - base, 0, None) * k
    out = im.copy()
    for c in np.where(hi)[0]: out[..., c] = im[..., c] - spill
    return out


def edge_stats(rgb, al, s=1.0):
    """Сравнение кромки с нутром в каждой точке контура. Для каждого непрозрачного пикселя в полосе
    RING px от кромки берётся цвет предмета на глубине REF_DEPTH px по нормали внутрь (если там ещё
    предмет) и считаются разница светлоты dL* и ΔE00. s — множитель px, если картинка крупнее итоговой.
    Возвращает (light, dark, n): доли точек контура со светлым и с тёмным ободком и число точек."""
    solid = al > 0.5
    dist = ndi.distance_transform_edt(solid)
    ring = solid & (dist <= RING * s)
    if ring.sum() < 20: return 0.0, 0.0, 0
    sm = ndi.gaussian_filter(dist, 1.5 * s)
    gy, gx = np.gradient(sm); n = np.hypot(gx, gy) + 1e-6
    ys, xs = np.nonzero(ring)
    ry = ys + gy[ys, xs] / n[ys, xs] * REF_DEPTH * s; rx = xs + gx[ys, xs] / n[ys, xs] * REF_DEPTH * s
    w = solid.astype(np.float32); size = max(3, int(round(3 * s)) | 1)
    ww = ndi.uniform_filter(w, size) + 1e-4
    mean = np.dstack([ndi.uniform_filter(rgb[..., c] * w, size) / ww for c in range(3)])
    co = np.vstack([ry, rx])
    depth = ndi.map_coordinates(dist, co, order=1, mode='nearest')
    ok = depth >= (REF_DEPTH - 2) * s
    if ok.sum() < 20: return 0.0, 0.0, 0
    ref = np.stack([ndi.map_coordinates(mean[..., c], co, order=1, mode='nearest') for c in range(3)], -1)[ok]
    la, lb = rgb2lab(rgb[ys[ok], xs[ok]]), rgb2lab(ref)
    dL = la[:, 0] - lb[:, 0]; dE = de00(la, lb)
    light = float(((dL > RIM_DL) & (dE > RIM_DE)).mean())
    dark = float((dL < -RIM_DARK_DL).mean())
    return light, dark, int(ok.sum())


def _fit(rgb, alpha, size, margin_clear=MARGIN_CLEAR, bleed=MARGIN_BLEED):
    """Обрезка по предмету и квадрат size×size. Поля в итоговом размере: наружные margin_clear px
    полностью пустые (прозрачность 0, цвет 0), затем bleed px до кромки предмета по длинной стороне;
    цвет предмета растянут на bleed px за кромку (прозрачность там 0). Цвет и прозрачность
    уменьшаются раздельно, цвет перед этим растянут на весь кадр, чтобы фон не подмешивался."""
    a8 = (np.clip(alpha, 0, 1) * 255).astype(np.uint8)
    ys, xs = np.nonzero(a8 > 0)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    pad = 8
    y0, x0 = max(0, y0 - pad), max(0, x0 - pad); y1, x1 = min(a8.shape[0], y1 + pad), min(a8.shape[1], x1 + pad)
    rgb, a8 = rgb[y0:y1, x0:x1], a8[y0:y1, x0:x1]
    idx = ndi.distance_transform_edt(a8 < 128, return_distances=False, return_indices=True)
    full = np.clip(rgb[idx[0], idx[1]], 0, 255).astype(np.uint8)          # цвет предмета растянут на весь кадр
    C, A = Image.fromarray(full, 'RGB'), Image.fromarray(a8, 'L')
    if not size:
        out_c, out_a = np.asarray(C), np.asarray(A)
        box = Image.fromarray(out_a).getbbox()
        out_c, out_a = out_c[box[1]:box[3], box[0]:box[2]], out_a[box[1]:box[3], box[0]:box[2]]
        canvas_c, canvas_a = out_c.copy(), out_a
    else:
        inner = size - 2 * (margin_clear + bleed)
        box = A.getbbox(); k0 = inner / max(box[2] - box[0], box[3] - box[1])
        lo, hi = k0 * 0.96, k0 * 1.04
        for _ in range(24):                                               # подбор масштаба: длинная сторона ровно inner
            k = (lo + hi) / 2
            w, h = max(1, round(C.size[0] * k)), max(1, round(C.size[1] * k))
            c2 = np.asarray(C.resize((w, h), Image.LANCZOS)); a2 = np.asarray(A.resize((w, h), Image.LANCZOS)).copy()
            a2[a2 < 3] = 0
            bb = Image.fromarray(a2).getbbox(); got = max(bb[2] - bb[0], bb[3] - bb[1])
            if got == inner: break
            if got < inner: lo = k
            else: hi = k
        c2, a2 = c2[bb[1]:bb[3], bb[0]:bb[2]], a2[bb[1]:bb[3], bb[0]:bb[2]]
        if got != inner:
            # подбор масштаба не сошёлся (длина скачет через нужное число): растягиваем вырезку
            # по длинной стороне ровно до inner — искажение меньше одного пикселя
            long_w = a2.shape[1] >= a2.shape[0]
            w2, h2 = (inner, max(1, round(a2.shape[0] * inner / a2.shape[1]))) if long_w else (max(1, round(a2.shape[1] * inner / a2.shape[0])), inner)
            c2 = np.asarray(Image.fromarray(c2).resize((w2, h2), Image.LANCZOS))
            a2 = np.asarray(Image.fromarray(a2).resize((w2, h2), Image.LANCZOS)).copy()
        canvas_c = np.zeros((size, size, 3), np.uint8); canvas_a = np.zeros((size, size), np.uint8)
        oy, ox = (size - a2.shape[0]) // 2, (size - a2.shape[1]) // 2
        canvas_a[oy:oy + a2.shape[0], ox:ox + a2.shape[1]] = a2
        # цвет под пустыми пикселями: ближайший цвет предмета
        filled = np.zeros((size, size, 3), np.uint8); filled[oy:oy + a2.shape[0], ox:ox + a2.shape[1]] = c2
        have = np.zeros((size, size), bool); have[oy:oy + a2.shape[0], ox:ox + a2.shape[1]] = True
        i2 = ndi.distance_transform_edt(~have, return_distances=False, return_indices=True)
        canvas_c = filled[i2[0], i2[1]]
    far = ndi.distance_transform_edt(canvas_a == 0) > bleed
    canvas_c = canvas_c.copy(); canvas_c[far] = 0
    return Image.fromarray(np.dstack([canvas_c, canvas_a]), 'RGBA')


def _load(src):
    if isinstance(src, Image.Image): return np.asarray(src.convert('RGB')).astype(np.float32)
    return np.asarray(Image.open(src).convert('RGB')).astype(np.float32)


def cut(src, size=256, shrink=5):
    """src — путь или PIL.Image. Возвращает (спрайт RGBA, словарь мер сырого кадра для ворот)."""
    im = _load(src)
    h, w, _ = im.shape
    edge = np.concatenate([im[:12].reshape(-1, 3), im[-12:].reshape(-1, 3), im[:, :12].reshape(-1, 3), im[:, -12:].reshape(-1, 3)])
    bg = np.median(edge, axis=0)
    flat = float(np.linalg.norm(edge - bg, axis=1).mean())            # ровность фона по краям кадра
    chroma = lambda x: x / (x.sum(-1, keepdims=True) + 1e-3)
    d = np.linalg.norm(chroma(im) - chroma(bg), axis=-1)
    a = np.clip((d - 0.06) / 0.10, 0, 1)
    low = a < 0.5
    lab, n = ndi.label(low)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    sizes = ndi.sum(low, lab, np.arange(n + 1))
    strict = ndi.sum(d < 0.035, lab, np.arange(n + 1)) / np.maximum(sizes, 1)
    isbg = np.zeros(n + 1, bool); isbg[border] = True
    isbg |= (strict > 0.7) & (sizes > 0.0003 * h * w)
    isbg[0] = False
    seen = isbg[lab]
    alpha0 = np.where(seen, a, 1.0)
    solid0 = alpha0 > 0.5
    if not solid0.any() or solid0.all():
        raise ValueError('предмет не отделился от фона')
    # --- меры сырого кадра, до всякой чистки (чтобы скрипт не проверял сам себя) ---
    ys, xs = np.nonzero(solid0)
    s = max(ys.max() - ys.min() + 1, xs.max() - xs.min() + 1) / float((size or 256) - 2 * (MARGIN_CLEAR + MARGIN_BLEED))
    s = max(s, 1.0)                                                    # px исходника на 1 px итогового размера
    dist0 = ndi.distance_transform_edt(solid0)
    hue, sat = _hue_sat(im); kh = colorsys.rgb_to_hsv(*(bg / 255.0))[0] * 360
    dh = _hue_gap(hue, kh)
    keyish = (dh < 25) & (sat > 0.35)
    deep0 = dist0 > 8
    raw_inside = float((keyish & deep0).sum() / max(deep0.sum(), 1))
    erode = (shrink - 1) / 2.0                                         # столько px исходника срезает сужение маски
    band0 = solid0 & (dist0 > erode) & (dist0 <= erode + 3 * s)        # полоса, которая станет кромкой 3 px
    raw_fringe = float((keyish & band0).sum() / max(band0.sum(), 1))
    val = im.max(-1) / 255.0
    same = float(((dh < 40) & (sat > 0.25) & (val > 0.2) & deep0).sum() / max(deep0.sum(), 1))
    # --- сужение маски и сглаживание ---
    A = Image.fromarray((alpha0 * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(shrink)).filter(ImageFilter.GaussianBlur(1.4))
    alpha = np.clip((np.asarray(A).astype(np.float32) / 255 - 0.5) * 2.4 + 0.5, 0, 1)
    # --- чистка: отсвет фона у кромки, цвет кромки заменяется цветом нутра ---
    dist = ndi.distance_transform_edt(alpha > 0.5)
    near = np.clip(1.6 - dist / 10.0, 0, 1)[..., None]
    im2 = _despill(im, bg, 1.0) * near + im * (1 - near)
    core = alpha > 0.98
    inner = im2 * core[..., None]
    spread = np.dstack([ndi.uniform_filter(inner[..., c], 13) for c in range(3)])
    weight = ndi.uniform_filter(core.astype(np.float32), 13)[..., None] + 1e-3
    fill = _despill(spread / weight, bg, 1.0)
    k = np.clip((1 - alpha) * 3, 0, 1)[..., None] * (weight > 0.05)
    rgb = im2 * (1 - k) + fill * k
    lost = np.abs(im - _despill(im, bg, 1.0)).max(-1, keepdims=True)
    k2 = np.clip(lost / 50.0, 0, 1) * near * (weight > 0.05)
    rgb = rgb * (1 - k2) + fill * k2
    # мелкий полупрозрачный мусор: отдельные пятна (прозрачность > 0,05), не связанные с предметом
    # удаляются, если нигде не плотнее 0,5 и меньше 0,5% кадра
    lab2, n2 = ndi.label(alpha > 0.05)
    debris = 0
    if n2 > 1:
        sz = ndi.sum(alpha > 0.05, lab2, np.arange(1, n2 + 1))
        peak = ndi.maximum(alpha, lab2, np.arange(1, n2 + 1))
        for i, (v, pk) in enumerate(zip(sz, peak), 1):
            if pk < 0.5 and v < 0.005 * alpha.size:          # только полупрозрачные и мелкие (< 0,5% кадра)
                alpha[lab2 == i] = 0; debris += 1
    area = float((alpha > 0.5).mean())
    info = {'bg': bg, 'area': area, 'flat': flat, 'raw_inside': raw_inside, 'raw_fringe': raw_fringe,
            'same': same, 'shrink': shrink, 'scale': float(s)}
    return _fit(rgb, alpha, size), info


def margins(img, clear=MARGIN_CLEAR, bleed=MARGIN_BLEED):
    """Проверка полей готового спрайта. Возвращает список нарушений (пустой — всё верно)."""
    px = np.asarray(img); a = px[..., 3]; rgb = px[..., :3]
    m = clear + bleed; bad = []
    frame = np.ones(a.shape, bool); frame[m:-m, m:-m] = False
    if a[frame].any(): bad.append('в поле %d px есть непрозрачные пиксели' % m)
    outer = np.ones(a.shape, bool); outer[clear:-clear, clear:-clear] = False
    if rgb[outer].any(): bad.append('в наружных %d px есть цвет' % clear)
    ys, xs = np.nonzero(a)
    if len(ys):
        gy = (int(ys.min()), int(a.shape[0] - 1 - ys.max())); gx = (int(xs.min()), int(a.shape[1] - 1 - xs.max()))
        long, short = (gy, gx) if sum(gy) <= sum(gx) else (gx, gy)
        if long != (m, m): bad.append('до кромки по длинной стороне %d и %d px вместо %d' % (long[0], long[1], m))
        if min(short) < m or abs(short[0] - short[1]) > 1: bad.append('предмет не по центру: поля %d и %d px' % short)
        dist = ndi.distance_transform_edt(a == 0)
        if rgb[(a == 0) & (dist > bleed)].any(): bad.append('цвет дальше %d px от кромки' % bleed)
        strip = (a == 0) & (dist <= bleed)
        if strip.any():                           # цвет растяжки лежит в пределах цветов предмета по соседству (окно 7×7)
            obj = (a > 0)[..., None]; k = (7, 7, 1)
            lo = ndi.minimum_filter(np.where(obj, rgb, 255), size=k).astype(int) - 40
            hi = ndi.maximum_filter(np.where(obj, rgb, 0), size=k).astype(int) + 40
            off = ((rgb < lo) | (rgb > hi)).any(-1)[strip].mean()
            if off > 0.02: bad.append('в растяжке не цвет предмета (%.0f%% пикселей)' % (off * 100))
    return bad


def gates(img, info, parts=1):
    """Числовые ворота из раздела 7.3. Возвращает (пройдено, словарь чисел, список причин отказа)."""
    bg = info['bg']
    px = np.asarray(img).astype(np.float32); rgb, al = px[..., :3], px[..., 3] / 255
    solid = al > 0.5
    dist = ndi.distance_transform_edt(solid)
    ring = solid & (dist <= 3)
    hue, sat = _hue_sat(rgb)
    kh = colorsys.rgb_to_hsv(*(bg / 255.0))[0] * 360
    keyish = (_hue_gap(hue, kh) < 25) & (sat > 0.35)
    fringe = float((keyish & ring).sum() / max(ring.sum(), 1))
    inside = float((keyish & solid).sum() / max(solid.sum(), 1))
    kl, kn = ndi.label(keyish & solid)
    blob = int(ndi.sum(keyish & solid, kl, np.arange(1, kn + 1)).max()) if kn else 0
    lab, n = ndi.label(solid)
    big = int((ndi.sum(solid, lab, np.arange(1, n + 1)) > 0.002 * solid.size).sum()) if n else 0
    light, dark, npts = edge_stats(rgb, al)
    # полупрозрачная полоса кромки на трёх светлых и трёх тёмных фонах: насколько её светлота
    # отличается от той, что дал бы чистый цвет предмета (ближайший непрозрачный пиксель нутра)
    soft = (al > 0.05) & (al < 0.95)
    worst = 0.0
    if soft.any() and solid.any():
        core = ndi.distance_transform_edt(solid) >= 2
        if core.any():
            idx = ndi.distance_transform_edt(~core, return_distances=False, return_indices=True)
            ref = rgb[idx[0], idx[1]][soft]; a3 = al[soft][:, None]; cur = rgb[soft]
            for c in LIGHT + DARK:
                c = np.array(c, np.float32)
                d = rgb2lab(cur * a3 + c * (1 - a3))[:, 0] - rgb2lab(ref * a3 + c * (1 - a3))[:, 0]
                worst = max(worst, float(np.abs(d).mean()))
    mg = margins(img)
    res = {'fringe_pct': round(fringe * 100, 3), 'raw_fringe_pct': round(info['raw_fringe'] * 100, 2),
           'key_inside_pct': round(inside * 100, 2), 'raw_key_inside_pct': round(info['raw_inside'] * 100, 2), 'key_blob_px': blob,
           'same_as_bg_pct': round(info['same'] * 100, 1),
           'light_rim_pct': round(light * 100, 1), 'dark_rim_pct': round(dark * 100, 1),
           'edge_on_6_bg': round(worst, 1), 'parts': big, 'area_pct': round(info['area'] * 100, 1),
           'bg_flat': round(info['flat'], 1), 'margins': mg}
    why = []
    if res['fringe_pct'] > T_FRINGE: why.append('следы фона на кромке')
    if res['raw_fringe_pct'] > T_RAW_FRINGE: why.append('оттенок фона на кромке до чистки')
    if (res['key_inside_pct'] > T_INSIDE or res['raw_key_inside_pct'] > T_INSIDE
            or blob > T_BLOB * (solid.shape[0] / 256.0) ** 2): why.append('цвет фона внутри предмета')
    if res['same_as_bg_pct'] > T_SAME: why.append('фон совпал с предметом')
    if res['light_rim_pct'] > T_LIGHT_RIM: why.append('светлый ободок')
    if res['dark_rim_pct'] > T_DARK_RIM: why.append('тёмная кайма')
    if res['edge_on_6_bg'] > T_EDGE6: why.append('кайма на контрастном фоне')
    if big != parts: why.append('число частей %d вместо %d' % (big, parts))
    if not 0.10 <= info['area'] <= 0.90: why.append('предмет слишком мал или велик')
    if info['flat'] > 18: why.append('фон неровный')
    if mg: why.append('поля не 4 + 2 px')
    return not why, res, why


def glow(path, size=256, black=0.06):
    """Свечение на чёрном: чёрная точка вычитается, прозрачность = яркость. Хранится для сложения света."""
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 255
    edge = np.concatenate([im[:12].reshape(-1, 3), im[-12:].reshape(-1, 3), im[:, :12].reshape(-1, 3), im[:, -12:].reshape(-1, 3)])
    floor = float(edge.max(-1).mean())
    v = np.clip((im - max(black, floor)) / (1 - max(black, floor)), 0, 1)
    a = v.max(-1)
    img = Image.fromarray((np.dstack([v, a]) * 255).astype(np.uint8), 'RGBA')
    if size: img = img.resize((size, size), Image.LANCZOS)
    edge_a = float(np.concatenate([a[:4].ravel(), a[-4:].ravel(), a[:, :4].ravel(), a[:, -4:].ravel()]).max())
    why = []
    if floor > 0.10: why.append('фон не чёрный')
    if edge_a > 0.04: why.append('свечение обрезано краем кадра')
    return img, {'black_floor': round(floor, 3), 'edge_alpha': round(edge_a, 3)}, why


if __name__ == '__main__':
    argv = sys.argv[1:]
    if argv and argv[0] == '--key':
        print(json.dumps(choose_key(argv[1].split(',')))); sys.exit(0)
    parts = 1
    if '--parts' in argv:
        i = argv.index('--parts'); parts = int(argv[i + 1]); del argv[i:i + 2]
    is_glow = '--glow' in argv
    argv = [x for x in argv if not x.startswith('--')]
    size = int(argv[2]) if len(argv) > 2 else 256
    if is_glow:
        img, res, why = glow(argv[0], size)
    else:
        img, info = cut(argv[0], size)
        ok, res, why = gates(img, info, parts)
    img.save(argv[1])
    print(json.dumps({'file': argv[1], 'pass': not why, **res, 'why': why}, ensure_ascii=False))
    sys.exit(0 if not why else 2)
