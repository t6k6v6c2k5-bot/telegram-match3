/* =====================================================================
   FRUIT BLITZ — единая графика вместо системных эмодзи
   ---------------------------------------------------------------------
   Системные эмодзи на iOS, Android и Windows выглядят по-разному. Здесь
   каждый эмодзи в интерфейсе подменяется картинкой из одного набора
   (public/emo, Fluent Emoji 3D), поэтому фрукты, постройки и значки
   одинаковы на всех устройствах. Игровой код по-прежнему пишет обычные
   эмодзи в текст — подмена происходит автоматически при изменении DOM.
   Картинка не загрузилась — на её месте остаётся исходный эмодзи.
   ===================================================================== */
(function () {
  'use strict';
  const MAP = window.FB_EMO;
  if (!MAP || !window.MutationObserver) return;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keys = Object.keys(MAP).sort((a, b) => b.length - a.length);
  const RX = new RegExp('(' + keys.map(esc).join('|') + ')\\uFE0F?', 'g');
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, SELECT: 1, OPTION: 1, TITLE: 1 };

  function onError() {
    const span = document.createElement('span');
    span.className = 'fe-off';
    span.textContent = this.alt;
    if (this.parentNode) this.parentNode.replaceChild(span, this);
  }
  function replaceIn(textNode) {
    const text = textNode.nodeValue;
    RX.lastIndex = 0;
    if (!text || !RX.test(text)) return;
    const parent = textNode.parentNode;
    if (!parent || SKIP[parent.nodeName] || (parent.closest && parent.closest('.fe-off, [contenteditable]'))) return;
    const frag = document.createDocumentFragment();
    let last = 0, m;
    RX.lastIndex = 0;
    while ((m = RX.exec(text))) {
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const img = document.createElement('img');
      img.className = 'fe'; img.alt = m[0]; img.draggable = false; img.decoding = 'async';
      img.loading = 'lazy'; // картинки скрытых экранов и окон не запрашиваются, пока их не покажут
      img.onerror = onError;
      img.src = 'emo/' + MAP[m[1]] + '.webp';
      frag.appendChild(img);
      last = m.index + m[0].length;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    parent.replaceChild(frag, textNode);
  }
  function scan(root) {
    if (root.nodeType === 3) { replaceIn(root); return; }
    if (root.nodeType !== 1 || SKIP[root.nodeName]) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(replaceIn);
  }
  const observer = new MutationObserver((list) => {
    for (const mu of list) {
      if (mu.type === 'characterData') replaceIn(mu.target);
      else mu.addedNodes.forEach(scan);
    }
  });
  function start() {
    scan(document.body);
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  // Предзагрузка: фрукты и частые значки не должны «проявляться» с задержкой на первом уровне
  window.FBEmoji = {
    url: (emoji) => (MAP[emoji.replace(/️/g, '')] ? 'emo/' + MAP[emoji.replace(/️/g, '')] + '.webp' : null),
    preload(list) { list.forEach((e) => { const u = this.url(e); if (u) { const i = new Image(); i.src = u; } }); }
  };
})();
