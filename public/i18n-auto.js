/* =====================================================================
   FRUIT BLITZ — автоперевод интерфейса
   ---------------------------------------------------------------------
   Тексты игры написаны по-русски прямо в коде. Для английской локали этот
   модуль подменяет русские фрагменты переводами из словаря (i18n-en.js)
   при каждом изменении страницы — так переводится весь интерфейс, а не
   только строки, вручную заведённые в i18n.js. Фрагмент без перевода
   остаётся русским. Подключается ДО emoji.js: перевод идёт по исходному
   тексту, пока эмодзи ещё не заменены картинками.
   ===================================================================== */
(function () {
  'use strict';
  const DICT = window.FB_EN;
  if (!DICT || !window.MutationObserver || !window.I18N) return;
  const CYR = /[А-Яа-яЁё]/;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // длинные фрагменты — первыми; короткие слова заменяются только целиком, а не внутри других слов
  const keys = Object.keys(DICT).sort((a, b) => b.length - a.length);
  const RX = new RegExp('(?<![А-Яа-яЁё])(' + keys.map(esc).join('|') + ')(?![А-Яа-яЁё])', 'g');
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, TITLE: 1 };
  const on = () => window.I18N.getLocale() === 'en';
  const tr = (text) => (CYR.test(text) ? text.replace(RX, (m) => DICT[m]) : text);

  function node(n) {
    if (n.nodeType === 3) {
      const p = n.parentNode;
      if (!p || SKIP[p.nodeName] || (p.closest && p.closest('[data-no-tr], [contenteditable]'))) return;
      const t = tr(n.nodeValue);
      if (t !== n.nodeValue) n.nodeValue = t;
      return;
    }
    if (n.nodeType !== 1 || SKIP[n.nodeName]) return;
    ['placeholder', 'aria-label', 'title'].forEach((a) => { const v = n.getAttribute && n.getAttribute(a); if (v && CYR.test(v)) n.setAttribute(a, tr(v)); });
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    const list = [];
    while (w.nextNode()) list.push(w.currentNode);
    list.forEach((c) => {
      if (c.nodeType === 3) node(c);
      else ['placeholder', 'aria-label', 'title'].forEach((a) => { const v = c.getAttribute(a); if (v && CYR.test(v)) c.setAttribute(a, tr(v)); });
    });
  }
  const observer = new MutationObserver((list) => {
    if (!on()) return;
    for (const mu of list) { if (mu.type === 'characterData') node(mu.target); else mu.addedNodes.forEach(node); }
  });
  function start() {
    if (on()) node(document.body);
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  // для текста, который рисуется не в DOM (картинка «Поделиться») и для всплывающих строк
  window.FBTr = (text) => (on() ? tr(String(text)) : text);
})();
