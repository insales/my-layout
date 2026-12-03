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
let coreCss;
let coreScript;
let dockCss;
let dockScript;

before(async () => {
  const { chromium } = require(process.env.MY_LAYOUT_PLAYWRIGHT_PATH || 'playwright');
  [coreCss, coreScript, dockCss, dockScript] = await Promise.all([
    readFile(new URL('../../dist/styles/core-css.css', import.meta.url), 'utf8'),
    readFile(new URL('../../dist/scripts/my-layout.js', import.meta.url), 'utf8'),
    readFile(new URL('../../dist/styles/layout-dock.css', import.meta.url), 'utf8'),
    readFile(new URL('../../dist/scripts/layout-dock.js', import.meta.url), 'utf8'),
  ]);
  browser = await chromium.launch({ executablePath: process.env.MY_LAYOUT_CHROMIUM_PATH });
});

after(async () => {
  await browser?.close();
});

async function openPage(t, { markup = '', styles = '', setup, reducedMotion, withDock = true, viewport = { width: 900, height: 720 } } = {}) {
  const page = await browser.newPage({ viewport, reducedMotion });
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
        await route.fulfill({ contentType: 'text/css', body: coreCss });
        break;
      case '/my-layout.js':
        await route.fulfill({ contentType: 'application/javascript', body: coreScript });
        break;
      case '/layout-dock.css':
        await route.fulfill({ contentType: 'text/css', body: dockCss });
        break;
      case '/layout-dock.js':
        await route.fulfill({ contentType: 'application/javascript', body: dockScript });
        break;
      default:
        await route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <link rel="stylesheet" href="/core-css.css">
            ${withDock ? '<link rel="stylesheet" href="/layout-dock.css">' : ''}
            <style id="fixture-styles">html { overflow-anchor: none; } ${styles}</style>
            <body>${markup}<script src="/my-layout.js"></script>
            ${withDock ? '<script src="/layout-dock.js"></script>' : ''}</body>`,
        });
    }
  });

  await page.goto(origin);
  await settle(page);
  return page;
}

test('loads the core without initializing dock styles or behavior', async (t) => {
  const page = await openPage(t, {
    withDock: false,
    markup: '<div id="bar" data-ml-dock="top"><div data-ml-dock-content>Menu</div></div>',
    styles: '#bar { --ml-dock-enabled: 1 } body { min-height: 200vh }',
  });
  await scrollTo(page, 200);

  assert.equal(await page.locator('body').evaluate((body) => body.classList.contains('settings_loaded')), true);
  assert.equal(await state(page, 'bar'), null);
  const offset = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ml-dock-top-offset'));
  assert.equal(offset, '');
});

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
    if (type === 'scroll' && (this === window || this === document)) {
      scrollListeners.set(listener, options);
    }
    return addEventListener.call(this, type, listener, options);
  };

  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    if (type === 'scroll' && (this === window || this === document)) {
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

test('notifies widgets after committing state and offsets, including reset', async (t) => {
  const page = await openPage(t, {
    markup: '<div id="bar" data-ml-dock="top"><div data-ml-dock-content></div></div>',
    styles: '#bar { --ml-dock-enabled: 1 } #bar > div { height: 40px } body { min-height: 200vh; margin: 0 }',
    setup: () => {
      window.events = [];
      document.addEventListener('ml-dock:statechange', ({ target, detail }) => {
        const height = getComputedStyle(document.documentElement).getPropertyValue('--ml-dock-top-height');
        window.events.push([target.id, detail, height.trim()]);
      });
      document.addEventListener('ml-dock:offsetchange', ({ detail }) => {
        window.events.push(detail);
      });
    },
  });
  const sizes = (height) => ({ topHeight: height, bottomHeight: 0, topOffset: height, bottomOffset: 0 });
  const transition = (previousState, state) => ({ side: 'top', previousState, state });
  const readEvents = () => page.evaluate(() => window.events.splice(0));

  assert.deepEqual(await readEvents(), [['bar', transition(null, 'docked'), '40px'], sizes(40)]);
  await scrollTo(page, 100);
  await page.evaluate(() => {
    const bar = document.getElementById('bar');
    bar.firstElementChild.replaceWith(bar.firstElementChild.cloneNode(true));
  });
  await settle(page);
  assert.deepEqual(await readEvents(), []);

  await page.evaluate(() => { document.querySelector('#bar > div').style.height = '60px'; });
  await settle(page);
  assert.deepEqual(await readEvents(), [sizes(60)]);

  await page.evaluate(() => { document.getElementById('bar').style.setProperty('--ml-dock-enabled', '0'); });
  await settle(page);
  assert.deepEqual(await readEvents(), [['bar', transition('docked', null), '0px'], sizes(0)]);
});

test('keeps two top bars at the edge before the scroll frame reaches the manager', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div id="lead"></div>
      <section id="head">
        <div id="top-dock" data-ml-dock="top"><div id="first-bar" data-ml-dock-content></div></div>
        <div id="next-dock" data-ml-dock="top"><div id="second-bar" data-ml-dock-content></div></div>
      </section>
      <div id="tail"></div>`,
    styles: `
      body { margin: 0; }
      #lead { height: 180px; }
      #tail { height: 2400px; }
      [data-ml-dock] { --ml-dock-enabled: 1; }
      #first-bar { height: 40px; }
      #second-bar { height: 30px; }
    `,
    setup: () => {
      const match = window.matchMedia;
      const requestFrame = window.requestAnimationFrame;
      window.matchMedia = (query) => query === '(any-pointer: coarse)' ? { matches: true } : match.call(window, query);
      window.dockFrames = [];
      window.requestAnimationFrame = (callback) => {
        if (window.holdDockFrames) {
          window.dockFrames.push(callback);
          return 0;
        }
        return requestFrame.call(window, callback);
      };
      window.paintWithoutDock = () => new Promise((resolve) =>
        requestFrame.call(window, () => requestFrame.call(window, resolve)));
      window.resumeDock = () => {
        window.holdDockFrames = false;
        for (const callback of window.dockFrames.splice(0)) {
          requestFrame.call(window, callback);
        }
      };
    },
  });
  const docHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  assert.equal((await box(page, 'tail')).top, 250);
  assert.equal(docHeight, 2650);
  assert.equal(await page.locator('[data-ml-dock-bridge]').count(), 2);

  for (const y of [179, 181, 920]) {
    await page.evaluate(async (position) => {
      window.holdDockFrames = true;
      scrollTo(0, position);
      await window.paintWithoutDock();
    }, y);
    const top = Math.max(0, 180 - y);
    assert.equal((await box(page, 'first-bar')).top, top);
    assert.equal((await box(page, 'second-bar')).top, top + 40);
    assert.equal(await state(page, 'top-dock'), null);
  }

  await page.evaluate(() => window.resumeDock());
  await settle(page);
  assert.equal(await state(page, 'top-dock'), 'docked');
  assert.equal(await state(page, 'next-dock'), 'docked');
  assert.equal((await box(page, 'first-bar')).top, 0);
  assert.equal((await box(page, 'second-bar')).top, 40);
  assert.equal((await box(page, 'tail')).top + 920, 250);
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), docHeight);
});

test('aligns expanded bottom content with a fixed navigation bar as the visual viewport moves', async (t) => {
  const page = await openPage(t, {
    viewport: { width: 390, height: 844 },
    markup: `
      <div id="legacy-bottom" data-fixed-panels="bottom"><div class="layout"><button>Навигация</button></div></div>
      <div class="space"></div>
      <div id="note-dock" data-ml-dock="bottom">
        <details id="note" data-ml-dock-content>
          <summary>Заметка</summary><p>Описание заметки</p><button id="action">Сохранить</button>
        </details>
      </div>
      <button id="floating" data-ml-dock-offsets>Вверх</button>`,
    styles: `
      #legacy-bottom { bottom: var(--browser-inset, 100px); height: 60px; background: white; }
      #note-dock { --ml-dock-enabled: 1; }
      #note { padding: 8px; background: #ffe; }
      .space { height: 1800px; }
      #floating { position: fixed; right: 12px; bottom: var(--ml-dock-bottom-offset); }
    `,
    setup: () => {
      const visible = new EventTarget();
      Object.assign(visible, { height: 744, width: 390, scale: 1, offsetTop: 0, offsetLeft: 0 });
      Object.defineProperty(window, 'visualViewport', { value: visible });
      document.addEventListener('DOMContentLoaded', () => {
        Object.defineProperty(document.documentElement, 'clientHeight', { get: () => visible.height });
      }, { once: true });
    },
  });
  assert.equal(await state(page, 'note-dock'), 'docked');
  await page.locator('#note summary').click();
  await settle(page);

  for (const [height, offsetTop, event] of [[744, 0, 'resize'], [820, 0, 'resize'], [820, 24, 'scroll']]) {
    await page.evaluate(({ height, offsetTop, event }) => {
      const visible = window.visualViewport;
      visible.height = height;
      visible.offsetTop = offsetTop;
      const sheet = document.querySelector('#fixture-styles').sheet;
      const rule = [...sheet.cssRules].find((item) => item.selectorText === '#legacy-bottom');
      rule.style.setProperty('--browser-inset', `${innerHeight - height - offsetTop}px`);
      visible.dispatchEvent(new Event(event));
    }, { height, offsetTop, event });
    await settle(page);
    const legacy = await box(page, 'legacy-bottom');
    const note = await box(page, 'note');
    const floating = await box(page, 'floating');
    assert.equal(await page.evaluate(() => innerHeight), 844);
    assert.equal(legacy.bottom, height + offsetTop);
    assert.equal(note.bottom, legacy.top);
    assert.equal(floating.bottom, note.top);
    assert.ok(Math.abs((await dockSizes(page))[3] - (844 - note.top)) < 0.02);
    assert.equal(await page.locator('#action').evaluate((action) => {
      const rect = action.getBoundingClientRect();
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === action;
    }), true);
  }
  await page.locator('#action').click();
});

test('reveals either scroll direction with hysteresis and protects focused controls and open search', async (t) => {
  const page = await openPage(t, {
    markup: `
      <section>
        <div id="up" data-ml-dock="top"><div id="up-bar" data-ml-dock-content><input aria-label="Поиск"></div></div>
        <dialog id="search"><button>Найти</button></dialog>
      </section>
      <div id="down" data-ml-dock="top"><div id="down-bar" data-ml-dock-content></div></div>
      <div id="neighbor" data-ml-dock="top"><div id="neighbor-bar" data-ml-dock-content></div></div>
      <div class="space"></div>`,
    styles: `
      body { margin: 0; }
      [data-ml-dock] { --ml-dock-enabled: 1; }
      #up { --ml-dock-show-on-scroll: up; --ml-dock-scroll-threshold: 12px; }
      #down { --ml-dock-show-on-scroll: down; --ml-dock-scroll-animation: instant; }
      #up-bar, #down-bar, #neighbor-bar { height: 40px; }
      .space { height: 1800px; }
    `,
    setup: () => {
      window.directionEvents = [];
      document.addEventListener('ml-dock:statechange', ({ target, detail }) => {
        if ('visible' in detail) {
          const height = getComputedStyle(document.documentElement).getPropertyValue('--ml-dock-top-height').trim();
          window.directionEvents.push([target.id, detail, height]);
        }
      });
    },
  });
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 0]);
  const concealed = (id) => page.locator(`#${id}`).evaluate((node) =>
    node.hasAttribute('data-ml-dock-concealed') && node.firstElementChild.inert);

  await scrollTo(page, 200);
  assert.equal(await state(page, 'up'), null);
  assert.equal(await concealed('up'), false);
  assert.equal(await concealed('down'), false);
  assert.equal((await box(page, 'neighbor-bar')).top, 40);
  assert.deepEqual(await dockSizes(page), [80, 0, 80, 0]);
  await scrollTo(page, 195);
  assert.equal(await state(page, 'up'), null);
  assert.deepEqual(await page.evaluate(() => window.directionEvents), []);
  await scrollTo(page, 187);
  assert.equal(await state(page, 'up'), 'docked');
  assert.equal(await concealed('up'), false);
  assert.equal(await concealed('down'), true);
  assert.deepEqual(await page.evaluate(() => window.directionEvents), [['down', {
    side: 'top', previousState: 'docked', state: 'docked', previousVisible: true, visible: false,
  }, '80px']]);
  assert.equal(await page.locator('#down').getAttribute('data-ml-dock-sliding'), null);
  assert.deepEqual(await dockSizes(page), [80, 0, 80, 0]);

  await page.locator('#up input').focus();
  await scrollTo(page, 230);
  assert.equal(await concealed('up'), false);
  assert.equal(await concealed('down'), false);
  assert.equal((await box(page, 'neighbor-bar')).top, 80);
  await page.locator('#up input').blur();
  await settle(page);
  assert.equal(await concealed('up'), true);

  await scrollTo(page, 200);
  await page.locator('#search').evaluate((dialog) => dialog.showModal());
  await scrollTo(page, 260);
  assert.equal(await concealed('up'), false);
  await page.locator('#search').evaluate((dialog) => dialog.close());
  await settle(page);
  assert.equal(await concealed('up'), true);
  assert.equal((await box(page, 'neighbor-bar')).top, 40);
});

test('restores geometry after a widget changes the managed inline variables', async (t) => {
  const page = await openPage(t, {
    markup: '<div id="dock" data-ml-dock="top"><div id="panel" data-ml-dock-content></div></div><div class="space"></div>',
    styles: '#dock { --ml-dock-enabled: 1 } #panel { height: 20px } .space { height: 1800px }',
  });
  await scrollTo(page, 400);
  assert.deepEqual(await dockSizes(page), [20, 0, 20, 0]);

  await page.evaluate(() => {
    const dock = document.getElementById('dock');
    dock.style.setProperty('--ml-dock-inset', '99px');
    dock.style.setProperty('--widget-own-value', '7px');
    document.documentElement.style.setProperty('--ml-dock-top-offset', '99px');
  });
  await settle(page);

  assert.deepEqual(await dockSizes(page), [20, 0, 20, 0]);
  assert.equal((await box(page, 'panel')).top, 0);
  assert.equal(await page.locator('#dock').evaluate((dock) => dock.style.getPropertyValue('--widget-own-value')), '7px');
});

async function stepSlide(page, time, y) {
  await page.evaluate(({ time, y }) => {
    window.slideTime = time;
    if (y !== undefined) {
      scrollTo(0, y);
    }
  }, { time, y });
  await settle(page);
}

test('slides a top panel upward and reverses in place while keeping its neighbor aligned', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div id="legacy-top" data-fixed-panels="top"><div class="layout">Служебная полоса</div></div>
      <div id="outgoing" data-ml-dock="top"><nav id="outgoing-bar" data-ml-dock-content>Меню</nav></div>
      <div data-ml-dock="top"><div id="neighbor-bar" data-ml-dock-content>Каталог</div></div>
      <div class="space"></div>`,
    styles: `
      body { margin: 0; }
      #legacy-top { top: 0; height: 24px; }
      [data-ml-dock] { --ml-dock-enabled: 1; }
      #outgoing { --ml-dock-show-on-scroll: up; --ml-dock-scroll-animation: slide; }
      #outgoing-bar { height: 40px; background: #193b4a; }
      #neighbor-bar { height: 30px; }
      .space { height: 1800px; }
    `,
    setup: () => {
      window.slideTime = 0;
      performance.now = () => window.slideTime;
    },
  });
  const top = async (id) => (await box(page, id)).top;
  assert.equal(await top('outgoing-bar'), 24);
  assert.equal(await top('neighbor-bar'), 64);

  await stepSlide(page, 0, 220);
  assert.equal(await state(page, 'outgoing'), null);
  await stepSlide(page, 0, 200);
  assert.equal(await state(page, 'outgoing'), 'docked');
  assert.deepEqual(await dockSizes(page), [30, 0, 54, 0]);
  await stepSlide(page, 200);
  assert.equal(await top('outgoing-bar'), 24);
  assert.equal(await top('neighbor-bar'), 64);

  await stepSlide(page, 200, 230);
  assert.equal(await state(page, 'outgoing'), 'docked');
  assert.equal(await page.locator('#outgoing').getAttribute('data-ml-dock-concealed'), '');
  const firstFrame = await page.screenshot({ clip: { x: 120, y: 37, width: 1, height: 1 } });
  const pixel = await page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  }, firstFrame.toString('base64'));
  assert.deepEqual(pixel, [25, 59, 74, 255], 'the first frame of the slide still paints the outgoing panel');
  assert.equal(await top('neighbor-bar'), 64);

  await stepSlide(page, 250);
  assert.equal(await top('outgoing-bar'), 14);
  assert.equal(await top('neighbor-bar'), 54);
  assert.deepEqual(await dockSizes(page), [60, 0, 84, 0]);
  assert.equal(await page.locator('#outgoing-bar').evaluate((node) => getComputedStyle(node).clipPath), 'inset(10px 0px 0px)');
  assert.equal(await page.locator('#outgoing-bar').evaluate((node) => node.inert), true);

  await stepSlide(page, 250, 200);
  assert.equal(await top('outgoing-bar'), 14);
  assert.equal(await top('neighbor-bar'), 54);
  await stepSlide(page, 275);
  assert.equal(await top('outgoing-bar'), 19);
  assert.equal(await top('neighbor-bar'), 59);
  await stepSlide(page, 300);
  assert.equal(await top('outgoing-bar'), 24);
  assert.equal(await top('neighbor-bar'), 64);
  assert.equal(await page.locator('#outgoing').getAttribute('data-ml-dock-sliding'), null);
  assert.deepEqual(await dockSizes(page), [70, 0, 94, 0]);

  await stepSlide(page, 300, 230);
  await stepSlide(page, 500);
  assert.equal(await top('outgoing-bar'), -16);
  assert.equal(await top('neighbor-bar'), 24);
  assert.deepEqual(await dockSizes(page), [30, 0, 54, 0]);
});

test('slides a bottom panel toward a safe-area navigation bar and honors reduced motion', async (t) => {
  const page = await openPage(t, {
    viewport: { width: 390, height: 844 },
    markup: `
      <div class="space"></div>
      <div data-ml-dock="bottom"><div id="neighbor-bar" data-ml-dock-content>Панель рядом</div></div>
      <div id="outgoing" data-ml-dock="bottom"><div id="outgoing-bar" data-ml-dock-content>Заметка</div></div>
      <div id="legacy-bottom" data-fixed-panels="bottom"><div class="layout">Навигация</div></div>`,
    styles: `
      body { margin: 0; }
      .space { height: 1800px; }
      [data-ml-dock] { --ml-dock-enabled: 1; }
      #outgoing { --ml-dock-show-on-scroll: up; --ml-dock-scroll-animation: slide; }
      #outgoing-bar { height: 40px; }
      #neighbor-bar { height: 30px; }
      #legacy-bottom {
        bottom: 32px;
        height: 68px;
        padding-bottom: 20px;
        box-sizing: border-box;
      }
    `,
    setup: () => {
      const visible = new EventTarget();
      Object.assign(visible, { height: 812, width: 390, scale: 1, offsetTop: 0, offsetLeft: 0 });
      Object.defineProperty(window, 'visualViewport', { value: visible });
      window.slideTime = 0;
      performance.now = () => window.slideTime;
    },
  });
  const nav = await box(page, 'legacy-bottom');
  assert.equal(nav.height, 68);
  assert.equal((await box(page, 'outgoing-bar')).bottom, nav.top);
  assert.deepEqual(await dockSizes(page), [0, 70, 0, 170]);

  await stepSlide(page, 0, 160);
  await stepSlide(page, 100);
  const leaving = await box(page, 'outgoing-bar');
  assert.equal(leaving.bottom - 20, nav.top);
  assert.equal((await box(page, 'neighbor-bar')).bottom, leaving.top);
  assert.equal(await page.locator('#outgoing-bar').evaluate((node) => getComputedStyle(node).clipPath), 'inset(0px 0px 20px)');
  assert.deepEqual(await dockSizes(page), [0, 50, 0, 150]);

  await stepSlide(page, 200);
  assert.deepEqual(await dockSizes(page), [0, 30, 0, 130]);
  await stepSlide(page, 200, 130);
  await stepSlide(page, 250);
  const returning = await box(page, 'outgoing-bar');
  assert.equal(returning.bottom - 30, nav.top);
  assert.equal((await box(page, 'neighbor-bar')).bottom, returning.top);
  assert.deepEqual(await dockSizes(page), [0, 40, 0, 140]);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await settle(page);
  assert.equal((await box(page, 'outgoing-bar')).bottom, nav.top);
  assert.equal(await page.locator('#outgoing').getAttribute('data-ml-dock-sliding'), null);
  assert.deepEqual(await dockSizes(page), [0, 70, 0, 170]);

  await stepSlide(page, 250, 160);
  assert.equal(await page.locator('#outgoing').getAttribute('data-ml-dock-sliding'), null);
  assert.equal((await box(page, 'neighbor-bar')).bottom, nav.top);
  assert.deepEqual(await dockSizes(page), [0, 30, 0, 130]);
});

for (const animation of ['instant', 'slide']) {
  test(`recalls a top up-panel only after a full pass and an upward threshold (${animation})`, async (t) => {
    const page = await openPage(t, {
      markup: `
        <div id="neighbor" data-ml-dock="top"><div id="neighbor-bar" data-ml-dock-content>Меню</div></div>
        <div class="lead"></div>
        <div id="search" data-ml-dock="top"><div id="search-bar" data-ml-dock-content>Поиск</div></div>
        <div class="tail"></div>`,
      styles: `
        body { margin: 0; }
        .lead { height: 720px; }
        .tail { height: 1800px; }
        [data-ml-dock] { --ml-dock-enabled: 1; }
        #neighbor-bar { height: 20px; }
        #search { --ml-dock-show-on-scroll: up; --ml-dock-scroll-animation: ${animation}; }
        #search-bar { height: 50px; }
      `,
      setup: () => {
        window.slideTime = 0;
        performance.now = () => window.slideTime;
      },
    });
    const search = page.locator('#search');
    const expectDock = async (concealed) => {
      assert.equal(await state(page, 'search'), 'docked');
      assert.equal(await search.evaluate((node) => node.hasAttribute('data-ml-dock-concealed')), concealed);
      assert.equal(await state(page, 'neighbor'), 'docked');
      assert.equal((await box(page, 'neighbor-bar')).top, 0);
    };

    const expectFlow = async (position) => {
      assert.equal(await state(page, 'search'), null);
      assert.equal(await search.getAttribute('data-ml-dock-concealed'), null);
      assert.equal(await search.getAttribute('data-ml-dock-bridge'), null);
      assert.equal((await box(page, 'search-bar')).top, position);
      assert.deepEqual(await dockSizes(page), [20, 0, 20, 0]);
    };

    await stepSlide(page, 0, 718);
    await expectFlow(22);
    await stepSlide(page, 0, 721);
    await expectFlow(19);
    await stepSlide(page, 0, 709);
    await expectFlow(31);
    await stepSlide(page, 0, 950);
    await expectFlow(-210);

    await stepSlide(page, 0, 939);
    await expectFlow(-199);
    await stepSlide(page, 0, 938);
    await expectDock(false);
    await stepSlide(page, 200);
    assert.equal((await box(page, 'search-bar')).top, 20);
    assert.deepEqual(await dockSizes(page), [70, 0, 70, 0]);

    await stepSlide(page, 200, 949);
    await expectDock(false);
    await stepSlide(page, 200, 950);
    await expectDock(true);
    await stepSlide(page, 400);
    assert.deepEqual(await dockSizes(page), [20, 0, 20, 0]);

    await stepSlide(page, 400, 718);
    await expectFlow(22);
    await stepSlide(page, 400, 1000);
    await expectFlow(-260);
    await stepSlide(page, 400, 988);
    await expectDock(false);
  });
}

test('restarts the direction threshold when a bottom panel docks again', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div class="lead"></div>
      <div id="dock" data-ml-dock="bottom"><div data-ml-dock-content>Панель</div></div>
      <div class="tail"></div>`,
    styles: `
      body { margin: 0; }
      .lead { height: 1200px; }
      .tail { height: 1800px; }
      #dock { --ml-dock-enabled: 1; --ml-dock-show-on-scroll: down; }
      #dock > div { height: 40px; }
    `,
  });
  const concealed = () => page.locator('#dock').evaluate((node) => node.hasAttribute('data-ml-dock-concealed'));

  assert.equal(await state(page, 'dock'), 'docked');
  await scrollTo(page, 640);
  assert.equal(await state(page, 'dock'), null);
  await scrollTo(page, 519);
  assert.equal(await state(page, 'dock'), 'docked');
  assert.equal(await concealed(), false);
  await scrollTo(page, 508);
  assert.equal(await concealed(), false);
  await scrollTo(page, 507);
  assert.equal(await concealed(), true);
});

test('holds the dock geometry through root rubber-band frames and applies the settled viewport', async (t) => {
  const page = await openPage(t, {
    viewport: { width: 390, height: 844 },
    markup: `
      <div id="fixed-control"></div>
      <div id="header" data-ml-dock="top"><div id="header-bar" data-ml-dock-content>Меню</div></div>
      <div id="links" data-ml-dock="top"><div id="links-bar" data-ml-dock-content>Ссылки</div></div>
      <div class="space"></div>
      <div id="legacy-bottom" data-fixed-panels="bottom"><div class="layout">Навигация</div></div>
      <button id="floating" data-ml-dock-offsets>Вверх</button>`,
    styles: `
      body { margin: 0; }
      #fixed-control { position: fixed; top: 0; right: 0; width: 4px; height: 4px; }
      [data-ml-dock] { --ml-dock-enabled: 1; }
      #header { --ml-dock-show-on-scroll: up; }
      #header-bar, #links-bar { height: 40px; }
      .space { height: 1800px; }
      #legacy-bottom { bottom: var(--browser-inset, 0px); height: 60px; }
      #floating { position: fixed; right: 12px; bottom: var(--ml-dock-bottom-offset); }
    `,
    setup: () => {
      const match = window.matchMedia;
      window.matchMedia = (query) => query === '(any-pointer: coarse)' ? { matches: true } : match.call(window, query);
      const viewport = new EventTarget();
      Object.assign(viewport, { height: 844, width: 390, scale: 1, offsetTop: 0, offsetLeft: 0 });
      Object.defineProperty(window, 'visualViewport', { value: viewport });
      const getScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY').get;
      Object.defineProperty(window, 'scrollY', { get: () => window.bounceY ?? getScrollY.call(window) });
      window.dockEvents = [];
      for (const type of ['ml-dock:statechange', 'ml-dock:offsetchange']) {
        document.addEventListener(type, (event) => window.dockEvents.push(event.detail));
      }
    },
  });
  const concealed = () => page.locator('#header').evaluate((node) => node.hasAttribute('data-ml-dock-concealed'));
  const scene = ({ bounceY, height, top, browserInset }) => page.evaluate((sample) => {
    window.bounceY = sample.bounceY;
    visualViewport.height = sample.height;
    visualViewport.offsetTop = sample.top;
    if (sample.browserInset !== undefined) {
      const sheet = document.querySelector('#fixture-styles').sheet;
      const rule = [...sheet.cssRules].find((item) => item.selectorText === '#legacy-bottom');
      rule.style.setProperty('--browser-inset', `${sample.browserInset}px`);
    }
    visualViewport.dispatchEvent(new Event('resize'));
  }, { bounceY, height, top, browserInset });

  await page.evaluate(() => { window.dockEvents.length = 0; });
  await scene({ bounceY: -105, height: 820, top: -105 });
  await settle(page);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 60]);
  assert.equal((await box(page, 'floating')).bottom, 784);
  assert.deepEqual(await page.evaluate(() => window.dockEvents), []);

  await scene({ bounceY: null, height: 844, top: 0 });
  await settle(page);
  const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
  await scrollTo(page, maxScroll - 60);
  await scrollTo(page, maxScroll - 80);
  await scrollTo(page, maxScroll);
  assert.equal(await concealed(), true);
  assert.equal((await box(page, 'links-bar')).top, 0);
  const bridge = () => page.locator('#links').evaluate((node) => [
    node.style.getPropertyValue('--ml-dock-bridge-top'), node.style.getPropertyValue('--ml-dock-bridge-runway'),
  ]);
  const settledBridge = await bridge();
  assert.equal(settledBridge[0], '0px');
  assert.notEqual(settledBridge[1], '');

  await page.evaluate(() => { window.dockEvents.length = 0; });
  await scene({ bounceY: maxScroll + 110, height: 640, top: 170 });
  await settle(page);
  assert.equal((await box(page, 'fixed-control')).top, 0);
  assert.equal((await box(page, 'links-bar')).top, 0);
  assert.deepEqual(await bridge(), settledBridge);
  assert.equal(await concealed(), true);
  assert.deepEqual(await dockSizes(page), [40, 0, 40, 60]);
  assert.deepEqual(await page.evaluate(() => window.dockEvents), []);

  await scene({ bounceY: null, height: 780, top: 24, browserInset: 40 });
  await settle(page);
  assert.equal((await box(page, 'links-bar')).top, 24);
  assert.equal((await box(page, 'floating')).bottom, 744);
  assert.deepEqual(await dockSizes(page), [40, 0, 64, 100]);
  assert.equal(await concealed(), true);
});

test('keeps focus and open search accessible on the first pass with a following sticky neighbor', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div class="lead"></div>
      <section>
        <div id="search" data-ml-dock="top"><div id="search-bar" data-ml-dock-content><input aria-label="Поиск"></div></div>
        <div id="links" data-ml-dock="top"><nav id="links-bar" data-ml-dock-content>Каталог</nav></div>
        <dialog id="modal"><button>Найти</button></dialog>
      </section>
      <div class="tail"></div>`,
    styles: `
      body { margin: 0; }
      .lead { height: 80px; }
      .tail { height: 1800px; }
      [data-ml-dock] { --ml-dock-enabled: 1; }
      #search { --ml-dock-show-on-scroll: up; }
      #search-bar, #links-bar { height: 40px; }
    `,
    setup: () => {
      const match = window.matchMedia;
      window.matchMedia = (query) => query === '(any-pointer: coarse)' ? { matches: true } : match.call(window, query);
    },
  });
  const concealed = () => page.locator('#search').evaluate((wrapper) => wrapper.hasAttribute('data-ml-dock-concealed'));

  await scrollTo(page, 105);
  assert.equal(await state(page, 'search'), null);
  assert.equal((await box(page, 'search-bar')).top, -25);
  assert.equal((await box(page, 'links-bar')).top, 15);
  assert.equal(await page.locator('#links').evaluate((wrapper) => wrapper.style.getPropertyValue('--ml-dock-bridge-top')), '0px');

  await scrollTo(page, 0);
  await page.locator('#search input').focus();
  await scrollTo(page, 200);
  assert.equal(await state(page, 'search'), 'docked');
  assert.equal(await concealed(), false);
  assert.equal((await box(page, 'links-bar')).top, 40);
  await scrollTo(page, 230);
  assert.equal(await concealed(), false);
  assert.equal(await page.locator('#search input').evaluate((input) => document.activeElement === input), true);
  await page.locator('#search input').blur();
  await settle(page);
  assert.equal(await concealed(), true);

  await scrollTo(page, 0);
  await page.locator('#modal').evaluate((dialog) => dialog.showModal());
  await scrollTo(page, 200);
  assert.equal(await state(page, 'search'), 'docked');
  assert.equal(await concealed(), false);
  assert.equal(await page.locator('#modal').evaluate((dialog) => dialog.open), true);
});

for (const animation of ['instant', 'slide']) {
  test(`docks the compact header only beyond its main header and keeps its marker empty (${animation})`, async (t) => {
    const page = await openPage(t, {
      markup: `
        <div id="persistent" data-ml-dock="top"><div id="persistent-bar" data-ml-dock-content>Меню</div></div>
        <section>
          <header id="main-header"><button id="main-action">Основной поиск</button></header>
          <div id="marker" data-ml-dock="top" data-ml-dock-after-header>
            <nav id="compact" data-ml-dock-content><button id="compact-action">Поиск</button></nav>
          </div>
        </section>
        <div class="tail"><button id="next-action">Каталог</button></div>`,
      styles: `
        body { margin: 0; }
        .tail { height: 1800px; }
        [data-ml-dock] { --ml-dock-enabled: 1; }
        #persistent-bar { height: 24px; }
        #main-header { height: 120px; margin-bottom: 12px; }
        #marker { --ml-dock-scroll-animation: ${animation}; --ml-dock-show-on-scroll: up; }
        #compact { height: 36px; }
      `,
      setup: () => {
        const add = EventTarget.prototype.addEventListener;
        window.pageScrollListeners = 0;
        EventTarget.prototype.addEventListener = function (type, listener, options) {
          if (this === window && type === 'scroll') {
            window.pageScrollListeners += 1;
          }
          return add.call(this, type, listener, options);
        };
        window.slideTime = 0;
        performance.now = () => window.slideTime;
      },
    });
    const main = page.locator('#main-action');
    const compact = page.locator('#compact');
    const compactAction = page.locator('#compact-action');

    assert.equal(await state(page, 'marker'), null);
    assert.equal(await compact.isVisible(), false);
    assert.equal((await box(page, 'marker')).height, 0);
    assert.equal((await box(page, 'next-action')).top, 156);
    await main.focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#next-action').evaluate((node) => document.activeElement === node), true);

    await stepSlide(page, 0, 119);
    assert.equal((await box(page, 'main-header')).bottom, 25);
    assert.equal(await compact.isVisible(), false);
    assert.deepEqual(await dockSizes(page), [24, 0, 24, 0]);

    await stepSlide(page, 0, 120);
    assert.equal(await state(page, 'marker'), 'docked');
    assert.equal((await box(page, 'main-header')).bottom, 24);
    assert.equal((await box(page, 'marker')).height, 0);
    if (animation === 'slide') {
      assert.deepEqual(await dockSizes(page), [24, 0, 24, 0]);
      await stepSlide(page, 100);
      assert.deepEqual(await dockSizes(page), [42, 0, 42, 0]);
      await stepSlide(page, 200);
    }

    assert.equal((await box(page, 'compact')).top, 24);
    assert.deepEqual(await dockSizes(page), [60, 0, 60, 0]);
    assert.equal((await box(page, 'next-action')).top, 36);
    await compactAction.evaluate((button) => {
      button.addEventListener('click', () => { window.compactClicked = true; });
    });
    await compactAction.click();
    assert.equal(await page.evaluate(() => window.compactClicked), true);

    await stepSlide(page, 300, 240);
    await stepSlide(page, 300, 140);
    assert.equal(await state(page, 'marker'), 'docked');
    assert.equal((await box(page, 'compact')).top, 24);
    assert.deepEqual(await dockSizes(page), [60, 0, 60, 0]);

    await resizeFixtureRule(page, '#main-header', '150px');
    assert.equal(await state(page, 'marker'), null);
    assert.equal(await compact.isVisible(), false);
    assert.deepEqual(await dockSizes(page), [24, 0, 24, 0]);
    assert.equal(await page.evaluate(() => scrollY), 140);
    await resizeFixtureRule(page, '#main-header', '120px');
    await stepSlide(page, 500);
    assert.equal(await state(page, 'marker'), 'docked');
    assert.deepEqual(await dockSizes(page), [60, 0, 60, 0]);

    await stepSlide(page, 500, 119);
    assert.equal(await state(page, 'marker'), null);
    assert.equal(await compact.isVisible(), false);
    assert.equal(await compactAction.evaluate((node) => document.activeElement === node), false);
    assert.deepEqual(await dockSizes(page), [24, 0, 24, 0]);
    assert.equal(await page.evaluate(() => window.pageScrollListeners), 1);
  });
}

test('restores a compact header at a deep scroll position and suspends it in the editor', async (t) => {
  const page = await openPage(t, {
    reducedMotion: 'reduce',
    markup: `
      <section>
        <header id="main-header">Основная шапка</header>
        <div id="marker" data-ml-dock="top" data-ml-dock-after-header>
          <nav id="compact" data-ml-dock-content>Компактная шапка</nav>
        </div>
      </section>
      <div class="tail"></div>`,
    styles: `
      body { margin: 0; }
      #main-header { height: 120px; }
      .tail { height: 1800px; }
      #marker { --ml-dock-enabled: 1; --ml-dock-scroll-animation: slide; }
      #compact { height: 40px; }
    `,
    setup: () => {
      document.addEventListener('DOMContentLoaded', () => scrollTo(0, 600));
    },
  });
  const compact = page.locator('#compact');
  assert.equal(await page.evaluate(() => scrollY), 600);
  assert.equal(await state(page, 'marker'), 'docked');
  assert.equal((await box(page, 'compact')).top, 0);
  assert.equal(await page.locator('#marker').getAttribute('data-ml-dock-sliding'), null);
  assert.deepEqual(await dockSizes(page), [40, 0, 40, 0]);

  await page.evaluate(() => {
    window.__inline_editor_enabled = true;
    document.documentElement.classList.add('editor-mobile-state');
  });
  await settle(page);
  assert.equal(await state(page, 'marker'), 'suspended');
  assert.equal(await compact.isVisible(), false);
  assert.equal((await box(page, 'marker')).height, 0);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 0]);

  await page.evaluate(() => document.documentElement.classList.add('editor-mobile-only-view'));
  await settle(page);
  assert.equal(await state(page, 'marker'), 'docked');
  assert.equal((await box(page, 'compact')).top, 0);
  assert.deepEqual(await dockSizes(page), [40, 0, 40, 0]);
});

test('fixes the platform widget itself and reserves its size, outer margins and position', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div id="lead"></div>
      <div id="widget" class="layout" data-widget-drop-item-id="10">
        <div class="layout__content"><button id="action">Меню</button></div>
      </div>
      <div id="tail"></div>
      <div id="old-top" data-fixed-panels="top"><div class="layout"></div></div>`,
    styles: `
      body { margin: 0; }
      #lead { height: 110px; }
      #widget {
        --ml-dock-layout: var(--fix-whole, off);
        width: 70%;
        padding: 8px;
        margin: 12px auto 16px;
        background: #193b4a;
      }
      #widget > div { height: 46px; }
      #tail { height: 1900px; }
      #old-top { top: 0; height: 20px; }
    `,
    setup: trackScrollListeners,
  });
  const widget = page.locator('#widget');
  const placeholder = page.locator('[data-ml-dock-layout-placeholder]');
  const documentTop = (id) => page.locator(`#${id}`).evaluate((node) => node.getBoundingClientRect().top + scrollY);
  const position = () => widget.evaluate((node) => getComputedStyle(node).position);
  const natural = await box(page, 'widget');
  const tailTop = await documentTop('tail');
  assert.equal(await position(), 'static');
  assert.equal(await placeholder.count(), 0);
  assert.deepEqual(await scrollListeners(page), []);

  await page.locator('#action').evaluate((node) => node.focus({ preventScroll: true }));
  await scrollTo(page, 400);
  await widget.evaluate((node) => {
    node.style.setProperty('--fix-whole', 'top');
    node.dispatchEvent(new CustomEvent('widget-css-change:editor', { bubbles: true }));
  });
  await settle(page);

  assert.equal(await state(page, 'widget'), 'docked');
  assert.equal(await position(), 'fixed');
  const fixed = await box(page, 'widget');
  assert.equal(fixed.top, 20);
  assert.equal(fixed.left, natural.left);
  assert.equal(fixed.width, natural.width);
  assert.equal(await placeholder.count(), 1);
  assert.equal(await placeholder.evaluate((node) => node.getBoundingClientRect().height), natural.height);
  assert.equal(await documentTop('tail'), tailTop);
  assert.deepEqual(await dockSizes(page), [natural.height, 0, natural.height + 20, 0]);
  assert.equal(await widget.evaluate((node) => getComputedStyle(node).backgroundColor), 'rgb(25, 59, 74)');
  assert.equal(await page.locator('#action').evaluate((node) => document.activeElement === node), true);
  assert.equal((await scrollListeners(page)).length, 1);

  await resizeFixtureRule(page, '#widget > div', '68px');
  assert.equal(await placeholder.evaluate((node) => node.getBoundingClientRect().height), natural.height + 22);
  assert.equal(await documentTop('tail'), tailTop + 22);

  await widget.evaluate((node) => node.style.setProperty('--fix-whole', 'off'));
  await settle(page);
  assert.equal(await state(page, 'widget'), null);
  assert.equal(await position(), 'static');
  assert.equal(await placeholder.count(), 0);
  assert.equal(await documentTop('tail'), tailTop + 22);
  assert.deepEqual(await scrollListeners(page), []);
});

test('updates platform layout ownership across a breakpoint, editor modes and widget replacement', async (t) => {
  const page = await openPage(t, {
    markup: `
      <div class="space"></div>
      <section id="zone">
        <div id="widget" class="layout" data-widget-drop-item-id="10">
          <div class="layout__content">
            <div id="internal" data-ml-dock="top"><div id="internal-bar" data-ml-dock-content></div></div>
          </div>
        </div>
      </section>
      <div class="space"></div>
      <div data-fixed-panels="bottom"><div id="legacy" class="layout" data-widget-drop-item-id="11"></div></div>`,
    styles: `
      body { margin: 0; }
      .space { height: 1000px; }
      #widget { --ml-dock-layout: top; }
      #widget > div { height: 50px; }
      #internal { --ml-dock-enabled: 1; }
      #internal-bar { height: 18px; }
      #legacy { --ml-dock-layout: top; height: 20px; }
      @media (max-width: 700px) { #widget { --ml-dock-layout: off; } }
    `,
    setup: trackScrollListeners,
  });
  await scrollTo(page, 1350);
  assert.equal(await state(page, 'widget'), 'docked');
  assert.equal(await state(page, 'internal'), null);
  assert.equal(await state(page, 'legacy'), null);
  assert.deepEqual(await dockSizes(page), [50, 0, 50, 20]);

  await page.setViewportSize({ width: 650, height: 720 });
  await settle(page);
  assert.equal(await state(page, 'widget'), null);
  assert.equal(await state(page, 'internal'), 'docked');
  assert.deepEqual(await dockSizes(page), [18, 0, 18, 20]);
  assert.equal((await scrollListeners(page)).length, 1);

  await page.setViewportSize({ width: 900, height: 720 });
  await settle(page);
  await page.evaluate(() => {
    window.__inline_editor_enabled = true;
    document.documentElement.classList.add('editor-mobile-state');
  });
  await settle(page);
  assert.equal(await state(page, 'widget'), 'suspended');
  assert.equal(await state(page, 'internal'), null);
  assert.equal(await page.locator('[data-ml-dock-layout-placeholder]').count(), 0);
  assert.deepEqual(await scrollListeners(page), []);

  await page.evaluate(() => document.documentElement.classList.add('editor-mobile-only-view'));
  await settle(page);
  assert.equal(await state(page, 'widget'), 'docked');

  await page.locator('#widget').evaluate((node) => {
    window.removedLayout = node;
    node.outerHTML = '<div id="widget" class="layout" data-widget-drop-item-id="10"><div class="layout__content"></div></div>';
  });
  await settle(page);
  assert.equal(await state(page, 'widget'), 'docked');
  assert.equal(await page.evaluate(() => window.removedLayout.getAttribute('data-ml-dock-layout')), null);
  assert.equal(await page.locator('[data-ml-dock-layout-placeholder]').count(), 1);
  assert.deepEqual(await dockSizes(page), [50, 0, 50, 20]);
});

test('inserts a whole bottom widget dynamically and stacks it above legacy navigation', async (t) => {
  const page = await openPage(t, {
    markup: `
      <main id="zone"></main>
      <div id="legacy-bottom" data-fixed-panels="bottom"><div class="layout"></div></div>`,
    styles: `
      body { margin: 0; }
      #zone { padding-top: 1000px; padding-bottom: 200px; }
      #legacy-bottom { bottom: 0; height: 60px; }
      #widget.layout { --ml-dock-layout: bottom; height: 44px; margin: 10px 0; }
    `,
    setup: trackScrollListeners,
  });
  assert.deepEqual(await scrollListeners(page), []);
  await page.locator('#zone').evaluate((node) => {
    node.innerHTML = '<div id="widget" class="layout" data-widget-drop-item-id="12"><div class="layout__content"></div></div>';
  });
  await settle(page);
  assert.equal(await state(page, 'widget'), 'docked');
  assert.equal(await page.locator('#widget').evaluate((node) => getComputedStyle(node).position), 'fixed');
  assert.equal((await box(page, 'widget')).bottom, (await box(page, 'legacy-bottom')).top);
  assert.deepEqual(await dockSizes(page), [0, 44, 0, 104]);

  await scrollTo(page, 900);
  assert.equal(await state(page, 'widget'), null);
  assert.equal(await page.locator('[data-ml-dock-layout-placeholder]').count(), 0);
  const tail = await box(page, 'widget');
  assert.equal(tail.height, 44);
  assert.deepEqual(await dockSizes(page), [0, 0, 0, 60]);
});
