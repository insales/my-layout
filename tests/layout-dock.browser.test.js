import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';

const require = createRequire(import.meta.url);
const origin = 'http://layout-dock.test';
const stateAttribute = 'data-ml-dock-state';
const publicVariables = [
  '--ml-dock-top-height',
  '--ml-dock-bottom-height',
  '--ml-dock-top-offset',
  '--ml-dock-bottom-offset',
];

let browser;
let css;
let script;

before(async () => {
  const { chromium } = require(process.env.MY_LAYOUT_PLAYWRIGHT_PATH || 'playwright');
  [css, script] = await Promise.all([
    readFile(new URL('../dist/styles/core-css.css', import.meta.url), 'utf8'),
    readFile(new URL('../dist/scripts/my-layout.js', import.meta.url), 'utf8'),
  ]);
  browser = await chromium.launch({ executablePath: process.env.MY_LAYOUT_CHROMIUM_PATH });
});

after(async () => {
  await browser?.close();
});

async function openPage(t, { markup = '', styles = '', setup, viewport = { width: 900, height: 720 } } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });

  if (setup) {
    await page.addInitScript(setup);
  }

  await page.route(`${origin}/**`, async (route) => {
    switch (new URL(route.request().url()).pathname) {
      case '/core-css.css':
        await route.fulfill({ contentType: 'text/css', body: css });
        break;
      case '/my-layout.js':
        await route.fulfill({ contentType: 'application/javascript', body: script });
        break;
      default:
        await route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <link rel="stylesheet" href="/core-css.css">
            <style id="fixture-styles">html { overflow-anchor: none; } ${styles}</style>
            <body>${markup}<script src="/my-layout.js"></script></body>`,
        });
    }
  });

  await page.goto(origin);
  await settle(page);
  return page;
}

async function settle(page) {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 4; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

async function scrollTo(page, y) {
  await page.evaluate((position) => window.scrollTo(0, position), y);
  await settle(page);
}

async function state(page, id) {
  return page.locator(`#${id}`).getAttribute(stateAttribute);
}

async function box(page, id) {
  return page.locator(`#${id}`).evaluate((node) => {
    const { top, right, bottom, left, width, height } = node.getBoundingClientRect();
    return { top, right, bottom, left, width, height };
  });
}

async function resizeFixtureRule(page, selectorText, height) {
  await page.evaluate(({ selectorText, height }) => {
    const sheet = document.getElementById('fixture-styles').sheet;
    const rule = Array.from(sheet.cssRules).find((rule) => rule.selectorText === selectorText);
    rule.style.height = height;
  }, { selectorText, height });
  await settle(page);
}

async function dockSizes(page) {
  return page.evaluate((variables) => {
    const styles = getComputedStyle(document.documentElement);
    return variables.map((variable) => Number.parseFloat(styles.getPropertyValue(variable)));
  }, publicVariables);
}

async function waitForOffset(page, side, expected) {
  await page.waitForFunction(({ side, expected }) => {
    const styles = getComputedStyle(document.documentElement);
    return Number.parseFloat(styles.getPropertyValue(`--ml-dock-${side}-offset`)) === expected;
  }, { side, expected });
}

function trackScrollListeners() {
  const addEventListener = EventTarget.prototype.addEventListener;
  const removeEventListener = EventTarget.prototype.removeEventListener;
  const scrollListeners = new Map();
  window.layoutDockScrollListeners = scrollListeners;

  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (type === 'scroll') {
      scrollListeners.set(listener, options);
    }
    return addEventListener.call(this, type, listener, options);
  };

  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    if (type === 'scroll') {
      scrollListeners.delete(listener);
    }
    return removeEventListener.call(this, type, listener, options);
  };
}

function scrollListeners(page) {
  return page.evaluate(() => Array.from(window.layoutDockScrollListeners.values()));
}

test('preserves geometry and focus while stacking grid, flex, and footer docks', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div id="preceding"></div>
      <div class="grid">
        <div id="main-dock" data-ml-dock="top">
          <div id="main-panel" data-ml-dock-content><input id="query"></div>
        </div>
      </div>
      <div id="gap"></div>
      <div class="flex">
        <div id="nav-dock" data-ml-dock="top">
          <nav id="nav-panel" data-ml-dock-content></nav>
        </div>
      </div>
      <div id="following"></div>
      <footer>
        <div id="payments-dock" data-ml-dock="bottom">
          <div id="payments-panel" data-ml-dock-content></div>
        </div>
        <div id="menu-dock" data-ml-dock="bottom">
          <div id="menu-panel" data-ml-dock-content></div>
        </div>
      </footer>`,
    styles: `
      [data-ml-dock] { --ml-dock-enabled: 1; }
      .grid { display: grid; grid-template-columns: 90px minmax(0, 60%); column-gap: 20px; margin-inline: 30px; }
      .grid > div { grid-column: 2; padding-inline: 8px; }
      .flex { display: flex; justify-content: center; }
      .flex > div { width: 75%; }
      #main-panel { height: 60px; padding: 8px; border: 2px solid; }
      #nav-panel { height: 35px; }
      #payments-panel { height: 40px; }
      #menu-panel { height: 50px; }
      #preceding { height: 180px; }
      #gap { height: 110px; }
      #following { height: 1500px; }
      footer { padding-bottom: 16px; }
    `,
  });

  const naturalMain = await box(page, 'main-panel');
  const naturalNav = await box(page, 'nav-panel');
  const naturalFollowing = await box(page, 'following');
  assert.equal(await state(page, 'main-dock'), null);
  assert.equal((await box(page, 'menu-panel')).bottom, 720);
  assert.equal((await box(page, 'payments-panel')).bottom, 670);
  assert.deepEqual(await dockSizes(page), [0, 90, 0, 90]);

  await page.evaluate(() => {
    const input = document.getElementById('query');
    input.value = 'catalog';
    input.focus({ preventScroll: true });
    window.layoutDockInput = input;
  });
  await scrollTo(page, 180);
  assert.equal(await state(page, 'main-dock'), 'docked');
  assert.equal(await state(page, 'nav-dock'), null);
  assert.equal((await box(page, 'main-panel')).top, 0);

  await scrollTo(page, 400);
  assert.equal(await state(page, 'nav-dock'), 'docked');
  assert.deepEqual(await box(page, 'main-panel'), { ...naturalMain, top: 0, bottom: 60 });
  assert.deepEqual(await box(page, 'nav-panel'), { ...naturalNav, top: 60, bottom: 95 });
  assert.equal((await box(page, 'following')).top, naturalFollowing.top - 400);
  assert.deepEqual(await dockSizes(page), [95, 90, 95, 90]);

  await resizeFixtureRule(page, '#main-panel', '82px');
  assert.equal((await box(page, 'nav-panel')).top, 82);
  assert.equal((await box(page, 'following')).top, naturalFollowing.top + 22 - 400);

  await page.setViewportSize({ width: 700, height: 720 });
  await settle(page);
  const resizedMain = await box(page, 'main-panel');
  assert.equal(resizedMain.left, naturalMain.left);
  assert.equal(resizedMain.width, naturalMain.width - 120);
  assert.equal((await box(page, 'nav-panel')).width, naturalNav.width - 150);

  await resizeFixtureRule(page, '#preceding', '500px');
  assert.equal(await state(page, 'main-dock'), null);
  assert.equal(await state(page, 'nav-dock'), null);
  assert.equal((await box(page, 'main-panel')).top, 100);

  await scrollTo(page, 10000);
  assert.equal(await state(page, 'payments-dock'), null);
  assert.equal(await state(page, 'menu-dock'), null);
  assert.deepEqual(await dockSizes(page), [117, 0, 117, 0]);

  await scrollTo(page, 0);
  assert.equal(await state(page, 'main-dock'), null);
  assert.equal(await state(page, 'menu-dock'), 'docked');
  assert.deepEqual(await page.locator('#query').evaluate((node) => ({
    sameNode: node === window.layoutDockInput,
    focused: node === document.activeElement,
    value: node.value,
  })), { sameNode: true, focused: true, value: 'catalog' });
});

test('reacts to editor mode, settings, visibility, moving, and replacement', async (t) => {
  const page = await openPage(t, {
    setup: () => {
      window.__inline_editor_enabled = true;
      window.addEventListener('DOMContentLoaded', () => {
        window.scrollTo(0, 900);
      });
    },
    markup: `
      <div id="zone" style="--merchant-setting: true">
        <div id="header" data-ml-dock="top">
          <div id="header-panel" data-ml-dock-content style="color: green"></div>
        </div>
      </div>
      <div id="hidden-zone" hidden></div>
      <div id="after-fold"></div>`,
    styles: `
      #zone, #hidden-zone { --ml-dock-enabled: var(--merchant-setting, 0); }
      #hidden-zone { --merchant-setting: 1; }
      #after-fold { height: 2200px; }
      [data-ml-dock-content] { min-height: 45px; }
      @media (max-width: 650px) {
        #zone { --ml-dock-enabled: var(--merchant-setting-mobile, 0); }
      }
    `,
  });
  const header = page.locator('#header');
  const panel = page.locator('#header-panel');
  assert.equal(await state(page, 'header'), 'suspended');
  assert.equal(await panel.evaluate((node) => getComputedStyle(node).position), 'static');
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 0]);
  assert.equal(await page.evaluate(() => window.scrollY), 900);

  await page.evaluate(() => document.documentElement.classList.add('editor-mobile-state', 'editor-mobile-only-view'));
  await settle(page);
  assert.equal(await state(page, 'header'), 'docked');
  assert.deepEqual(await dockSizes(page), [45, 0, 45, 0]);
  assert.equal((await box(page, 'header-panel')).top, 0);

  await page.evaluate(() => document.documentElement.classList.remove('editor-mobile-only-view'));
  await settle(page);
  assert.equal(await state(page, 'header'), 'suspended');
  assert.equal(await panel.evaluate((node) => getComputedStyle(node).position), 'static');
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 0]);

  await page.evaluate(() => document.documentElement.classList.add('editor-mobile-only-view'));
  await page.setViewportSize({ width: 620, height: 720 });
  await settle(page);
  assert.equal(await state(page, 'header'), null);

  await page.locator('#zone').evaluate((node) => {
    node.style.setProperty('--merchant-setting-mobile', '1');
    node.dispatchEvent(new CustomEvent('widget-css-change:editor', { bubbles: true }));
  });
  await settle(page);
  assert.equal(await state(page, 'header'), 'docked');

  await header.evaluate((node) => document.getElementById('hidden-zone').append(node));
  await settle(page);
  assert.equal(await state(page, 'header'), null);

  await page.locator('#hidden-zone').evaluate((node) => { node.hidden = false; });
  await settle(page);
  assert.equal(await state(page, 'header'), 'docked');

  await panel.evaluate((node) => {
    const replacement = document.createElement('div');
    replacement.id = 'replacement';
    replacement.setAttribute('data-ml-dock-content', '');
    replacement.style.height = '55px';
    window.detachedPanel = node;
    node.replaceWith(replacement);
  });
  await settle(page);
  assert.equal(await state(page, 'header'), 'docked');
  assert.equal((await box(page, 'replacement')).top, 0);
  assert.deepEqual(await dockSizes(page), [55, 0, 55, 0]);
  assert.equal(await page.evaluate(() => window.detachedPanel.style.cssText), 'color: green;');

  await header.evaluate((node) => {
    window.detachedHeader = node;
    node.remove();
  });
  await settle(page);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 0]);
  assert.deepEqual(await page.evaluate((attribute) => {
    const node = window.detachedHeader;
    return {
      state: node.getAttribute(attribute),
      wrapperStyle: node.style.cssText,
      contentStyle: node.firstElementChild.style.cssText,
    };
  }, stateAttribute), { state: null, wrapperStyle: '', contentStyle: 'height: 55px;' });

  await page.locator('#zone').evaluate((node) => node.append(window.detachedHeader));
  await settle(page);
  assert.equal(await state(page, 'header'), 'docked');
  assert.deepEqual(await dockSizes(page), [55, 0, 55, 0]);
});

test('shares panel offsets with sticky and fixed consumers without subscribing to scroll', async (t) => {
  const page = await openPage(t, {
    setup: trackScrollListeners,
    markup: `
      <div id="insales-panel">
        <div class="shop-insales-panel__content"></div>
        <button id="panel-toggle" type="button" aria-label="Toggle preview panel"></button>
      </div>
      <div id="header-zone"></div>
      <section id="section">
        <div id="gallery" data-ml-dock-offsets></div>
      </section>
      <div id="after-section"></div>`,
    styles: `
      #insales-panel { position: fixed; inset: 0 0 auto; height: 0; z-index: 1100; }
      .shop-insales-panel__content { height: 56px; transition: transform 500ms linear; }
      #insales-panel.collapsed .shop-insales-panel__content { transform: translateY(-100%); }
      #panel-toggle { position: fixed; top: 0; right: 0; width: 40px; height: 40px; }
      #header-zone { height: 32px; }
      #header { --ml-dock-enabled: 1; }
      #header-panel { height: 32px; }
      #gallery { position: sticky; top: calc(var(--ml-dock-top-offset) + 10px); height: 100px; }
      #section { height: 360px; }
      #after-section { height: 1400px; }
      #chat { position: fixed; bottom: calc(var(--ml-dock-bottom-offset) + 10px); right: 0; height: 40px; }
      @media (max-width: 600px) {
        #insales-panel { inset: auto 0 0; }
        .shop-insales-panel__content { transform: translateY(-100%); }
        #insales-panel.collapsed .shop-insales-panel__content { transform: none; }
        #panel-toggle { inset: auto 0 0 auto; }
        #gallery { display: none; }
      }
    `,
  });

  assert.deepEqual(await dockSizes(page), [0, 0, 56, 0]);
  assert.deepEqual(await scrollListeners(page), []);
  await scrollTo(page, 100);
  assert.equal((await box(page, 'gallery')).top, 66);

  const insalesPanel = page.locator('#insales-panel');
  await insalesPanel.evaluate((node) => node.classList.add('collapsed'));
  await page.waitForFunction(() => {
    const offset = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ml-dock-top-offset'));
    return offset > 2 && offset < 54;
  });
  await waitForOffset(page, 'top', 0);
  assert.equal((await box(page, 'gallery')).top, 10);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 0]);

  await insalesPanel.evaluate((node) => node.classList.remove('collapsed'));
  await waitForOffset(page, 'top', 56);
  assert.equal((await box(page, 'gallery')).top, 66);
  await scrollTo(page, 500);
  assert.ok((await box(page, 'gallery')).top < 0);
  await scrollTo(page, 100);

  await page.locator('#header-zone').evaluate((node) => {
    node.innerHTML = '<div id="header" data-ml-dock="top"><div id="header-panel" data-ml-dock-content></div></div>';
  });
  await settle(page);
  assert.equal(await state(page, 'header'), 'docked');
  assert.equal((await box(page, 'header-panel')).top, 56);
  assert.equal((await box(page, 'gallery')).top, 98);
  assert.deepEqual(await dockSizes(page), [32, 0, 88, 0]);
  const [listener, ...otherListeners] = await scrollListeners(page);
  assert.equal(listener?.passive, true);
  assert.deepEqual(otherListeners, []);

  await page.locator('#header').evaluate((node) => node.remove());
  await settle(page);
  assert.equal((await box(page, 'gallery')).top, 66);
  assert.deepEqual(await dockSizes(page), [0, 0, 56, 0]);
  assert.deepEqual(await scrollListeners(page), []);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('body').evaluate((node) => {
    node.insertAdjacentHTML('beforeend', '<button id="chat" data-ml-dock-offsets>Chat</button>');
  });
  await waitForOffset(page, 'bottom', 56);
  assert.equal((await box(page, 'chat')).bottom, 778);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 56]);

  await page.locator('#gallery').evaluate((node) => node.remove());
  await settle(page);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 56]);
  assert.deepEqual(await scrollListeners(page), []);

  await insalesPanel.evaluate((node) => node.classList.add('collapsed'));
  await waitForOffset(page, 'bottom', 0);
  assert.equal((await box(page, 'chat')).bottom, 834);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 0]);

  await insalesPanel.evaluate((node) => node.classList.remove('collapsed'));
  await waitForOffset(page, 'bottom', 56);
  assert.equal((await box(page, 'chat')).bottom, 778);
  await page.locator('#chat').evaluate((node) => node.removeAttribute('data-ml-dock-offsets'));
  await settle(page);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 0]);
  assert.deepEqual(await scrollListeners(page), []);

  await page.locator('#chat').evaluate((node) => {
    const replacement = node.cloneNode(true);
    replacement.setAttribute('data-ml-dock-offsets', '');
    node.replaceWith(replacement);
  });
  await settle(page);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 56]);
  assert.deepEqual(await scrollListeners(page), []);
});

test('respects occupied legacy boundaries and ignores nested and foreign pairs', async (t) => {
  const page = await openPage(t, {
    setup: trackScrollListeners,
    markup: `
      <div id="insales-panel"><div class="shop-insales-panel__content"></div></div>
      <div id="legacy-top" data-fixed-panels="top"><div class="layout" style="height: 40px"></div></div>
      <div id="legacy-bottom" data-fixed-panels="bottom">
        <div class="layout" style="height: 65px">
          <div id="nested" data-ml-dock="bottom"><div data-ml-dock-content></div></div>
        </div>
      </div>
      <div id="foreign" data-dock="top"><div id="foreign-panel" data-dock-content></div></div>
      <div id="invalid" data-ml-dock="TOP"><div data-ml-dock-content></div></div>
      <div id="indirect" data-ml-dock="top"><div><div data-ml-dock-content></div></div></div>
      <div id="fixed-ancestor">
        <div id="unsupported" data-ml-dock="top"><div data-ml-dock-content></div></div>
      </div>
      <div id="dock-zone"></div>
      <div id="spacer"></div>
      <div id="bottom-dock" data-ml-dock="bottom"><div id="bottom-panel" data-ml-dock-content></div></div>`,
    styles: `
      #insales-panel { position: fixed; inset: 0 0 auto; height: 0; }
      .shop-insales-panel__content { height: 56px; }
      #legacy-top { top: 24px; }
      #legacy-bottom { bottom: 17px; }
      #fixed-ancestor { transform: translateX(10px); }
      [data-ml-dock], [data-dock] { --ml-dock-enabled: 1; }
      [data-ml-dock-content], [data-dock-content] { min-height: 30px; }
      #spacer { height: 1500px; }
    `,
  });

  assert.equal((await box(page, 'bottom-panel')).bottom, 638);
  assert.deepEqual(await dockSizes(page), [0, 30, 64, 112]);
  assert.equal(await state(page, 'nested'), null);
  assert.equal(await state(page, 'foreign'), null);

  await page.locator('#dock-zone').evaluate((node) => {
    node.innerHTML = `
      <div id="foreign-late" data-dock="top"><div id="foreign-panel-late" data-ml-dock-content></div></div>
      <div id="new-top" data-ml-dock="top"><div id="new-panel" data-ml-dock-content></div></div>`;
  });
  await scrollTo(page, 500);
  assert.equal(await state(page, 'foreign'), null);
  assert.equal(await state(page, 'foreign-late'), null);
  assert.equal(await state(page, 'invalid'), null);
  assert.equal(await state(page, 'indirect'), null);
  assert.equal(await state(page, 'unsupported'), null);
  assert.equal(await state(page, 'new-top'), 'docked');
  assert.equal((await box(page, 'new-panel')).top, 64);
  assert.deepEqual(await dockSizes(page), [30, 30, 94, 112]);
  assert.deepEqual(await page.locator('body').evaluate((node) => {
    const styles = getComputedStyle(node);
    return [styles.paddingTop, styles.paddingBottom];
  }), ['40px', '65px']);

  await page.locator('#legacy-top').evaluate((node) => { node.style.visibility = 'hidden'; });
  await settle(page);
  assert.equal((await box(page, 'new-panel')).top, 56);

  await page.locator('#legacy-bottom').evaluate((node) => { node.style.bottom = '-100px'; });
  await settle(page);
  assert.equal((await box(page, 'bottom-panel')).bottom, 720);
  assert.deepEqual(await dockSizes(page), [30, 30, 86, 30]);

  await page.locator('#legacy-bottom').evaluate((node) => {
    node.replaceChildren();
    node.style.bottom = '0';
    node.style.minHeight = '100px';
  });
  await settle(page);
  assert.equal((await box(page, 'bottom-panel')).bottom, 720);
});

test('leaves an empty document without a scroll subscription', async (t) => {
  const page = await openPage(t, { setup: trackScrollListeners });
  assert.deepEqual(await scrollListeners(page), []);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 0]);
});

test('preserves content-box geometry when a scroll container moves the dock', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div id="scroller">
        <div class="spacer"></div>
        <div id="dock" data-ml-dock="top"><div id="panel" data-ml-dock-content></div></div>
        <div id="transformed" data-ml-dock="top"><div data-ml-dock-content></div></div>
        <div class="spacer"></div>
      </div>`,
    styles: `
      #scroller { width: 400px; height: 330px; overflow: auto; }
      .spacer { height: 500px; }
      [data-ml-dock] { --ml-dock-enabled: 1; }
      #panel { position: relative; box-sizing: content-box; width: 210px; height: 40px; padding: 5%; border: 2px solid; }
      #transformed > div { height: 25px; transform: scale(1.2); }
    `,
  });
  const { left, width, height } = await box(page, 'panel');
  const reserve = (await box(page, 'dock')).height;
  assert.equal(await state(page, 'dock'), null);

  await page.locator('#scroller').evaluate((node) => { node.scrollTop = 570; });
  await settle(page);
  assert.equal(await state(page, 'dock'), 'docked');
  assert.equal(await state(page, 'transformed'), null);
  assert.deepEqual(await box(page, 'panel'), {
    top: 0, right: left + width, bottom: height, left, width, height,
  });
  assert.equal((await box(page, 'dock')).height, reserve);
  assert.deepEqual(await dockSizes(page), [height, 0, height, 0]);

  await page.locator('#scroller').evaluate((node) => { node.scrollTop = 0; });
  await settle(page);
  assert.equal(await state(page, 'dock'), null);
  assert.equal(await page.locator('#dock').getAttribute('style'), null);
});

test('uses CSS stacking order and keeps widget controls and external overlays clickable', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div id="header" data-ml-dock="top">
        <div data-ml-dock-content>
          <button id="menu-trigger" type="button">Catalog</button>
          <button id="search-trigger" type="button">Search</button>
          <button id="menu-popup" class="popup" hidden>Menu item</button>
          <button id="search-popup" class="popup" hidden>Search result</button>
        </div>
      </div>
      <div id="nav" data-ml-dock="top">
        <div data-ml-dock-content><button id="nav-item">Navigation</button></div>
      </div>
      <div id="spacer"></div>
      <aside id="drawer" class="overlay" hidden><button id="drawer-item">Drawer item</button></aside>
      <div id="cart" class="overlay" hidden><button id="cart-item">Cart item</button></div>
      <div id="modal" class="overlay" role="dialog" hidden><button id="modal-item">Modal action</button></div>`,
    styles: `
      [data-ml-dock] { --ml-dock-enabled: 1; }
      [data-ml-dock-content] { height: 40px; }
      .popup { position: absolute; z-index: 9999; inset: 40px auto auto 0; }
      #nav-item, .popup { width: 160px; height: 40px; }
      #spacer { height: 1500px; }
      .overlay { position: fixed; inset: 40px auto auto 0; z-index: var(--zindex-overlay, 1030); }
      .overlay > button { width: 160px; height: 40px; }
      #modal { z-index: var(--zindex-modal, 1040); }
    `,
  });
  await scrollTo(page, 300);
  assert.equal(await state(page, 'header'), 'docked');
  assert.equal(await state(page, 'nav'), 'docked');

  await page.evaluate(() => {
    document.getElementById('menu-trigger').onclick = () => {
      document.getElementById('menu-popup').hidden = false;
      document.getElementById('search-popup').hidden = true;
    };
    document.getElementById('search-trigger').onclick = () => {
      document.getElementById('menu-popup').hidden = true;
      document.getElementById('search-popup').hidden = false;
    };
    for (const id of ['menu-popup', 'search-popup', 'drawer-item', 'cart-item', 'modal-item']) {
      document.getElementById(id).onclick = () => { window.clickedDockLayer = id; };
    }
  });

  await page.locator('#menu-trigger').click();
  assert.equal(await page.evaluate(() => document.elementFromPoint(10, 55).id), 'nav-item');

  await page.locator('#header').evaluate((node) => node.style.setProperty('--ml-dock-z-index', '1021'));
  await settle(page);
  assert.equal(await page.evaluate(() => document.elementFromPoint(10, 55).id), 'menu-popup');
  await page.mouse.click(10, 55);
  assert.equal(await page.evaluate(() => window.clickedDockLayer), 'menu-popup');

  await page.locator('#search-trigger').click();
  assert.equal(await page.evaluate(() => document.elementFromPoint(10, 55).id), 'search-popup');
  await page.mouse.click(10, 55);
  assert.equal(await page.evaluate(() => window.clickedDockLayer), 'search-popup');

  for (const layer of ['drawer', 'cart', 'modal']) {
    await page.locator(`#${layer}`).evaluate((node) => { node.hidden = false; });
    assert.equal(await page.evaluate(() => document.elementFromPoint(10, 55).id), `${layer}-item`);
    await page.mouse.click(10, 55);
    assert.equal(await page.evaluate(() => window.clickedDockLayer), `${layer}-item`);
    await page.locator(`#${layer}`).evaluate((node) => { node.hidden = true; });
  }
});

test('keeps stable docks in place during unrelated ARIA changes and height-only resize', async (t) => {
  const docks = Array.from({ length: 12 }, (_, index) =>
    `<div id="dock-${index}" data-ml-dock="top"><div id="panel-${index}" data-ml-dock-content></div></div>`);
  const page = await openPage(t, {
    markup: `${docks.join('')}<div id="progress" role="progressbar"></div><div class="space"></div>`,
    styles: `
      [data-ml-dock] { --ml-dock-enabled: 1; }
      [data-ml-dock-content] { box-sizing: content-box; height: 20px; }
      .space { height: 1800px; }
      @media (max-height: 700px) {
        #panel-0 { padding-block: 5px; }
        #dock-11 { --ml-dock-enabled: 0; }
      }
    `,
  });
  await scrollTo(page, 400);
  assert.deepEqual(await dockSizes(page), [240, 0, 240, 0]);

  await page.evaluate(() => {
    window.dockChanges = [];
    new MutationObserver((records) => {
      for (const record of records) {
        window.dockChanges.push([record.target.id, record.attributeName]);
      }
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-ml-dock-state', 'data-ml-dock-measuring'],
      subtree: true,
    });
  });
  for (let index = 0; index < 15; index += 1) {
    await page.locator('#progress').evaluate((progress, value) => progress.setAttribute('aria-valuenow', value), index);
    await settle(page);
    await page.setViewportSize({ width: 900, height: 721 + index });
    await settle(page);
  }

  assert.deepEqual(await page.evaluate(() => window.dockChanges), []);
  assert.deepEqual(await dockSizes(page), [240, 0, 240, 0]);

  await page.setViewportSize({ width: 900, height: 690 });
  await settle(page);
  assert.equal((await box(page, 'panel-0')).height, 30);
  assert.equal(await state(page, 'dock-11'), null);
  assert.deepEqual(await dockSizes(page), [230, 0, 230, 0]);
  assert.deepEqual(await page.evaluate(() => window.dockChanges.filter(([, name]) => name === 'data-ml-dock-state')), [
    ['dock-11', 'data-ml-dock-state'],
  ]);

  await page.setViewportSize({ width: 900, height: 720 });
  await settle(page);
  assert.equal((await box(page, 'panel-0')).height, 20);
  assert.equal(await state(page, 'dock-11'), 'docked');
  assert.deepEqual(await dockSizes(page), [240, 0, 240, 0]);
});

test('updates a disabled dock through a container query without a window resize', async (t) => {
  const page = await openPage(t, {
    markup: `
      <section id="container">
        <div id="dock" data-ml-dock="top"><div data-ml-dock-content></div></div>
      </section>
      <div class="space"></div>`,
    styles: `
      #container { container-type: inline-size; width: 300px; }
      #dock { width: 215px; }
      [data-ml-dock-content] { height: 20px; }
      .space { height: 1800px; }
      @container (min-width: 500px) { #dock { --ml-dock-enabled: 1; } }
    `,
  });
  await scrollTo(page, 400);
  assert.equal(await state(page, 'dock'), null);

  await page.evaluate(() => {
    window.unexpectedChanges = [];
    window.addEventListener('resize', () => window.unexpectedChanges.push('resize'));
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type !== 'attributes' || !['data-ml-dock-state', 'data-ml-dock-measuring', 'style'].includes(record.attributeName)) {
          window.unexpectedChanges.push(record.type);
        }
      }
    }).observe(document.documentElement, { attributes: true, childList: true, subtree: true });
  });

  for (const [width, expectedState, height] of [['600px', 'docked', 20], ['300px', null, 0]]) {
    await page.evaluate((value) => {
      const sheet = document.getElementById('fixture-styles').sheet;
      const rule = [...sheet.cssRules].find((item) => item.selectorText === '#container');
      rule.style.width = value;
    }, width);
    await settle(page);

    assert.equal(await state(page, 'dock'), expectedState);
    assert.equal((await box(page, 'dock')).width, 215);
    assert.deepEqual(await dockSizes(page), [height, 0, height, 0]);
  }
  assert.deepEqual(await page.evaluate(() => window.unexpectedChanges), []);
});

test('ignores transparent ancestors of docks and platform panels without checkVisibility', async (t) => {
  const page = await openPage(t, {
    setup: () => { Element.prototype.checkVisibility = undefined; },
    markup: `
      <div id="insales-panel"><div class="shop-insales-panel__content"></div></div>
      <div id="first-parent">
        <div id="first" data-ml-dock="top"><div data-ml-dock-content></div></div>
      </div>
      <div id="second" data-ml-dock="top"><div id="second-panel" data-ml-dock-content></div></div>
      <div class="space"></div>`,
    styles: `
      .shop-insales-panel__content { position: fixed; inset: 0 0 auto; height: 24px; }
      [data-ml-dock] { --ml-dock-enabled: 1; }
      [data-ml-dock-content] { height: 20px; }
      .space { height: 1800px; }
    `,
  });
  await scrollTo(page, 300);
  assert.deepEqual(await dockSizes(page), [40, 0, 64, 0]);
  assert.equal((await box(page, 'second-panel')).top, 44);

  for (const id of ['first', 'first-parent', 'insales-panel']) {
    const isPlatformPanel = id === 'insales-panel';
    const target = page.locator(`#${id}`);
    await target.evaluate((node) => { node.style.opacity = '0'; });
    await settle(page);
    assert.equal(await state(page, 'first'), isPlatformPanel ? 'docked' : null);
    assert.equal((await box(page, 'second-panel')).top, isPlatformPanel ? 20 : 24);
    assert.deepEqual(await dockSizes(page), isPlatformPanel ? [40, 0, 40, 0] : [20, 0, 44, 0]);

    await target.evaluate((node) => { node.style.opacity = ''; });
    await settle(page);
    assert.equal(await state(page, 'first'), 'docked');
    assert.equal((await box(page, 'second-panel')).top, 44);
    assert.deepEqual(await dockSizes(page), [40, 0, 64, 0]);
  }
});

test('remeasures viewport-relative padding while keeping the dock state', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div id="dock" data-ml-dock="top"><div id="panel" data-ml-dock-content></div></div>
      <div class="space"></div>`,
    styles: `
      :root { --fixture-padding: 1vh; }
      #dock { --ml-dock-enabled: 1; }
      #panel { box-sizing: content-box; height: 20px; padding-block: var(--fixture-padding); }
      .space { height: 1800px; }
    `,
  });
  await scrollTo(page, 400);
  const initialHeight = (await box(page, 'panel')).height;
  assert.equal(await state(page, 'dock'), 'docked');
  assert.ok(Math.abs(initialHeight - 34.4) < 0.05);

  await page.setViewportSize({ width: 900, height: 820 });
  await settle(page);
  assert.equal(await state(page, 'dock'), 'docked');
  assert.ok(Math.abs((await box(page, 'panel')).height - initialHeight - 2) < 0.05);
});
