"""Вырезка сгенерированного предмета с ровного цветного фона и числовые ворота (ТЗ, раздел 7.3).

  python3 cut.py вход выход.png [размер] [--parts N]     предмет на цветном фоне
  python3 cut.py вход выход.png [размер] --glow          свечение на чёрном фоне
  python3 cut.py --key "#C9A24B,#3A1F7A"                 какой фон просить у генератора

Код возврата 0 — ворота пройдены, 2 — нет (картинку нужно перегенерировать).
Порядок: цвет фона по краям кадра -> ровность фона -> маска по цветности (всё, что связано с краем,
и закрытые области цвета фона) -> сужение и сглаживание (сильнее, если остался светлый ободок)
-> удаление отсвета фона -> растяжка цвета на 4 px за кромку -> обрезка, поля -> ворота."""
import sys, json, colorsys
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

KEYS = {'magenta': (255, 0, 255), 'green': (0, 255, 0), 'cyan': (0, 255, 255), 'blue': (0, 0, 255)}
LIGHT = [(255, 246, 224), (255, 255, 255), (216, 245, 200)]
DARK = [(30, 15, 61), (0, 0, 0), (58, 31, 122)]

def _hue_sat(rgb):
    r, g, b = [rgb[..., i] / 255.0 for i in range(3)]
    mx = np.maximum(np.maximum(r, g), b); mn = np.minimum(np.minimum(r, g), b); d = mx - mn + 1e-6
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h, d / (mx + 1e-6)

def choose_key(expected):
    """Ключевой цвет фона: дальше всех по оттенку от ожидаемых цветов предмета и не ближе 40 градусов."""
    hues = []
    for c in expected:
        c = c.lstrip('#'); r, g, b = [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        if s > 0.15 and v > 0.15: hues.append(h * 360)
    best = None
    for name, rgb in KEYS.items():
        kh = colorsys.rgb_to_hsv(*[x / 255 for x in rgb])[0] * 360
        gap = min([abs((h - kh + 180) % 360 - 180) for h in hues] or [180])
        if best is None or gap > best[1]: best = (name, gap)
    return {'key': best[0], 'hue_gap': round(best[1], 1), 'ok': best[1] >= 40}

def _despill(im, bg, k):
    key = bg / (np.linalg.norm(bg) + 1e-6)
    hi = key > key.mean(); lo = ~hi
    top = im[..., hi].min(-1) if hi.sum() > 1 else im[..., hi][..., 0]
    base = im[..., lo].max(-1) if lo.sum() > 1 else im[..., lo][..., 0]
    spill = np.clip(top - base, 0, None) * k
    out = im.copy()
    for c in np.where(hi)[0]: out[..., c] = im[..., c] - spill
    return out

def _lum(rgb): return rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722

def _halo(rgb, al):
    """Светлый ободок: насколько внешняя полоса кромки ярче полосы под ней (доля от 255)."""
    solid = al > 0.5; dist = ndi.distance_transform_edt(solid)
    ring = solid & (dist <= 2); under = solid & (dist > 3) & (dist <= 9)
    if not ring.any() or not under.any(): return 0.0
    return float((_lum(rgb)[ring].mean() - _lum(rgb)[under].mean()) / 255)

def _bleed(rgb, alpha, px=4):
    """Растягивает цвет предмета на px за кромку, чтобы при уменьшении не появлялась кайма."""
    solid = alpha > 0.02
    dist, idx = ndi.distance_transform_edt(~solid, return_indices=True)
    out = rgb.copy(); m = (~solid) & (dist <= px)
    out[m] = rgb[idx[0][m], idx[1][m]]
    out[(~solid) & (dist > px)] = 0
    return out

def _fit(img, size, margin=6):
    """Обрезка по предмету, квадрат, поля ровно margin px в итоговом размере (4 прозрачных + 2 растяжки)."""
    img = img.crop(img.getchannel('A').getbbox())
    if not size:
        return img
    inner = size - 2 * margin; k = inner / max(img.size)
    img = img.resize((max(1, round(img.size[0] * k)), max(1, round(img.size[1] * k))), Image.LANCZOS)
    sq = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sq.paste(img, ((size - img.size[0]) // 2, (size - img.size[1]) // 2))
    px = np.asarray(sq).astype(np.float32)
    px[..., :3] = _bleed(px[..., :3], px[..., 3] / 255)
    return Image.fromarray(px.astype(np.uint8), 'RGBA')

def cut(path, size=256):
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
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
    # цвет ключа в сыром кадре, до всякой чистки: только в глубине предмета, где отсвета кромки уже нет
    deep0 = ndi.distance_transform_edt(alpha0 > 0.5) > 8
    hue, sat = _hue_sat(im); kh = colorsys.rgb_to_hsv(*(bg / 255.0))[0] * 360
    dh = np.abs((hue - kh + 180) % 360 - 180)
    raw_inside = float(((dh < 25) & (sat > 0.35) & deep0).sum() / max(deep0.sum(), 1))
    best = None
    for shrink in (5, 7, 9, 11):                                       # сужаем сильнее, пока виден светлый ободок
        A = Image.fromarray((alpha0 * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(shrink)).filter(ImageFilter.GaussianBlur(1.4))
        alpha = np.clip((np.asarray(A).astype(np.float32) / 255 - 0.5) * 2.4 + 0.5, 0, 1)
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
        halo = _halo(rgb, alpha)
        best = (rgb, alpha, shrink, halo)
        if halo <= 0.08: break
    rgb, alpha, shrink, halo = best
    area = float((alpha > 0.5).mean())
    img = Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8), 'RGBA')
    return _fit(img, size), {'bg': bg, 'area': area, 'flat': flat, 'raw_inside': raw_inside, 'shrink': shrink}

def gates(img, info, parts=1):
    """Числовые ворота из раздела 7.3. Возвращает (пройдено, словарь чисел, список причин отказа)."""
    bg = info['bg']
    px = np.asarray(img).astype(np.float32); rgb, al = px[..., :3], px[..., 3] / 255
    solid = al > 0.5
    dist = ndi.distance_transform_edt(solid)
    ring = solid & (dist <= 3)
    hue, sat = _hue_sat(rgb)
    kh = colorsys.rgb_to_hsv(*(bg / 255.0))[0] * 360
    dh = np.abs((hue - kh + 180) % 360 - 180)
    keyish = (dh < 25) & (sat > 0.35)
    fringe = float((keyish & ring).sum() / max(ring.sum(), 1))
    inside = float((keyish & solid).sum() / max(solid.sum(), 1))
    lab, n = ndi.label(solid)
    big = int((ndi.sum(solid, lab, np.arange(1, n + 1)) > 0.002 * solid.size).sum()) if n else 0
    # кайма на трёх светлых и трёх тёмных фонах: полоса у самой кромки не должна быть заметно ярче нутра
    # на тёмном и заметно темнее нутра на светлом сверх того, что есть в самом предмете
    a3 = al[..., None]; edge_band = (al > 0.05) & (al < 0.95)
    worst = 0.0
    for bgs, sign in ((DARK, 1), (LIGHT, -1)):
        for c in bgs:
            comp = rgb * a3 + np.array(c, np.float32) * (1 - a3)
            if edge_band.any() and ring.any():
                worst = max(worst, sign * float(_lum(comp)[edge_band].mean() - _lum(comp)[ring].mean()) / 255)
    halo = _halo(rgb, al)
    res = {'fringe_pct': round(fringe * 100, 3), 'key_inside_pct': round(inside * 100, 2),
           'raw_key_inside_pct': round(info['raw_inside'] * 100, 2), 'halo_pct': round(halo * 100, 1),
           'edge_on_6_bg_pct': round(worst * 100, 1), 'parts': big, 'area_pct': round(info['area'] * 100, 1),
           'bg_flat': round(info['flat'], 1), 'shrink': info['shrink']}
    why = []
    if fringe > 0.003: why.append('следы фона на кромке')
    if inside > 0.005 or info['raw_inside'] > 0.005: why.append('цвет фона внутри предмета')
    if halo > 0.08: why.append('светлый ободок')
    if worst > 0.08: why.append('кайма на контрастном фоне')
    if big != parts: why.append('число частей %d вместо %d' % (big, parts))
    if not 0.10 <= info['area'] <= 0.90: why.append('предмет слишком мал или велик')
    if info['flat'] > 18: why.append('фон неровный')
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
