const routes = [
  { id: 'city', title: 'Городской круг', distance: '18 км', image: 'photo-2.jpg', alt: 'Городской велосипед с корзиной' },
  { id: 'country', title: 'За город', distance: '45 км', image: 'photo-1.jpg', alt: 'Велосипед на просёлочной дороге' },
  { id: 'mountains', title: 'В горы', distance: '62 км', image: 'photo-3.jpg', alt: 'Велосипеды на фоне гор' },
];

const routeCards = routes.map((route) => `<article class="ride-card" id="${route.id}">
  <img src="../static/${route.image}" alt="${route.alt}">
  <h3>${route.title} · ${route.distance}</h3>
</article>`).join('\n');

const panelCSS = `.ride-panel {
  background: var(--demo-surface);
  color: var(--demo-ink);
  padding: 12px 16px;
  border: 1px solid var(--demo-border);
}
.ride-card { margin: 24px 0; }
.ride-card img { display: block; width: 100%; height: clamp(200px, 42vw, 360px); object-fit: cover; }
.ride-card h3 { margin: 10px 0; }`;

export const dockStack = {
  id: 'dock-stack', title: 'Два уровня закрепления', label: 'Шапка и навигация', subtitle: 'Верхний стек', number: '07',
  description: 'Прокрутите маршруты внутри примера. Сначала закрепится шапка клуба, затем под ней появится навигация.',
  tags: ['data-ml-dock="top"', 'data-ml-dock-content'],
  tip: 'Прокрутите обратно к началу или выключите закрепление в настройках. Для работы примера подключите аддон Layout Dock (layout-dock.css и layout-dock.js).',
  settings: { dockEnabled: true },
  content: `<div data-ml-dock="top">
  <header class="ride-panel" data-ml-dock-content><strong>Велоклуб</strong></header>
</div>
<h2 class="ride-title">Маршруты выходного дня</h2>
<div data-ml-dock="top">
  <nav class="ride-panel ride-links" data-ml-dock-content aria-label="Маршруты">
${routes.map((route) => `    <a href="#${route.id}">${route.title}</a>`).join('\n')}
  </nav>
</div>
${routeCards}`,
  css: `${panelCSS}
.demo .ride-title { margin: 36px 0; }
.ride-links { display: flex; flex-wrap: wrap; gap: 8px 18px; }
.ride-card { scroll-margin-top: calc(var(--ml-dock-top-offset) + 12px); }`,
};

export const dockOffsets = {
  id: 'dock-offsets', title: 'Нижняя панель и свободный край', label: 'Панель и отступ', subtitle: 'Нижний стек и кнопка', number: '08',
  description: 'Раскройте «Условия проката». Ссылка «К началу» поднимется вместе с верхней границей панели.',
  tags: ['data-ml-dock="bottom"', 'data-ml-dock-offsets', '--ml-dock-bottom-offset'],
  tip: 'Долистайте до конца, чтобы панель вернулась в поток. Ссылка использует опубликованный отступ и остаётся у свободного края окна. Для примера нужен аддон Layout Dock (layout-dock.css и layout-dock.js).',
  settings: { dockEnabled: true },
  content: `<h2 id="ride-start">Прокат на выходные</h2>
${routeCards}
<div data-ml-dock="bottom">
  <details class="ride-panel ride-rental" data-ml-dock-content>
    <summary>Условия проката</summary>
    <p>Шлем, замок и набор для ремонта входят в стоимость. Вернуть велосипед можно до 20:00.</p>
  </details>
</div>
<a class="ride-back button button_size-s" href="#ride-start" data-ml-dock-offsets>↑ К началу</a>`,
  css: `${panelCSS}
.ride-rental summary { cursor: pointer; font-weight: 600; }
.demo .ride-rental p { margin: 12px 0 0; }
.ride-back { position: fixed; right: 16px; bottom: calc(var(--ml-dock-bottom-offset, 0px) + 12px); }`,
};

export const dockLayout = {
  id: 'dock-layout', title: 'Закрепление всего виджета', label: 'Виджет целиком', subtitle: 'Настройка InSales', number: '09',
  description: 'Прокрутите маршруты. Вверху останется вся панель навигации с фоном и отступами.',
  tags: ['.layout', '--ml-dock-layout'],
  tip: 'Выключите закрепление в настройках и прокрутите ещё раз. В теме InSales поле ml-dock-layout передаёт значение обёртке виджета.',
  settings: { dockEnabled: true, top: 16, bottom: 16, mobileTop: 12, mobileBottom: 12 },
  content: `<nav class="ride-links" aria-label="Маршруты">
  <strong>Велоклуб</strong>
${routes.map((route) => `  <a href="#${route.id}">${route.title}</a>`).join('\n')}
</nav>`,
  afterContent: `<section class="ride-routes">${routeCards}</section>`,
  css: `${panelCSS}
.ride-links { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; }
.ride-routes { padding-inline: 16px; }
.ride-card { scroll-margin-top: calc(var(--ml-dock-top-offset, 0px) + 12px); }`,
};
