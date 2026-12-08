#!/usr/bin/env python3
"""Собирает public/emo/*.webp: 3D-иконки Fluent Emoji (Microsoft, MIT) для всех эмодзи,
которые встречаются в исходниках игры. Запуск: python3 tools/build-emoji.py <папка assets пакета
@lobehub/fluent-emoji-3d>. Повторный запуск нужен только при появлении новых эмодзи в коде."""
import os, re, sys, glob, json
from PIL import Image

SRC = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'emo')
SIZE = 160  # чёткие и в крупных местах (герои сюжета, ферма, звёзды победы) на экранах с двойной плотностью
os.makedirs(OUT, exist_ok=True)

avail = {os.path.splitext(f)[0] for f in os.listdir(SRC) if re.fullmatch(r'[0-9a-f]{2,5}(-[0-9a-f]{2,5})*\.webp', f)}
# самые длинные последовательности — первыми (семьи, флаги, цвета кожи)
keys = sorted(avail, key=lambda k: -len(k.split('-')))
seqs = {''.join(chr(int(c, 16)) for c in k.split('-')): k for k in keys}
# вариант без U+FE0F: в коде эмодзи часто записаны без селектора
for s, k in list(seqs.items()):
    seqs.setdefault(s.replace(chr(0xFE0F), ''), k)
# знаки, которые в интерфейсе работают как текст (стрелка на кнопке «Играть»), оставляем шрифту
TEXTUAL = {'▶', '◀', '↔', '↕', '⬇', '⬆', '➡', '⬅'}
VS = chr(0xFE0F)
ordered = sorted((s for s in seqs if not re.fullmatch('[0-9#*©®™]' + VS + '?', s) and s.replace(VS, '') not in TEXTUAL), key=len, reverse=True)
rx = re.compile('|'.join(re.escape(s) for s in ordered))

files = [f for pat in ('*.js', 'public/*.js', 'public/*.html', 'public/*.css') for f in glob.glob(os.path.join(ROOT, pat))]
used = {}
for f in files:
    for m in rx.finditer(open(f, encoding='utf-8').read()):
        used[m.group(0).replace(chr(0xFE0F), '')] = seqs[m.group(0)]
for s, k in sorted(used.items()):
    dst = os.path.join(OUT, k + '.webp')
    if not os.path.exists(dst):
        Image.open(os.path.join(SRC, k + '.webp')).convert('RGBA').resize((SIZE, SIZE), Image.LANCZOS).save(dst, 'WEBP', quality=86, method=6)
# карта «эмодзи -> файл» для клиента
with open(os.path.join(ROOT, 'public', 'emo', 'map.js'), 'w', encoding='utf-8') as fh:
    fh.write('/* Сгенерировано tools/build-emoji.py — не править руками */\nwindow.FB_EMO = ' + json.dumps({s: k for s, k in sorted(used.items())}, ensure_ascii=False, separators=(',', ':')) + ';\n')
print('эмодзи:', len(used), '| файлов:', len(set(used.values())))
