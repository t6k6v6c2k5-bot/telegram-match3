"""Проверка ворот вырезки на наборе с известными вердиктами: python3 tools/art/test_gates.py
Успех — строка «ok N/N» и код 0. Набор: tools/art/fixtures/*.jpg, ожидания — expected.json."""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from cut import cut, gates
fx = os.path.join(os.path.dirname(__file__), 'fixtures')
exp = json.load(open(os.path.join(fx, 'expected.json'), encoding='utf-8'))
bad = 0
for name, want in sorted(exp.items()):
    img, info = cut(os.path.join(fx, name + '.jpg'), 256)
    ok, res, why = gates(img, info)
    if ok != want['pass'] or sorted(why) != sorted(want['why']):
        bad += 1; print('РАСХОЖДЕНИЕ', name, 'ждали', want, 'получили', ok, why)
print('ok %d/%d' % (len(exp) - bad, len(exp))); sys.exit(1 if bad else 0)
