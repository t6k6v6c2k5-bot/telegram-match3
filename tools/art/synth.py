"""Синтетические «должен упасть» случаи для ворот: строятся программно из хороших исходников набора.
Каждый случай — (спрайт, меры сырого кадра, что обязано быть среди причин отказа, описание дефекта).
Одни дефекты вносятся в готовый спрайт (проверяют сами ворота), другие — в исходник (проверяют
весь путь: вырезка + ворота)."""
import os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from cut import cut, MARGIN_BLEED

FX = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')


def _src(name):
    return np.asarray(Image.open(os.path.join(FX, name + '.jpg')).convert('RGB')).astype(np.float32)


def _mask(im):
    """Грубая маска предмета в исходнике, независимая от cut.py: далеко по цветности от цвета углов."""
    bg = np.median(np.concatenate([im[:8].reshape(-1, 3), im[-8:].reshape(-1, 3)]), 0)
    ch = lambda x: x / (x.sum(-1, keepdims=True) + 1e-3)
    m = np.linalg.norm(ch(im) - ch(bg), axis=-1) > 0.11
    lab, n = ndi.label(m)
    m = lab == (1 + int(np.argmax(ndi.sum(m, lab, np.arange(1, n + 1)))))
    return ndi.binary_fill_holes(m), bg


def _pil(a):
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGB')


def _sprite(img, fn, rebleed=True):
    """Вносит дефект в готовый спрайт и заново растягивает цвет на 2 px за кромку, чтобы поля остались верными."""
    px = np.asarray(img).copy(); fn(px)
    if rebleed:
        a = px[..., 3]
        dist, idx = ndi.distance_transform_edt(a == 0, return_indices=True)
        near = px[idx[0], idx[1], :3]
        px[..., :3] = np.where(((a == 0) & (dist <= MARGIN_BLEED))[..., None], near, np.where((a == 0)[..., None], 0, px[..., :3]))
    return Image.fromarray(px, 'RGBA')


def cases(size=256):
    out = {}
    crate, crate_i = cut(os.path.join(FX, 's_crate.jpg'), size)
    panel, panel_i = cut(os.path.join(FX, 'u_panel.jpg'), size)
    bolt, bolt_i = cut(os.path.join(FX, 's_bolt.jpg'), size)

    def rim(px):                         # расстояние от пикселя предмета до пустоты
        return ndi.distance_transform_edt(px[..., 3] > 0)

    # --- дефекты в готовом спрайте ---
    def white(px):
        d = rim(px); px[(d > 0) & (d <= 3), :3] = 255
    out['syn_white_rim'] = (_sprite(crate, white), crate_i, 'светлый ободок', 'белый ободок 3 px по всей кромке (ящик)')

    def black(px):
        d = rim(px); px[(d > 0) & (d <= 3), :3] = 0
    out['syn_black_rim'] = (_sprite(crate, black), crate_i, 'тёмная кайма', 'чёрная кайма 3 px по всей кромке (ящик)')

    def keyed(px):
        d = rim(px); m = (d > 0) & (d <= 3)
        px[m, :3] = (0.3 * px[m, :3] + 0.7 * panel_i['bg']).astype(np.uint8)
    out['syn_green_fringe'] = (_sprite(panel, keyed), panel_i, 'следы фона на кромке', 'зелёный ореол 3 px на кромке готового спрайта (плашка)')

    def soft(px):
        a = px[..., 3]; px[(a > 0) & (a < 242), :3] = 0
    out['syn_soft_edge_black'] = (_sprite(bolt, soft), bolt_i, 'кайма на контрастном фоне', 'чёрный цвет под полупрозрачными пикселями кромки (молния)')

    def blob(px):                        # кружок в свободном месте внутри габарита предмета, чтобы поля не изменились
        a = px[..., 3] > 0; ys, xs = np.nonzero(a)
        free = ndi.distance_transform_edt(~a)
        free[:ys.min() + 14], free[ys.max() - 13:], free[:, :xs.min() + 14], free[:, xs.max() - 13:] = 0, 0, 0, 0
        cy, cx = np.unravel_index(int(np.argmax(free)), free.shape)
        assert free[cy, cx] >= 18, 'нет свободного места под лишнюю часть'
        yy, xx = np.mgrid[:px.shape[0], :px.shape[1]]
        px[(yy - cy) ** 2 + (xx - cx) ** 2 <= 11 ** 2] = (240, 190, 30, 255)
    out['syn_extra_part'] = (_sprite(bolt, blob), bolt_i, 'число частей 2 вместо 1', 'лишняя отдельная часть рядом с предметом (молния)')

    def shift(px):
        px[:] = np.roll(px, 3, axis=1)
    out['syn_shifted'] = (_sprite(crate, shift, rebleed=False), crate_i, 'поля не 4 + 2 px', 'спрайт сдвинут на 3 px: поля 9 и 3 px (ящик)')

    # --- дефекты в исходнике ---
    im = _src('u_panel'); m, bg = _mask(im)
    d = ndi.distance_transform_edt(~m)
    w = np.clip(1 - d / 26.0, 0, 1)[..., None] * (~m)[..., None]
    glow = im * (1 - w) + np.array([170, 255, 150], np.float32) * w
    out['syn_green_glow'] = (*cut(_pil(glow), size), 'оттенок фона на кромке до чистки', 'светло-зелёное свечение 26 px вокруг предмета в исходнике (плашка)')

    yy, xx = np.mgrid[:im.shape[0], :im.shape[1]]
    cy, cx = [int(v) for v in ndi.center_of_mass(m)]
    w = np.clip(1.3 - np.hypot(yy - cy, xx - cx) / 70.0, 0, 1)[..., None]
    inside = im * (1 - w) + np.array([110, 250, 80], np.float32) * w
    out['syn_green_inside'] = (*cut(_pil(inside), size), 'цвет фона внутри предмета', 'зелёное пятно-отсвет внутри предмета в исходнике (плашка)')

    im = _src('s_crate'); m, bg = _mask(im)
    small = np.asarray(_pil(im).resize((260, 260), Image.LANCZOS)).astype(np.float32)
    canvas = np.empty_like(im); canvas[:] = bg
    canvas[382:642, 382:642] = small
    out['syn_too_small'] = (*cut(_pil(canvas), size), 'предмет слишком мал или велик', 'предмет занимает около 3% кадра (ящик)')

    ramp = np.linspace(0.45, 1.25, im.shape[1], dtype=np.float32)[None, :, None]
    uneven = np.where(m[..., None], im, im * ramp)
    out['syn_uneven_bg'] = (*cut(_pil(uneven), size), 'фон неровный', 'фон с перепадом яркости слева направо (ящик)')
    return out
