"""Лист набора ворот: python3 tools/art/sheet.py [выход.jpg]   (по умолчанию docs/art-test-gates.jpg)
Каждый случай: спрайт 256 px на светлом #FFF6E0 и тёмном #1E0F3D фоне без пересчёта размера, кромка
при увеличении 400% на тёмном, вердикт ворот с причинами и вердикт человека из fixtures/expected.json."""
import os, sys, textwrap
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_gates

LIGHT, DARK = (255, 246, 224), (30, 15, 61)
W, TXT, COLS = 256, 150, 7


def _font(size):
    for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
              '/Library/Fonts/Arial Unicode.ttf', 'C:/Windows/Fonts/arial.ttf'):
        if os.path.exists(p): return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def _on(img, c):
    b = Image.new('RGBA', img.size, c + (255,)); b.alpha_composite(img); return b.convert('RGB')


def _zoom(img):
    """Участок кромки 64×32 px справа, на 70% высоты предмета, увеличенный в 4 раза без сглаживания."""
    a = np.asarray(img)[..., 3]; ys, xs = np.nonzero(a > 128)
    if not len(ys): return Image.new('RGB', (W, 128), DARK)
    row = int(ys.min() + (ys.max() - ys.min()) * 0.7); x = int(np.nonzero(a[row] > 128)[0].max())
    bx = int(np.clip(x - 48, 0, img.size[0] - 64)); by = int(np.clip(row - 16, 0, img.size[1] - 32))
    return _on(img, DARK).crop((bx, by, bx + 64, by + 32)).resize((W, 128), Image.NEAREST)


def main(out):
    cases, exp = test_gates.run_all(W)
    names = list(cases); rows = -(-len(names) // COLS); cell_h = W * 2 + 128 + TXT
    S = Image.new('RGB', (COLS * W, rows * cell_h + 40), (24, 24, 28)); d = ImageDraw.Draw(S)
    f, fb = _font(11), _font(12)
    d.text((8, 12), 'Набор ворот вырезки: спрайт на светлом и на тёмном фоне, кромка ×4, вердикт ворот и вердикт человека. '
           'Рамка: зелёная — совпали, красная — ложный пропуск, жёлтая — ложный отказ.', font=fb, fill=(235, 235, 235))
    for i, n in enumerate(names):
        c, e = cases[n], exp.get(n, {})
        x, y = (i % COLS) * W, 40 + (i // COLS) * cell_h
        S.paste(_on(c['img'], LIGHT), (x, y)); S.paste(_on(c['img'], DARK), (x, y + W)); S.paste(_zoom(c['img']), (x, y + 2 * W))
        human = e.get('human', '?'); gate_ok = c['ok']
        agree = (human == 'good') == gate_ok
        edge = (60, 170, 90) if agree else ((220, 60, 60) if gate_ok else (230, 190, 40))
        ty = y + 2 * W + 128
        d.rectangle([x, ty, x + W - 1, ty + TXT - 1], fill=(36, 36, 42), outline=edge, width=2)
        d.text((x + 6, ty + 4), n, font=fb, fill=(255, 255, 255))
        gc = (110, 220, 130) if gate_ok else (255, 120, 110); hc = (110, 220, 130) if human == 'good' else (255, 120, 110)
        lines = [(('ворота: ' + ('PASS' if gate_ok else 'FAIL')), gc)]
        lines += [(t, (200, 200, 205)) for t in textwrap.wrap('; '.join(c['why']), 38)[:3]]
        lines += [('человек: ' + human, hc)]
        lines += [(t, (200, 200, 205)) for t in textwrap.wrap(e.get('human_why', ''), 38)[:5]]
        for k, (t, col) in enumerate(lines): d.text((x + 6, ty + 20 + k * 13), t, font=f, fill=col)
    S.save(out, quality=88)
    print(out, S.size)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'docs', 'art-test-gates.jpg'))
