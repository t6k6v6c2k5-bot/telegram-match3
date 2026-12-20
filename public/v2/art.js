/* Fruit Blitz 2 — вся графика игры нарисована здесь вектором (SVG) и превращается в текстуры при запуске.
   Один стиль на всё: объёмные «леденцовые» формы, тёмный контур в цвет фишки, мягкий блик сверху слева. */
(function () {
  const defs = (id, c1, c2, c3) => `
    <radialGradient id="g${id}" cx="38%" cy="30%" r="80%">
      <stop offset="0" stop-color="${c1}"/><stop offset=".55" stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/>
    </radialGradient>`;
  const wrap = (inner, extraDefs) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs>
    <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9be05a"/><stop offset="1" stop-color="#2f9a3c"/></linearGradient>
    <linearGradient id="shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity=".08"/></linearGradient>
    ${extraDefs || ''}</defs>
    <ellipse cx="64" cy="116" rx="34" ry="6" fill="#000" opacity=".16"/>${inner}</svg>`;
  const leaf = (x, y, rot, s) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s || 1})"><path d="M0 0C6-14 24-18 34-10 28 4 10 8 0 0Z" fill="url(#leaf)" stroke="#1f6b2b" stroke-width="3" stroke-linejoin="round"/><path d="M4-1C12-6 20-8 28-8" stroke="#1f6b2b" stroke-width="2" fill="none" stroke-linecap="round" opacity=".6"/></g>`;
  const stem = (d) => `<path d="${d}" stroke="#6b4423" stroke-width="6" fill="none" stroke-linecap="round"/>`;

  const F = {};
  // 0 — клубника
  F.f0 = wrap(`
    <path d="M64 114C40 104 18 78 20 52 21 34 38 26 64 26s43 8 44 26c2 26-20 52-44 62Z" fill="url(#g0)" stroke="#8f0f24" stroke-width="5" stroke-linejoin="round"/>
    <g fill="#ffe08a" stroke="#b3541e" stroke-width="1.2">${[[44,50],[64,46],[84,50],[36,68],[54,66],[74,66],[92,68],[46,84],[64,82],[82,84],[56,98],[72,98]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="3.8"/>`).join('')}</g>
    <path d="M30 50c2-12 12-17 24-18-10 6-15 14-16 26-3 0-7-3-8-8Z" fill="url(#shine)"/>
    <path d="M64 30C54 18 40 20 34 26c8 0 14 4 18 10 2-6 6-10 12-10 6 0 10 4 12 10 4-6 10-10 18-10-6-6-20-8-30 4Z" fill="url(#leaf)" stroke="#1f6b2b" stroke-width="4" stroke-linejoin="round"/>
    <path d="M64 28c0-6 2-10 5-13" stroke="#1f6b2b" stroke-width="5" fill="none" stroke-linecap="round"/>`,
    defs(0, '#ff7a8a', '#ee1f3f', '#a50d2a'));
  // 1 — апельсин
  F.f1 = wrap(`
    <circle cx="64" cy="68" r="45" fill="url(#g1)" stroke="#b34a00" stroke-width="5"/>
    <g fill="#c95a00" opacity=".35">${[[46,84],[60,96],[80,92],[90,76],[84,58],[52,70],[70,76],[40,66]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8"/>`).join('')}</g>
    <path d="M28 60c2-16 14-26 30-28-12 8-18 18-19 32-4 1-9-1-11-4Z" fill="url(#shine)"/>
    <circle cx="64" cy="27" r="4" fill="#6b4423"/>${leaf(66, 26, -20, 1)}`,
    defs(1, '#ffd27a', '#ff9416', '#d65e00'));
  // 2 — слива
  F.f2 = wrap(`
    <path d="M64 24c28 0 46 20 46 46 0 26-20 44-46 44S18 96 18 70c0-26 18-46 46-46Z" fill="url(#g2)" stroke="#4a1470" stroke-width="5"/>
    <path d="M66 28c-8 22-8 58 0 84" stroke="#4a1470" stroke-width="3" fill="none" opacity=".45" stroke-linecap="round"/>
    <path d="M28 60c3-16 13-26 28-28-11 8-16 18-17 32-4 1-9-1-11-4Z" fill="url(#shine)"/>
    ${stem('M64 26c0-8 3-13 8-16')}${leaf(70, 16, 12, .9)}`,
    defs(2, '#d9a0ff', '#9b3fe0', '#5b1a94'));
  // 3 — зелёное яблоко
  F.f3 = wrap(`
    <path d="M64 36c10-10 30-8 40 6 10 16 4 44-10 58-10 10-20 12-30 6-10 6-20 4-30-6C20 86 14 58 24 42c10-14 30-16 40-6Z" fill="url(#g3)" stroke="#2c6e12" stroke-width="5" stroke-linejoin="round"/>
    <path d="M30 58c3-13 12-20 24-21-9 7-13 15-14 27-4 0-8-2-10-6Z" fill="url(#shine)"/>
    ${stem('M64 40c0-10 3-16 8-20')}${leaf(70, 22, 8, .95)}`,
    defs(3, '#d8ff8a', '#7fd62a', '#3f9412'));
  // 4 — черника (три ягоды)
  const berry = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#g4)" stroke="#16307a" stroke-width="5"/><path d="M${x - 7} ${y - r * .28}l5-4 2 6 5-4 2 6" transform="translate(4 -2)" stroke="#16307a" stroke-width="3" fill="none" stroke-linejoin="round" stroke-linecap="round" opacity=".8"/><ellipse cx="${x - r * .4}" cy="${y - r * .42}" rx="${r * .28}" ry="${r * .18}" fill="#fff" opacity=".6" transform="rotate(-30 ${x - r * .4} ${y - r * .42})"/>`;
  F.f4 = wrap(`${berry(44, 52, 25)}${berry(86, 56, 24)}${berry(64, 86, 27)}${leaf(60, 30, -35, .8)}`,
    defs(4, '#9cc4ff', '#3d6ff0', '#1c3aa8'));
  // 5 — лимон
  F.f5 = wrap(`
    <path d="M14 70c6-28 28-44 54-42 14 1 22 0 30-8 8 10 10 22 12 34 3 26-18 50-46 52-14 1-24 2-34 10-8-10-18-26-16-46Z" fill="url(#g5)" stroke="#a87a00" stroke-width="5" stroke-linejoin="round"/>
    <g fill="#c79a00" opacity=".35">${[[50,92],[70,98],[88,84],[92,64],[60,74],[76,70],[42,74]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8"/>`).join('')}</g>
    <path d="M26 62c4-14 16-24 32-25-12 7-18 16-20 29-4 1-10-1-12-4Z" fill="url(#shine)"/>`,
    defs(5, '#fffbb0', '#ffdc2e', '#e0a800'));

  // Радужная фишка — «призма»
  F.rainbow = wrap(`
    <circle cx="64" cy="66" r="46" fill="#2a1b4d" stroke="#fff" stroke-width="5"/>
    ${['#ff3b5c', '#ff9416', '#ffdc2e', '#7fd62a', '#3d9bff', '#9b3fe0'].map((c, i) => `<path d="M64 66L64 24A42 42 0 0 1 100.4 45Z" fill="${c}" transform="rotate(${i * 60} 64 66)"/>`).join('')}
    <circle cx="64" cy="66" r="15" fill="#fff"/><circle cx="64" cy="66" r="9" fill="#ffe9a8"/>
    <path d="M30 52c3-14 14-24 28-26-10 8-15 16-16 28-4 1-10 0-12-2Z" fill="#fff" opacity=".55"/>`);
  // Ингредиент — золотой жёлудь
  F.ing = wrap(`
    <path d="M30 56c0 34 14 56 34 60 20-4 34-26 34-60Z" fill="url(#gi)" stroke="#8a5200" stroke-width="5" stroke-linejoin="round"/>
    <path d="M22 56c0-18 18-30 42-30s42 12 42 30c-20 6-64 6-84 0Z" fill="#a8672a" stroke="#5e3410" stroke-width="5" stroke-linejoin="round"/>
    <path d="M34 44l8 8m6-14l8 10m8-12l6 12m10-10l4 10" stroke="#5e3410" stroke-width="3" stroke-linecap="round" opacity=".6"/>
    ${stem('M64 28c0-8 2-12 6-16')}
    <path d="M40 66c0 14 4 26 10 34-2-12-2-22 0-34Z" fill="#fff" opacity=".5"/>`,
    `<radialGradient id="gi" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="#fff3b0"/><stop offset=".55" stop-color="#ffc21f"/><stop offset="1" stop-color="#d98a00"/></radialGradient>`);

  // Ящик (1 и 2 прочности)
  const crate = (strong) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e0a45c"/><stop offset="1" stop-color="#b3742f"/></linearGradient></defs>
    <rect x="8" y="8" width="112" height="112" rx="16" fill="url(#w)" stroke="#6b3d12" stroke-width="6"/>
    <path d="M8 46h112M8 82h112" stroke="#8a5420" stroke-width="4"/>
    <path d="M22 22L106 106M106 22L22 106" stroke="#c98a44" stroke-width="14" stroke-linecap="round"/><path d="M22 22L106 106M106 22L22 106" stroke="#6b3d12" stroke-width="3" stroke-linecap="round" opacity=".5"/>
    <rect x="14" y="14" width="100" height="10" rx="5" fill="#fff" opacity=".28"/>
    ${strong ? `<rect x="8" y="52" width="112" height="24" fill="#7d8794" stroke="#3d4650" stroke-width="5"/><circle cx="26" cy="64" r="5" fill="#d7dde4"/><circle cx="102" cy="64" r="5" fill="#d7dde4"/><circle cx="64" cy="64" r="5" fill="#d7dde4"/>` : ''}</svg>`;
  F.box1 = crate(false); F.box2 = crate(true);
  // Лёд (1 и 2 слоя) — лежит под фишкой
  const ice = (thick) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="ic" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eafaff"/><stop offset="1" stop-color="${thick ? '#5fb6f0' : '#9fdcff'}"/></linearGradient></defs>
    <rect x="5" y="5" width="118" height="118" rx="18" fill="url(#ic)" opacity="${thick ? .95 : .8}" stroke="#fff" stroke-width="${thick ? 7 : 4}"/>
    <path d="M18 40L44 18M22 64L64 22M84 110l26-26M64 110l46-46" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".75"/>
    ${thick ? '<path d="M30 96l20-14 10 12 22-20" stroke="#2f7fc4" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity=".6"/>' : ''}</svg>`;
  F.ice1 = ice(false); F.ice2 = ice(true);
  // Цепь с замком — поверх фишки
  F.lock = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><g stroke-linecap="round" fill="none">
    <path d="M14 14L114 114M114 14L14 114" stroke="#39424d" stroke-width="18"/><path d="M14 14L114 114M114 14L14 114" stroke="#aeb8c4" stroke-width="10" stroke-dasharray="12 9"/></g>
    <path d="M50 60v-8a14 14 0 0 1 28 0v8" stroke="#39424d" stroke-width="8" fill="none"/>
    <rect x="42" y="58" width="44" height="36" rx="9" fill="#ffc93c" stroke="#8a5a00" stroke-width="5"/><circle cx="64" cy="73" r="5" fill="#8a5a00"/><rect x="62" y="74" width="4" height="10" rx="2" fill="#8a5a00"/></svg>`;
  // Знаки бонусов поверх фишки: ракета (стрелки) и бомба (искрящее кольцо)
  F.rocket = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><g fill="#fff" stroke="#2a1b4d" stroke-width="5" stroke-linejoin="round">
    <path d="M4 64L30 42v14h14v16H30v14Z"/><path d="M124 64L98 42v14H84v16h14v14Z"/></g></svg>`;
  F.bomb = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="56" fill="none" stroke="#2a1b4d" stroke-width="13"/><circle cx="64" cy="64" r="56" fill="none" stroke="#fff" stroke-width="7" stroke-dasharray="14 9.5" stroke-linecap="round"/>
    <path d="M100 10l5 12 12 5-12 5-5 12-5-12-12-5 12-5Z" fill="#ffdc2e" stroke="#2a1b4d" stroke-width="4" stroke-linejoin="round"/></svg>`;
  // Частицы и значки
  F.spark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M32 2l7 23 23 7-23 7-7 23-7-23-23-7 23-7Z" fill="#fff"/></svg>`;
  F.dot = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="d"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="32" cy="32" r="32" fill="url(#d)"/></svg>`;
  F.star = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><path d="M64 8l17 36 39 5-29 27 8 39-35-19-35 19 8-39L8 49l39-5Z" fill="#ffd23c" stroke="#a86a00" stroke-width="6" stroke-linejoin="round"/><path d="M64 22l10 24-28 6Z" fill="#fff" opacity=".55"/></svg>`;
  F.starOff = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><path d="M64 8l17 36 39 5-29 27 8 39-35-19-35 19 8-39L8 49l39-5Z" fill="#1c3d5c" stroke="#0f2740" stroke-width="6" stroke-linejoin="round" opacity=".7"/></svg>`;

  // Значки интерфейса
  const ico = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">${inner}</svg>`;
  F.heart = ico(`<defs><radialGradient id="hg" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="#ff9aa8"/><stop offset=".5" stop-color="#ff3b5c"/><stop offset="1" stop-color="#b3123a"/></radialGradient></defs><path d="M64 112C34 90 12 70 12 46c0-17 13-28 27-28 10 0 19 5 25 14 6-9 15-14 25-14 14 0 27 11 27 28 0 24-22 44-52 66Z" fill="url(#hg)" stroke="#7d0a26" stroke-width="6" stroke-linejoin="round"/><path d="M26 44c1-10 8-16 17-16-7 5-9 11-9 19-3 1-7-1-8-3Z" fill="#fff" opacity=".7"/>`);
  F.coin = ico(`<defs><radialGradient id="cg" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="#fff6b0"/><stop offset=".5" stop-color="#ffc91f"/><stop offset="1" stop-color="#d98a00"/></radialGradient></defs><circle cx="64" cy="64" r="52" fill="url(#cg)" stroke="#8a5200" stroke-width="6"/><circle cx="64" cy="64" r="38" fill="none" stroke="#c98200" stroke-width="5"/><path d="M64 40l7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2Z" fill="#fff3b0" stroke="#c98200" stroke-width="3" stroke-linejoin="round"/><path d="M26 50c3-12 12-20 24-22-9 7-13 14-14 24-4 1-8 0-10-2Z" fill="#fff" opacity=".6"/>`);
  F.hammer = ico(`<g transform="rotate(-35 64 64)"><rect x="57" y="44" width="14" height="76" rx="7" fill="#c98a44" stroke="#6b3d12" stroke-width="5"/><rect x="24" y="14" width="80" height="44" rx="12" fill="#ff5a6e" stroke="#8f0f24" stroke-width="6"/><rect x="24" y="28" width="80" height="12" fill="#ffd23c" stroke="#8f0f24" stroke-width="4"/><rect x="32" y="19" width="40" height="7" rx="3.5" fill="#fff" opacity=".5"/></g>`);
  F.cross = ico(`<g fill="#fff" stroke="#123a63" stroke-width="6" stroke-linejoin="round"><path d="M64 4L84 30H72v26h26V44l26 20-26 20V72H72v26h12l-20 26-20-26h12V72H30v12L4 64l26-20v12h26V30H44Z"/></g><circle cx="64" cy="64" r="12" fill="#ffd23c" stroke="#123a63" stroke-width="5"/>`);
  F.shuffle = ico(`<g fill="none" stroke="#123a63" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"><path d="M14 40h22c26 0 30 48 56 48h8M14 88h22c10 0 16-6 21-14M100 40h-8c-8 0-14 4-19 10"/></g><g fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"><path d="M14 40h22c26 0 30 48 56 48h8M14 88h22c10 0 16-6 21-14M100 40h-8c-8 0-14 4-19 10"/></g><g fill="#fff" stroke="#123a63" stroke-width="5" stroke-linejoin="round"><path d="M96 22l24 18-24 18Z"/><path d="M96 70l24 18-24 18Z"/></g>`);
  F.pause = ico(`<g fill="#fff" stroke="#123a63" stroke-width="6"><rect x="30" y="24" width="26" height="80" rx="10"/><rect x="72" y="24" width="26" height="80" rx="10"/></g>`);
  F.sound = ico(`<path d="M18 48h22l30-24v80L40 80H18Z" fill="#fff" stroke="#123a63" stroke-width="6" stroke-linejoin="round"/><path d="M86 44c10 10 10 30 0 40M98 30c18 18 18 50 0 68" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round"/>`);
  const nav = (inner) => ico(`<g fill="#fff" stroke="#123a63" stroke-width="7" stroke-linejoin="round" stroke-linecap="round">${inner}</g>`);
  F.navHome = nav(`<path d="M14 62L64 16l50 46"/><path d="M28 56v54h28V78h16v32h28V56L64 24Z"/>`);
  F.navMap = nav(`<path d="M12 28l34-12 36 12 34-12v84l-34 12-36-12-34 12Z"/><path d="M46 16v84M82 28v84" fill="none"/>`);
  F.navShop = nav(`<path d="M24 46h80l-8 66H32Z"/><path d="M44 52V38a20 20 0 0 1 40 0v14" fill="none"/>`);
  F.navTop = nav(`<path d="M38 14h52v30a26 26 0 0 1-52 0Z"/><path d="M38 22H16c0 20 8 30 24 32M90 22h22c0 20-8 30-24 32" fill="none"/><path d="M56 70h16v20H56Z"/><path d="M38 90h52v20H38Z"/>`);
  F.navSet = nav(`<path d="M54 10h20l4 16 10 6 16-6 10 18-12 12v12l12 12-10 18-16-6-10 6-4 16H54l-4-16-10-6-16 6-10-18 12-12V56L14 44l10-18 16 6 10-6Z"/><circle cx="64" cy="62" r="16" fill="#123a63"/>`);
  F.gift = ico(`<rect x="14" y="52" width="100" height="62" rx="10" fill="#ff5a6e" stroke="#8f0f24" stroke-width="6"/><rect x="8" y="36" width="112" height="26" rx="9" fill="#ff8a7a" stroke="#8f0f24" stroke-width="6"/><rect x="54" y="36" width="20" height="78" fill="#ffd23c" stroke="#8f0f24" stroke-width="5"/><path d="M64 36C50 10 22 14 30 30c4 8 20 6 34 6Zm0 0c14-26 42-22 34-6-4 8-20 6-34 6Z" fill="#ffd23c" stroke="#8f0f24" stroke-width="6" stroke-linejoin="round"/>`);
  F.check = ico(`<circle cx="64" cy="64" r="54" fill="#45c95a" stroke="#fff" stroke-width="8"/><path d="M36 66l20 20 38-42" stroke="#fff" stroke-width="14" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
  F.bombIco = ico(`<defs><radialGradient id="bg2" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#6f86b8"/><stop offset=".5" stop-color="#27365e"/><stop offset="1" stop-color="#101a36"/></radialGradient></defs><circle cx="58" cy="74" r="44" fill="url(#bg2)" stroke="#fff" stroke-width="6"/><path d="M84 40l12-14" stroke="#c98a44" stroke-width="9" stroke-linecap="round"/><path d="M104 8l4 10 10 4-10 4-4 10-4-10-10-4 10-4Z" fill="#ffd23c" stroke="#a86a00" stroke-width="3" stroke-linejoin="round"/><path d="M30 60c3-12 11-19 22-20-8 6-12 13-13 23-3 1-7-1-9-3Z" fill="#fff" opacity=".55"/>`);
  F.gem = ico(`<defs><linearGradient id="gm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b8f4ff"/><stop offset=".5" stop-color="#3dc0ff"/><stop offset="1" stop-color="#1b6fd6"/></linearGradient></defs><path d="M36 16h56l28 34-56 66L8 50Z" fill="url(#gm)" stroke="#123a63" stroke-width="6" stroke-linejoin="round"/><path d="M8 50h112M36 16l28 34 28-34M64 50v66" stroke="#fff" stroke-width="3" fill="none" opacity=".7"/><path d="M40 22h22L46 44H22Z" fill="#fff" opacity=".55"/>`);
  F.crown = ico(`<path d="M14 100L8 40l30 24 26-44 26 44 30-24-6 60Z" fill="#ffd23c" stroke="#a86a00" stroke-width="6" stroke-linejoin="round"/><rect x="14" y="96" width="100" height="16" rx="6" fill="#ffae1c" stroke="#a86a00" stroke-width="5"/><circle cx="64" cy="74" r="8" fill="#ff3b5c" stroke="#a86a00" stroke-width="3"/>`);
  F.flame = ico(`<path d="M64 8c8 22 34 34 34 66a34 34 0 0 1-68 0c0-16 8-24 14-34 4 10 8 14 12 14 2-14-2-30 8-46Z" fill="#ff6a1c" stroke="#8f2a00" stroke-width="6" stroke-linejoin="round"/><path d="M64 60c6 10 16 16 16 30a16 16 0 0 1-32 0c0-12 10-18 16-30Z" fill="#ffd23c"/>`);
  F.skull = ico(`<path d="M64 10c30 0 50 20 50 46 0 16-8 26-18 32v22H32V88C22 82 14 72 14 56c0-26 20-46 50-46Z" fill="#7a4bd6" stroke="#2a1b4d" stroke-width="6" stroke-linejoin="round"/><circle cx="44" cy="58" r="13" fill="#2a1b4d"/><circle cx="84" cy="58" r="13" fill="#2a1b4d"/><circle cx="47" cy="55" r="4" fill="#ff3b5c"/><circle cx="87" cy="55" r="4" fill="#ff3b5c"/><path d="M48 96v14M64 96v14M80 96v14" stroke="#2a1b4d" stroke-width="6"/><path d="M24 20l14 14M104 20L90 34" stroke="#2a1b4d" stroke-width="8" stroke-linecap="round"/>`);
  F.lockIco = ico(`<path d="M40 58V44a24 24 0 0 1 48 0v14" stroke="#5a7391" stroke-width="12" fill="none"/><rect x="26" y="56" width="76" height="58" rx="14" fill="#8fa5bd" stroke="#5a7391" stroke-width="6"/><circle cx="64" cy="82" r="8" fill="#5a7391"/>`);

  // Фон: небо, облака, холмы сада. Рисуется один раз под размер экрана.
  function background(w, h) {
    const hill = (y, c1, c2, amp, ph) => { let d = `M0 ${h}L0 ${y}`; for (let x = 0; x <= w; x += w / 8) d += ` Q${x + w / 16} ${y - amp * Math.sin(ph + x / w * 6.3)} ${x + w / 8} ${y}`; return `<path d="${d}L${w} ${h}Z" fill="${c1}"/><path d="${d}L${w} ${h}Z" fill="${c2}" opacity=".35" transform="translate(0 10)"/>`; };
    const cloud = (x, y, s, o) => `<g transform="translate(${x} ${y}) scale(${s})" fill="#fff" opacity="${o}"><ellipse cx="0" cy="0" rx="60" ry="22"/><ellipse cx="-28" cy="-14" rx="30" ry="22"/><ellipse cx="18" cy="-20" rx="36" ry="26"/></g>`;
    const tree = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-5" y="0" width="10" height="26" rx="4" fill="#7a4a22"/><circle cx="0" cy="-12" r="26" fill="#2fa84f"/><circle cx="-14" cy="-2" r="16" fill="#2a9a48"/><circle cx="14" cy="-4" r="17" fill="#37b85a"/><circle cx="-8" cy="-16" r="4" fill="#ff5a6e"/><circle cx="10" cy="-8" r="4" fill="#ffb02e"/><circle cx="2" cy="-26" r="4" fill="#ff5a6e"/></g>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b6fd6"/><stop offset=".45" stop-color="#58b6f5"/><stop offset=".72" stop-color="#bfeaff"/><stop offset="1" stop-color="#ffe9b8"/></linearGradient>
      <radialGradient id="sun" cx="78%" cy="16%" r="45%"><stop offset="0" stop-color="#fff7c2" stop-opacity=".95"/><stop offset="1" stop-color="#fff7c2" stop-opacity="0"/></radialGradient></defs>
      <rect width="${w}" height="${h}" fill="url(#sky)"/><rect width="${w}" height="${h}" fill="url(#sun)"/>
      ${cloud(w * .2, h * .12, 1.1, .9)}${cloud(w * .8, h * .22, .8, .75)}${cloud(w * .5, h * .05, .6, .6)}
      ${hill(h * .72, '#7fd18a', '#5cba6e', 26, 0)}${tree(w * .16, h * .7, .9)}${tree(w * .84, h * .69, 1.05)}
      ${hill(h * .82, '#4fb866', '#3a9c53', 20, 2)}${tree(w * .34, h * .8, 1.2)}${tree(w * .68, h * .81, 1.1)}
      ${hill(h * .92, '#2f9a4a', '#22803b', 16, 4)}</svg>`;
  }

  // SVG → холст нужного размера (чётко на любом экране)
  function raster(svg, px) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => { const c = document.createElement('canvas'); const ar = img.naturalHeight / img.naturalWidth || 1; c.width = px; c.height = Math.round(px * ar); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c); };
      img.onerror = rej;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }
  window.FB2Art = { svg: F, background, raster, colors: ['#ee1f3f', '#ff9416', '#9b3fe0', '#7fd62a', '#3d6ff0', '#ffdc2e'] };
})();
