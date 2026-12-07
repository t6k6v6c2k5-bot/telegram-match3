/* =====================================================================
   FRUIT BLITZ — СЮЖЕТНАЯ КАМПАНИЯ
   Один регион = одна глава (10 уровней). Последний уровень главы — бой с боссом.
   Диалоги показываются один раз: на входе в главу (intro) и после победы над боссом (outro).
   ===================================================================== */
(function (root) {
  'use strict';
  const REGIONS = [
    {
      hero: '🧑‍🌾', heroName: 'Фермер Гоша',
      boss: '🐛', bossName: 'Червь Гниль',
      intro: [
        'Привет, путник! Я Гоша, хранитель Клубничной Долины.',
        'Из Королевского Сада пропал Золотой Нектар — тот самый, что оживляет все фрукты.',
        'Следы ведут через всю страну. Поможешь мне его найти?'
      ],
      bossIntro: 'Червь Гниль грызёт нашу долину! Собери фрукты быстрее, чем он их испортит.',
      outro: [
        'Ты победил Червя Гниль! Долина снова цветёт.',
        'Он обронил карту: следы Нектара ведут на Цитрусовый Остров.'
      ]
    },
    {
      hero: '🧜‍♀️', heroName: 'Русалка Апельсина',
      boss: '🦀', bossName: 'Краб-Кислинка',
      intro: [
        'Добро пожаловать на Цитрусовый Остров! Здесь всё кисло-сладкое.',
        'Краб-Кислинка стащил осколок Нектара и закопался у берега.',
        'Освободи наши фрукты — и осколок твой.'
      ],
      bossIntro: 'Краб-Кислинка крепко держит осколок. Разбей его панцирь из ящиков!',
      outro: [
        'Осколок у тебя! Он тёплый и пахнет мандарином.',
        'В Виноградных Холмах слышали о втором осколке…'
      ]
    },
    {
      hero: '🧙‍♂️', heroName: 'Мудрый Виноградарь',
      boss: '🦇', bossName: 'Король Летучих Мышей',
      intro: [
        'Холмы давно не знали гостей. Рад тебя видеть.',
        'Лоза засохла с тех пор, как в пещере поселился Король Летучих Мышей.',
        'Говорят, он охраняет осколок Нектара.'
      ],
      bossIntro: 'Король Летучих Мышей прячется в темноте. Не дай ему сбить тебя с толку!',
      outro: [
        'Лоза снова зеленеет! Ты спас урожай.',
        'Два осколка найдены. Третий — в джунглях Тропического Рая.'
      ]
    },
    {
      hero: '🦜', heroName: 'Попугай Кеша',
      boss: '🐒', bossName: 'Обезьяна-Воровка',
      intro: [
        'Кра! Гость в Тропиках! Я Кеша, гид по джунглям.',
        'Обезьяна-Воровка утащила всё: бананы, ананасы и твой осколок.',
        'Придётся её догнать!'
      ],
      bossIntro: 'Обезьяна ловко прыгает по лианам. Следи за каждым ходом!',
      outro: [
        'Воровка сдалась и вернула добычу.',
        'Кра! Осколок рядом с ягодами. В Ягодный Лес, скорее!'
      ]
    },
    {
      hero: '🦊', heroName: 'Лисичка Брусника',
      boss: '🐺', bossName: 'Волк-Морозник',
      intro: [
        'В Ягодном Лесу стало холодно, посмотри, всё в инее.',
        'Волк-Морозник заморозил весь лес и держит в лапах осколок.',
        'Растопи лёд — и лес оживёт.'
      ],
      bossIntro: 'Волк-Морозник сковал лес льдом. Разбей его, клетка за клеткой!',
      outro: [
        'Лёд тает, ягоды краснеют! Лес снова наш.',
        'Остался один осколок — в Сладком Королевстве.'
      ]
    },
    {
      hero: '👸', heroName: 'Принцесса Мармеладка',
      boss: '🍬', bossName: 'Карамельный Дракон',
      intro: [
        'Добро пожаловать в Сладкое Королевство! Угощайся.',
        'Но будь осторожен: Карамельный Дракон проснулся и никого не пускает во дворец.',
        'Последний осколок спрятан у него в сокровищнице.'
      ],
      bossIntro: 'Дракон выдыхает сахарную пыль. Это самый сладкий и самый хитрый бой!',
      outro: [
        'Дракон побеждён, дворец открыт!',
        'Три осколка Нектара сияют вместе, но один свет указывает в небо. Нужна ракета в космос!'
      ]
    },
    {
      hero: '👨‍🚀', heroName: 'Астронавт Фрукт',
      boss: '👾', bossName: 'Чёрная Дыра',
      intro: [
        'Приём! Это Космический Блитц, последний рубеж.',
        'Чёрная Дыра затягивает фрукты и сам Нектар.',
        'Если победишь её — Королевский Сад будет спасён навсегда!'
      ],
      bossIntro: 'Чёрная Дыра затягивает всё вокруг. Держись, финальный бой!',
      outro: [
        'Чёрная Дыра схлопнулась, Золотой Нектар вернулся в Сад!',
        'Ты настоящий Хранитель Фруктов. Но говорят, это ещё не конец…'
      ]
    }
  ];

  // Переводы: поля, которых нет в локали, берутся из русского варианта
  const EN = [
   {
    "heroName": "Farmer Gosha",
    "bossName": "Rot the Worm",
    "intro": [
     "Hello, traveller! I'm Gosha, keeper of Strawberry Valley.",
     "The Golden Nectar has vanished from the Royal Garden — the one that brings every fruit to life.",
     "Its trail runs across the whole land. Will you help me find it?"
    ],
    "bossIntro": "Rot the Worm is gnawing at our valley! Collect the fruit before he spoils it.",
    "outro": [
     "You beat Rot the Worm! The valley is in bloom again.",
     "He dropped a map: the Nectar's trail leads to Citrus Island."
    ]
   },
   {
    "heroName": "Orangina the Mermaid",
    "bossName": "Sour Crab",
    "intro": [
     "Welcome to Citrus Island! Everything here is sweet and sour.",
     "Sour Crab stole a shard of the Nectar and dug in by the shore.",
     "Free our fruit and the shard is yours."
    ],
    "bossIntro": "Sour Crab is holding the shard tight. Smash his shell of crates!",
    "outro": [
     "The shard is yours! It is warm and smells of tangerine.",
     "They say there is a second shard in the Grape Hills…"
    ]
   },
   {
    "heroName": "The Wise Winemaker",
    "bossName": "King of Bats",
    "intro": [
     "The hills have not seen guests for a long time. Glad you came.",
     "The vine withered when the King of Bats moved into the cave.",
     "They say he guards a shard of the Nectar."
    ],
    "bossIntro": "The King of Bats hides in the dark. Don't let him throw you off!",
    "outro": [
     "The vine is green again! You saved the harvest.",
     "Two shards found. The third is in the jungle of Tropical Paradise."
    ]
   },
   {
    "heroName": "Kesha the Parrot",
    "bossName": "Thieving Monkey",
    "intro": [
     "Squawk! A guest in the Tropics! I'm Kesha, your jungle guide.",
     "The Thieving Monkey took everything: bananas, pineapples and your shard.",
     "We'll have to catch her!"
    ],
    "bossIntro": "The Monkey leaps from vine to vine. Watch every move!",
    "outro": [
     "The thief gave up and returned the loot.",
     "Squawk! The next shard is among the berries. To Berry Forest, quick!"
    ]
   },
   {
    "heroName": "Lingon the Fox",
    "bossName": "Frost Wolf",
    "intro": [
     "It got cold in Berry Forest — look, frost everywhere.",
     "Frost Wolf froze the whole forest and holds a shard in his paws.",
     "Melt the ice and the forest will come alive."
    ],
    "bossIntro": "Frost Wolf bound the forest in ice. Break it, cell by cell!",
    "outro": [
     "The ice is melting, the berries are red again! The forest is ours.",
     "One shard left — in the Sweet Kingdom."
    ]
   },
   {
    "heroName": "Princess Marmalade",
    "bossName": "Caramel Dragon",
    "intro": [
     "Welcome to the Sweet Kingdom! Help yourself.",
     "But be careful: the Caramel Dragon woke up and lets no one into the palace.",
     "The last shard is hidden in his treasury."
    ],
    "bossIntro": "The Dragon breathes sugar dust. The sweetest and trickiest fight!",
    "outro": [
     "The Dragon is defeated, the palace is open!",
     "Three shards shine together, but one beam points to the sky. We need a rocket!"
    ]
   },
   {
    "heroName": "Astronaut Fruit",
    "bossName": "Black Hole",
    "intro": [
     "Come in! This is Space Blitz, the final frontier.",
     "The Black Hole is pulling in the fruit and the Nectar itself.",
     "Defeat it and the Royal Garden is saved for good!"
    ],
    "bossIntro": "The Black Hole pulls everything in. Hold on, the final fight!",
    "outro": [
     "The Black Hole collapsed, the Golden Nectar is back in the Garden!",
     "You are a true Keeper of Fruit. But they say this is not the end…"
    ]
   }
  ];
  function region(chapterIndex, lang) {
    const i = chapterIndex % REGIONS.length;
    return lang === 'en' ? Object.assign({}, REGIONS[i], EN[i]) : REGIONS[i];
  }

  root.FBCampaign = { REGIONS, region };
}(typeof self !== 'undefined' ? self : this));
