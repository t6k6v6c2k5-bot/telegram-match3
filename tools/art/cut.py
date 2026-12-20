"""Вырезка сгенерированного предмета с ровного цветного фона и числовые ворота (ТЗ, раздел 7.3).
Использование: python3 cut.py вход.png выход.png [размер] [--parts N]
Код возврата 0 — ворота пройдены, 2 — нет (картинку нужно перегенерировать).
Шаги: цвет фона по краям кадра -> маска по цветности: всё, что связано с краем, и любые закрытые
области цвета фона (окно рамы, просветы) -> сужение и сглаживание -> удаление отсвета фона на кромке
-> обрезка и центрирование -> проверки."""
import sys, json, colorsys
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

def _hue_sat(rgb):
    r, g, b = [rgb[..., i] / 255.0 for i in range(3)]
    mx = np.maximum(np.maximum(r, g), b); mn = np.minimum(np.minimum(r, g), b); d = mx - mn + 1e-6
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h, d / (mx + 1e-6)

def _despill(im, bg, k):
    """Убирает избыток цвета фона: гасит ту часть цвета, что направлена к ключу."""
    key = bg / (np.linalg.norm(bg) + 1e-6)
    hi = key > key.mean()                      # каналы, из которых состоит ключ
    lo = ~hi
    top = im[..., hi].min(-1) if hi.sum() > 1 else im[..., hi][..., 0]
    base = im[..., lo].max(-1) if lo.sum() > 1 else im[..., lo][..., 0]
    spill = np.clip(top - base, 0, None) * k
    out = im.copy()
    for c in np.where(hi)[0]:
        out[..., c] = im[..., c] - spill
    return out

def cut(path, size=256, pad=0.04):
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    h, w, _ = im.shape
    edge = np.concatenate([im[:12].reshape(-1, 3), im[-12:].reshape(-1, 3), im[:, :12].reshape(-1, 3), im[:, -12:].reshape(-1, 3)])
    bg = np.median(edge, axis=0)
    chroma = lambda x: x / (x.sum(-1, keepdims=True) + 1e-3)
    d = np.linalg.norm(chroma(im) - chroma(bg), axis=-1)
    a = np.clip((d - 0.06) / 0.10, 0, 1)
    low = a < 0.5
    lab, n = ndi.label(low)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    sizes = ndi.sum(low, lab, np.arange(n + 1))
    strict = ndi.sum(d < 0.035, lab, np.arange(n + 1)) / np.maximum(sizes, 1)
    # фон: связан с краем, либо закрытая область, почти целиком точного цвета фона и не мелкая
    isbg = np.zeros(n + 1, bool); isbg[border] = True
    isbg |= (strict > 0.7) & (sizes > 0.0003 * h * w)
    isbg[0] = False
    seen = isbg[lab]
    alpha = np.where(seen, a, 1.0)
    A = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1.4))
    alpha = np.clip((np.asarray(A).astype(np.float32) / 255 - 0.5) * 2.4 + 0.5, 0, 1)
    # отсвет фона: в полосе до 16 px от кромки гасим цвет ключа, на самой кромке тянем цвет к нутру предмета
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
    # где отсвет был сильным, цвет после гашения ненадёжен — заменяем его цветом нутра
    lost = np.abs(im - _despill(im, bg, 1.0)).max(-1, keepdims=True)
    k2 = np.clip(lost / 50.0, 0, 1) * near * (weight > 0.05)
    rgb = rgb * (1 - k2) + fill * k2
    img = Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8), 'RGBA')
    box = img.getbbox()
    area = float((alpha > 0.5).mean())
    img = img.crop(box)
    s = int(max(img.size) * (1 + pad * 2)); sq = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    sq.paste(img, ((s - img.size[0]) // 2, (s - img.size[1]) // 2))
    out = sq.resize((size, size), Image.LANCZOS) if size else sq
    return out, bg, area

def gates(img, bg, area, parts=1):
    """Числовые ворота из раздела 7.3. Возвращает (пройдено, словарь чисел)."""
    px = np.asarray(img).astype(np.float32); rgb, al = px[..., :3], px[..., 3] / 255
    solid = al > 0.5
    dist = ndi.distance_transform_edt(solid)
    ring = solid & (dist <= 3)
    deep = solid & (dist > 3) & (dist <= 9)
    hue, sat = _hue_sat(rgb)
    kh = colorsys.rgb_to_hsv(*(bg / 255.0))[0] * 360
    dh = np.abs((hue - kh + 180) % 360 - 180)
    fringe = float(((dh < 25) & (sat > 0.35) & ring).sum() / max(ring.sum(), 1))
    inside = float(((dh < 25) & (sat > 0.35) & solid).sum() / max(solid.sum(), 1))
    edge_gap = float(np.linalg.norm(np.median(rgb[ring], 0) - np.median(rgb[deep], 0))) if ring.any() and deep.any() else 0.0
    lab, n = ndi.label(solid)
    big = int((ndi.sum(solid, lab, np.arange(1, n + 1)) > 0.002 * solid.size).sum()) if n else 0
    res = {'fringe_pct': round(fringe * 100, 3), 'key_inside_pct': round(inside * 100, 2), 'edge_gap_rgb': round(edge_gap, 1), 'parts': big, 'area_pct': round(area * 100, 1)}
    ok = fringe <= 0.003 and inside <= 0.005 and big == parts and 0.10 <= area <= 0.90
    return ok, res

if __name__ == '__main__':
    args = [x for x in sys.argv[1:] if not x.startswith('--')]
    parts = int(sys.argv[sys.argv.index('--parts') + 1]) if '--parts' in sys.argv else 1
    if '--parts' in sys.argv: args.remove(str(parts))
    img, bg, area = cut(args[0], int(args[2]) if len(args) > 2 else 256)
    img.save(args[1])
    ok, res = gates(img, bg, area, parts)
    print(json.dumps({'file': args[1], 'pass': ok, **res}, ensure_ascii=False))
    sys.exit(0 if ok else 2)
