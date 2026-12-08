#!/usr/bin/env python3
"""Собирает public/sfx из свободных (CC0) исходников: обрезает тишину в начале, ставит короткие
фейды, выравнивает громкость по группам и ограничивает пик на -1 дБ.
Запуск: python3 tools/build-sfx.py <папка с исходниками>. Ожидаемая раскладка исходников:
  ks/    — Kenney «Interface Sounds» (addons/kenney_interface_sounds/*.wav)
  oga/   — с opengameart.org: jingleSounds_Kenney/, 3pops/
Короткие звуки сохраняются в WAV: у MP3 есть задержка кодировщика, из-за которой звук отстаёт от действия."""
import os, sys, glob, subprocess, wave
import numpy as np

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'sfx')
K = os.path.join(SRC, 'ks/addons/kenney_interface_sounds')
J = os.path.join(SRC, 'oga/jingleSounds_Kenney/OGG')
# имя: (исходник, группа громкости, предельная длина в секундах)
ITEMS = {
    'click': (K + '/select_002.wav', 'ui', .08), 'select': (K + '/select_001.wav', 'ui', .08), 'swap': (K + '/drop_001.wav', 'ui', .14),
    'miss': (K + '/back_001.wav', 'ui', .09), 'nope': (K + '/error_004.wav', 'ui', .12), 'land': (K + '/drop_003.wav', 'ui', .16),
    'pop': (os.path.join(SRC, 'oga/3pops/3pops/pop2.ogg'), 'fx', .2), 'thud': (K + '/bong_001.wav', 'fx', .2),
    'special': (K + '/confirmation_003.wav', 'fx', .34), 'transform': (K + '/drop_004.wav', 'fx', .3), 'zap': (K + '/scratch_004.wav', 'fx', .3),
    'goal': (K + '/confirmation_001.wav', 'fx', .3), 'star': (K + '/glass_001.wav', 'fx', .3), 'coin': (K + '/glass_005.wav', 'fx', .14),
    'ice': (K + '/glass_002.wav', 'fx', .14), 'box': (K + '/drop_002.wav', 'fx', .2),
    'booster': (J + '/jingles_PIZZA/jingles_PIZZA08.ogg', 'jingle', 1.0), 'build': (J + '/jingles_PIZZA/jingles_PIZZA10.ogg', 'jingle', 1.2),
    'lose': (J + '/jingles_PIZZA/jingles_PIZZA11.ogg', 'jingle', 1.2), 'win': (J + '/jingles_STEEL/jingles_STEEL10.ogg', 'jingle', 1.4),
    'chest': (J + '/jingles_STEEL/jingles_STEEL02.ogg', 'jingle', 1.6),
}
TARGET_RMS_DB = {'ui': -24.0, 'fx': -19.0, 'jingle': -18.0}
PEAK = 10 ** (-1 / 20)
SR = 32000

def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)

os.makedirs(OUT, exist_ok=True)
for old in glob.glob(os.path.join(OUT, '*')):
    os.remove(old)
for name, (path, group, maxlen) in ITEMS.items():
    x = decode(path)
    thr = np.abs(x).max() * 10 ** (-40 / 20)
    start = max(0, int(np.argmax(np.abs(x) > thr)) - int(SR * 0.002))  # 2 мс перед атакой
    x = x[start:start + int(SR * maxlen)]
    fi, fo = int(SR * 0.002), int(SR * (0.06 if group == 'jingle' else 0.02))
    x[:fi] *= np.linspace(0, 1, fi); x[-fo:] *= np.linspace(1, 0, fo)
    # громкость считаем по самой громкой четверти секунды, чтобы длинный хвост не занижал оценку
    win = min(len(x), int(SR * 0.25)); e = np.convolve(x ** 2, np.ones(win) / win, mode='valid')
    rms = np.sqrt(e.max())
    g = 10 ** (TARGET_RMS_DB[group] / 20) / max(rms, 1e-9)
    g = min(g, PEAK / np.abs(x).max())  # без клиппинга
    x *= g
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2')
    wav = os.path.join(OUT, name + '.wav')
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    if group == 'jingle':  # длинные фразы — в MP3: там задержка кодировщика не слышна
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-b:a', '96k', os.path.join(OUT, name + '.mp3')], check=True); os.remove(wav)
    print(f"{name:10s} {group:6s} {len(x) / SR * 1000:5.0f} мс  пик {20 * np.log10(np.abs(x).max()):5.1f} дБ  rms {20 * np.log10(np.sqrt(e.max()) * g):5.1f} дБ")
