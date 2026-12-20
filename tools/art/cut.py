"""Вырезка сгенерированного предмета с ровного цветного фона.
Использование: python3 cut.py вход.png выход.png [размер]
Шаги: цвет фона по краям кадра -> маска по цветности, только связанная с краем ->
сужение на 1 px и сглаживание -> удаление цветного отсвета фона на кромке -> обрезка и центрирование."""
import sys
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

def cut(path, size=256, pad=0.04):
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    h, w, _ = im.shape
    edge = np.concatenate([im[:12].reshape(-1, 3), im[-12:].reshape(-1, 3), im[:, :12].reshape(-1, 3), im[:, -12:].reshape(-1, 3)])
    bg = np.median(edge, axis=0)
    chroma = lambda x: x / (x.sum(-1, keepdims=True) + 1e-3)
    d = np.linalg.norm(chroma(im) - chroma(bg), axis=-1)
    a = np.clip((d - 0.06) / 0.10, 0, 1)
    low = a < 0.5
    seen = np.zeros((h, w), bool); q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if low[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if low[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and low[ny, nx] and not seen[ny, nx]: seen[ny, nx] = True; q.append((ny, nx))
    alpha = np.where(seen, a, 1.0)
    A = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1.4))
    alpha = np.clip((np.asarray(A).astype(np.float32) / 255 - 0.5) * 2.4 + 0.5, 0, 1)
    # отсвет фона: на кромке тянем цвет к ближайшему внутреннему цвету предмета
    inner = Image.fromarray(im.clip(0, 255).astype(np.uint8))
    core = Image.fromarray(((alpha > 0.98) * 255).astype(np.uint8))
    spread = np.asarray(Image.composite(inner, Image.new('RGB', inner.size, (0, 0, 0)), core).filter(ImageFilter.BoxBlur(6))).astype(np.float32)
    weight = np.asarray(core.filter(ImageFilter.BoxBlur(6))).astype(np.float32)[..., None] / 255 + 1e-3
    fill = spread / weight
    k = np.clip((1 - alpha) * 3, 0, 1)[..., None] * (weight > 0.05)
    rgb = im * (1 - k) + fill * k
    img = Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8), 'RGBA')
    img = img.crop(img.getbbox())
    s = int(max(img.size) * (1 + pad * 2)); sq = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    sq.paste(img, ((s - img.size[0]) // 2, (s - img.size[1]) // 2))
    return sq.resize((size, size), Image.LANCZOS) if size else sq

if __name__ == '__main__':
    cut(sys.argv[1], int(sys.argv[3]) if len(sys.argv) > 3 else 256).save(sys.argv[2])
