// The browsers people use, behind one small interface: Chrome (Playwright), Firefox (WebDriver
// BiDi) and Safari (safaridriver; macOS only, "Allow remote automation" in its developer
// settings). Each is the installed one, with a clean profile, and clicks with a real pointer.
//   const browser = await openBrowser('firefox');   // chrome, polyfill, firefox, safari, android
//   await browser.goto(url); await browser.eval(fn, arg); await browser.move(x, y);
//   await browser.click(x, y, hold); await browser.press('Escape'); await browser.screenshot(); await browser.close();
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from './harness.mjs';

const FIREFOX = process.env.FIREFOX_PATH ?? '/Applications/Firefox.app/Contents/MacOS/firefox';
const SAFARIDRIVER = ['/usr/bin/safaridriver', '/System/Cryptexes/App/usr/bin/safaridriver'].find((path) => existsSync(path));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const available = {
  chrome: true,
  polyfill: true,
  firefox: existsSync(FIREFOX),
  safari: Boolean(SAFARIDRIVER),
  android: false, // only when it is named: Chrome on a phone connected with adb, in a tab of its own
};

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().on('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

/** Tries again until it works: a driver that is starting refuses its first calls. */
async function eventually(fn, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await fn();
    } catch (error) {
      if (Date.now() > end) throw error;
      await sleep(100);
    }
  }
}

// A function and its argument as an expression whose value is JSON.
const call = (fn, arg) => `(async () => JSON.stringify(await (${fn})(${JSON.stringify(arg) ?? ''})))()`;
const back = (text) => (text == null ? undefined : JSON.parse(text));

async function chrome(size, polyfill) {
  const browser = await launch({ polyfill });
  const page = await browser.newPage({ viewport: size });
  return {
    goto: (url) => page.goto(url),
    eval: (fn, arg) => page.evaluate(fn, arg),
    move: (x, y) => page.mouse.move(x, y),
    click: (x, y, hold = 0) => page.mouse.click(x, y, { delay: hold }),
    press: (key) => page.keyboard.press(key),
    screenshot: () => page.screenshot(),
    close: () => browser.close(),
  };
}

// The keys WebDriver names by a code point.
const KEYS = { Escape: '\uE00C', Tab: '\uE004', Enter: '\uE007', ArrowDown: '\uE015' };
const typed = (key) => [{ type: 'key', id: 'keys', actions: ['keyDown', 'keyUp'].map((type) => ({ type, value: KEYS[key] ?? key })) }];

const pointer = (x, y, press, hold = 40) => [{
  type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
  actions: [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 0 },
    ...(press ? [{ type: 'pointerDown', button: 0 }, { type: 'pause', duration: hold }, { type: 'pointerUp', button: 0 }] : [])],
}];

// With its window: without one Firefox gives no WebGPU adapter.
async function firefox(size) {
  const profile = mkdtempSync(join(tmpdir(), 'domloom-firefox-'));
  writeFileSync(join(profile, 'user.js'), [
    ['browser.shell.checkDefaultBrowser', false], ['browser.aboutwelcome.enabled', false],
    ['datareporting.policy.dataSubmissionEnabled', false], ['app.update.enabled', false],
    ['remote.active-protocols', 1],
    // Behind another window it draws as in front of it (but its page has no focus: no caret, no :focus).
    ['widget.macos.window-occlusion.enabled', false], ['widget.macos.occlusion.enabled', false],
  ].map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});`).join('\n'));
  const port = await freePort();
  const child = spawn(FIREFOX, ['--no-remote', '--profile', profile, '--remote-debugging-port', String(port), 'about:blank'], { stdio: 'ignore' });
  const gone = new Promise((resolve) => child.once('exit', resolve));
  const end = async () => {
    child.kill();
    await gone;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    const socket = await eventually(() => new Promise((resolve, reject) => {
      const s = new WebSocket(`ws://127.0.0.1:${port}/session`);
      s.onopen = () => resolve(s);
      s.onerror = () => reject(new Error('Firefox did not open its port'));
    }), 30000);
    let last = 0;
    const waiting = new Map();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      const waiter = waiting.get(message.id);
      if (!waiter) return;
      waiting.delete(message.id);
      if (message.type === 'error') waiter.reject(new Error(`${message.error}: ${message.message}`));
      else waiter.resolve(message.result);
    };
    const send = (method, params) => new Promise((resolve, reject) => {
      waiting.set(++last, { resolve, reject });
      socket.send(JSON.stringify({ id: last, method, params }));
    });
    await send('session.new', { capabilities: {} });
    const [{ context }] = (await send('browsingContext.getTree', {})).contexts;
    await send('browsingContext.setViewport', { context, viewport: size, devicePixelRatio: 1 });
    return {
      goto: (url) => send('browsingContext.navigate', { context, url, wait: 'complete' }),
      async eval(fn, arg) {
        const { result, exceptionDetails } = await send('script.evaluate', { expression: call(fn, arg), target: { context }, awaitPromise: true });
        if (exceptionDetails) throw new Error(exceptionDetails.text);
        return back(result.value);
      },
      move: (x, y) => send('input.performActions', { context, actions: pointer(x, y) }),
      click: (x, y, hold) => send('input.performActions', { context, actions: pointer(x, y, true, hold) }),
      press: (key) => send('input.performActions', { context, actions: typed(key) }),
      screenshot: async () => Buffer.from((await send('browsingContext.captureScreenshot', { context })).data, 'base64'),
      close: end,
    };
  } catch (error) {
    await end();
    throw error;
  }
}

async function safari(size) {
  const port = await freePort();
  const child = spawn(SAFARIDRIVER, ['-p', String(port)], { stdio: 'ignore' });
  const send = async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const { value } = await response.json();
    if (value?.error) throw Object.assign(new Error(`${value.error}: ${value.message}`), { answered: true });
    return value;
  };
  let session = null;
  const end = async () => {
    if (session) await send('DELETE', session).catch(() => {});
    child.kill();
  };
  try {
    await eventually(() => send('GET', '/status'));
    const { sessionId } = await send('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
    session = `/session/${sessionId}`;
    await send('POST', `${session}/timeouts`, { script: 60000, pageLoad: 30000 });
    const run = async (fn, arg) => {
      const answer = await send('POST', `${session}/execute/async`, {
        script: `const done = arguments[arguments.length - 1]; ${call(fn, arg)}.then((v) => done({ v }), (e) => done({ e: String(e) }));`, args: [],
      });
      if (answer.e) throw new Error(answer.e);
      return back(answer.v);
    };
    // The window is sized so that the page in it has the size asked for.
    await send('POST', `${session}/window/rect`, { x: 0, y: 40, ...size });
    const inner = await run(() => [innerWidth, innerHeight]);
    await send('POST', `${session}/window/rect`, { x: 0, y: 40, width: 2 * size.width - inner[0], height: 2 * size.height - inner[1] });
    // A window that is not in front gets no press, and the driver says nothing: another app has come
    // before it, or somebody is using the Mac. It is brought back, or the test says why it fails.
    const handle = await send('GET', `${session}/window`);
    const act = async (actions) => {
      for (let i = 0; !(await run(() => document.hasFocus())); i++) {
        if (i === 5) throw new Error('the window of Safari is not in front: it gets no press');
        await send('POST', `${session}/window`, { handle });
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      await send('POST', `${session}/actions`, { actions });
    };
    return {
      goto: (url) => send('POST', `${session}/url`, { url }),
      eval: run,
      move: (x, y) => act(pointer(x, y)),
      click: (x, y, hold) => act(pointer(x, y, true, hold)),
      press: (key) => act(typed(key)),
      screenshot: async () => Buffer.from(await send('GET', `${session}/screenshot`), 'base64'),
      close: end,
    };
  } catch (error) {
    await end();
    throw error;
  }
}

// Chrome on a connected Android phone, unlocked: a tab of its own, at the phone's size, pressed with a finger.
async function android() {
  const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim();
  const port = adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote');
  const reversed = new Set();
  const reach = (port) => {
    if (reversed.has(port)) return;
    adb('reverse', `tcp:${port}`, `tcp:${port}`);
    reversed.add(port);
  };
  // Chrome opens no tab over its protocol on Android: an intent does, on an address that tells which tab is ours.
  const door = createHttpServer((request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end('<title>DomLoom tests</title>'));
  await new Promise((resolve) => door.listen(0, '127.0.0.1', resolve));
  const own = `http://127.0.0.1:${door.address().port}/`;
  let tab = null;
  let socket = null;
  const end = async () => {
    socket?.close();
    door.close();
    door.closeAllConnections();
    if (tab) await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`).catch(() => {});
    for (const port of reversed) adb('reverse', '--remove', `tcp:${port}`);
    adb('forward', '--remove', `tcp:${port}`);
  };
  try {
    reach(String(door.address().port));
    adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', own, '--ez', 'create_new_tab', 'true', 'com.android.chrome');
    tab = await eventually(async () => {
      const found = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((target) => target.url === own);
      if (!found) throw new Error('the phone did not open the page: is it unlocked?');
      return found;
    });
    socket = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${tab.id}`);
    await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: () => reject(new Error('the tab did not answer')) }));
    let last = 0;
    let loaded = () => {};
    const waiting = new Map();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === 'Page.loadEventFired') loaded();
      const waiter = waiting.get(message.id);
      if (!waiter) return;
      waiting.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      waiting.set(++last, { resolve, reject });
      socket.send(JSON.stringify({ id: last, method, params }));
    });
    const evaluate = async (fn, arg) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: call(fn, arg), awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return back(result.value);
    };
    await send('Page.enable');
    await send('Page.bringToFront');
    // The system's file picker would cover the page.
    await send('Page.setInterceptFileChooserDialog', { enabled: true });
    return {
      async goto(url) {
        if (new URL(url).hostname === '127.0.0.1') reach(new URL(url).port);
        const load = new Promise((resolve) => { loaded = resolve; });
        await send('Page.navigate', { url });
        await load;
        // The screen stays on while the page is there.
        await evaluate(() => navigator.wakeLock.request('screen').then(() => true, () => false));
      },
      eval: evaluate,
      move: async () => {}, // a finger does not hover
      async click(x, y, hold = 40) {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await sleep(hold);
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      },
      async press(key) {
        const code = { Escape: 27, Tab: 9, Enter: 13, ArrowDown: 40 }[key];
        const text = key.length === 1 ? { text: key } : {};
        for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, ...(type === 'keyDown' && text) });
      },
      screenshot: async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
      close: end,
    };
  } catch (error) {
    await end();
    throw error;
  }
}

/** Opens one of `available`, with a page of that size. */
export function openBrowser(name, size = { width: 1000, height: 800 }) {
  if (name === 'firefox') return firefox(size);
  if (name === 'safari') return safari(size);
  if (name === 'android') return android();
  return chrome(size, name === 'polyfill');
}
