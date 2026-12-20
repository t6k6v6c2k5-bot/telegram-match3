"""Проверка вырезки и ворот: python3 tools/art/test_gates.py     (код 0 — всё сошлось)
                               python3 tools/art/test_gates.py --snapshot   (перезаписать снимок ворот)

Набор: tools/art/fixtures/*.jpg — 18 сгенерированных исходников; synth.py — синтетические дефекты.
В fixtures/expected.json у каждого случая две независимые записи:
  human / human_why — вердикт человека, поставленный глазами по листу (светлый и тёмный фон, кромка
                       при увеличении); скрипт эти поля никогда не пишет;
  pass / why        — снимок вывода ворот (только для регрессии; пишется ключом --snapshot);
  parts             — сколько отдельных частей у предмета по описанию (по умолчанию 1);
  known_false_reject — признанный ложный отказ с объяснением (иначе ложный отказ валит тест).
Тест печатает три числа: регрессию, ложные отказы (человек good, ворота FAIL) и ложные пропуски
(человек bad, ворота PASS). Ложных пропусков быть не должно."""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cut import cut, gates, margins, choose_key, de00, rgb2lab
import synth

FX = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')
EXP = os.path.join(FX, 'expected.json')
REASONS = ['следы фона на кромке', 'оттенок фона на кромке до чистки', 'цвет фона внутри предмета',
           'фон совпал с предметом', 'светлый ободок', 'тёмная кайма', 'кайма на контрастном фоне',
           'число частей', 'предмет слишком мал или велик', 'фон неровный', 'поля не 4 + 2 px']


def run_all(size=256):
    """Все случаи набора: имя -> dict(img, ok, res, why, must, synthetic)."""
    exp = json.load(open(EXP, encoding='utf-8'))
    out = {}
    for f in sorted(os.listdir(FX)):
        if not f.endswith('.jpg'): continue
        name = f[:-4]
        img, info = cut(os.path.join(FX, f), size)
        ok, res, why = gates(img, info, exp.get(name, {}).get('parts', 1))
        out[name] = dict(img=img, ok=ok, res=res, why=why, must=None, synthetic=False)
    for name, (img, info, must, desc) in synth.cases(size).items():
        ok, res, why = gates(img, info, 1)
        out[name] = dict(img=img, ok=ok, res=res, why=why, must=must, synthetic=True, desc=desc)
    return out, exp


def unit():
    """Проверки функций: ΔE00 на эталонных парах, выбор ключевого цвета."""
    bad = []
    pairs = [((50, 2.6772, -79.7751), (50, 0, -82.7485), 2.0425), ((50, 3.1571, -77.2803), (50, 0, -82.7485), 2.8615),
             ((50, 2.5, 0), (50, 0, -2.5), 4.3065), ((60.2574, -34.0099, 36.2677), (60.4626, -34.1751, 39.4387), 1.2644),
             ((22.7233, 20.0904, -46.6940), (23.0331, 14.9730, -42.5619), 2.0373), ((50, 2.5, 0), (73, 25, -18), 27.1492),
             ((90.8027, -2.0831, 1.4410), (91.1528, -1.6435, 0.0447), 1.4441)]
    for a, b, want in pairs:                       # пары из таблицы Шармы и др. (2005)
        got = float(de00(a, b))
        if abs(got - want) > 5e-4: bad.append('de00 %s %s: %.4f вместо %.4f' % (a, b, got, want))
    if abs(float(de00(rgb2lab((255, 255, 255)), rgb2lab((0, 0, 0)))) - 100) > 0.01: bad.append('de00 белый-чёрный не 100')
    k = choose_key(['#C9A24B', '#3A1F7A'])         # латунь + фиолетовое стекло
    if k['key'] in ('green', 'blue') or not k['ok']: bad.append('латунь с фиолетовым: выбран %s' % k['key'])
    if k['keys']['green']['ok']: bad.append('латунь: зелёный ключ считается годным')
    k = choose_key(['#C9A24B'])
    if k['key'] == 'green' or not k['ok']: bad.append('латунь: выбран %s' % k['key'])
    k = choose_key(['#7B2D8E', '#5A8F3C'])         # пурпурная слива с зелёным листом
    if k['key'] in ('magenta', 'green') or not k['ok']: bad.append('слива с листом: выбран %s' % k['key'])
    k = choose_key(['#7B2D8E'])
    if k['key'] == 'magenta' or not k['ok']: bad.append('слива: выбран %s' % k['key'])
    k = choose_key(['#4CD21E', '#F4F1E8'])         # зелёная кнопка с белой окантовкой
    if k['key'] == 'green' or not k['ok']: bad.append('зелёная кнопка: выбран %s' % k['key'])
    k = choose_key(['#E02020', '#FFD21E', '#3CB43C', '#30C8C8', '#2850DC', '#A03CC8'])
    if k['ok']: bad.append('радуга: ключа нет, а ok=True')
    k = choose_key(['#FFFFFF', '#202020'])         # без насыщенных цветов годен любой ключ
    if not k['ok']: bad.append('серый предмет: ok=False')
    return bad


def main():
    snapshot = '--snapshot' in sys.argv
    cases, exp = run_all()
    errors = unit()
    print('функции: %s' % ('ok' if not errors else 'ОШИБКИ'))
    if snapshot:
        for name, c in cases.items():
            e = exp.setdefault(name, {}); e['pass'] = c['ok']; e['why'] = c['why']
            if c['synthetic']: e.update(human='bad', human_why=c['desc'], synthetic=True)
        json.dump(exp, open(EXP, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('снимок записан'); return 0
    regress = fr = fa = unlabeled = 0
    fr_known = []
    print('%-20s %-5s %-5s %s' % ('случай', 'чел.', 'вор.', 'причины ворот / что видит человек'))
    for name, c in cases.items():
        e = exp.get(name)
        if e is None or e.get('human') not in ('good', 'bad'):
            unlabeled += 1; errors.append('%s: нет разметки человека' % name); continue
        if c['ok'] != e.get('pass') or sorted(c['why']) != sorted(e.get('why', [])):
            regress += 1; print('  РЕГРЕССИЯ %s: было %s %s, стало %s %s' % (name, e.get('pass'), e.get('why'), c['ok'], c['why']))
        mark = ''
        if e['human'] == 'good' and not c['ok']:
            if e.get('known_false_reject'): fr_known.append(name); mark = '  <- ложный отказ (признан)'
            else: fr += 1; mark = '  <- ЛОЖНЫЙ ОТКАЗ'
        if e['human'] == 'bad' and c['ok']: fa += 1; mark = '  <- ЛОЖНЫЙ ПРОПУСК'
        print('%-20s %-5s %-5s %s | %s%s' % (name, e['human'], 'PASS' if c['ok'] else 'FAIL', '; '.join(c['why']) or '—', e.get('human_why', ''), mark))
        if c['must'] and not any(w.startswith(c['must']) for w in c['why']):
            errors.append('%s: среди причин нет «%s»' % (name, c['must']))
        if not c['synthetic'] or c['must'] != 'поля не 4 + 2 px':     # поля: 4 px пустых + 2 px растяжки у каждого спрайта
            for m in margins(c['img']): errors.append('%s: поля — %s' % (name, m))
    # у каждых ворот есть пример отказа и пример пропуска
    for r in REASONS:
        if not any(any(w.startswith(r) for w in c['why']) for c in cases.values()): errors.append('нет примера отказа: ' + r)
        if not any(not any(w.startswith(r) for w in c['why']) for c in cases.values() if not c['synthetic']): errors.append('нет примера пропуска: ' + r)
    if not any(c['ok'] for c in cases.values()): errors.append('ни одна картинка не прошла ворота')
    n = len(cases); real = sum(1 for c in cases.values() if not c['synthetic'])
    print('случаев %d (исходников %d, синтетических %d)' % (n, real, n - real))
    print('регрессия: совпало со снимком %d/%d' % (n - regress - unlabeled, n))
    print('ложные отказы (человек good, ворота FAIL): %d, из них признанных %d%s' % (fr + len(fr_known), len(fr_known), (' — ' + ', '.join(fr_known)) if fr_known else ''))
    print('ложные пропуски (человек bad, ворота PASS): %d' % fa)
    for m in errors: print('ОШИБКА:', m)
    return 1 if (regress or fr or fa or errors) else 0


if __name__ == '__main__':
    sys.exit(main())
