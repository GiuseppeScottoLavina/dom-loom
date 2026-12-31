// A visitor who tries everything: every control of every example of the guide, pointed at and
// clicked with a real pointer, in every browser there is. After each click: nothing has thrown,
// the stages still run on the GPU, the page has not jumped, no control lies over another or past
// the screen, nothing is left on the stage, and an overlay that opened shuts with Escape.
//   node test/tour.browser.mjs [chrome polyfill firefox safari android] [page …] [--width=390] [--pictures=dir] [--html]
// --html: for a browser without WebGPU, where the stages are plain HTML and nothing glides.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { available, openBrowser } from './browsers.mjs';
import { startServer } from './harness.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const PAGES = ['index', 'controls', 'feedback', 'transitions', 'effects', 'materials', 'overlays', 'skins'];
const chosen = args.filter((arg) => arg in available);
const names = chosen.length ? chosen : Object.keys(available).filter((name) => available[name]);
const pages = args.filter((arg) => PAGES.includes(arg));
const width = Number(option('width') ?? 1000);
const pictures = option('pictures');
const renderer = args.includes('--html') ? 'dom' : 'webgpu';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The most a page may move from a frame to the next (px, and a part of its way): faster than this it is a jump. */
const JUMP = [24, 0.2];

const { server, url } = await startServer();
let done = 0;
const problems = [];

async function tour(name, file) {
  const browser = await openBrowser(name, { width, height: 900 });
  const say = (where, what) => {
    problems.push(`${name}, ${where}: ${what}`);
    console.log(`FAIL ${name}, ${where}: ${what}`);
  };
  try {
    await browser.goto(`${url}guide/${file}.html`);
    const ids = await browser.eval((renderer) => {
      window.__errors = [];
      addEventListener('error', (event) => window.__errors.push(event.message));
      addEventListener('unhandledrejection', (event) => window.__errors.push(String(event.reason)));
      if (renderer === 'webgpu') document.addEventListener('loom-fallback', (event) => window.__errors.push(`fallback: ${event.detail?.error}`), true);
      return [...document.querySelectorAll('.example')].map((example) => example.id);
    }, renderer);
    for (const id of ids) {
      const count = await browser.eval(async ([id, renderer]) => {
        const example = document.getElementById(id);
        scrollBy(0, example.getBoundingClientRect().top - 120);
        const stages = () => [...example.querySelectorAll('.live loom-stage:not([page], [overlay])')];
        for (let i = 0; i < 100 && !stages().every((stage) => stage.dataset.renderer === renderer); i++) await new Promise((resolve) => setTimeout(resolve, 100));
        await new Promise((resolve) => setTimeout(resolve, 900));
        const controls = [...example.querySelectorAll('.live :is(button, summary, input, select, textarea, a[href], [role=slider], [role=separator], label:has(input))')]
          .filter((el) => el.getClientRects().length && !el.closest('dialog, [popover]') && !(el.localName === 'input' && ['radio', 'checkbox', 'file'].includes(el.type)) && !(el.localName === 'label' && el.querySelector('input:not([type=radio], [type=checkbox], [type=file])')));
        controls.forEach((el, i) => el.setAttribute('data-tour', i));
        return controls.length;
      }, [id, renderer]);
      for (let i = 0; i < count; i++) {
        const at = await browser.eval(([id, i]) => {
          const el = document.querySelector(`#${id} [data-tour="${i}"]`);
          if (!el?.getClientRects().length) return null;
          let r = el.getBoundingClientRect();
          if (r.top < 70 || r.bottom > innerHeight - 10) {
            scrollBy(0, r.top - innerHeight / 2);
            r = el.getBoundingClientRect();
          }
          // The second thumb of an interval, not the middle of its track.
          const ranged = el.type === 'range' ? (el.value - el.min) / (el.max - el.min) : 0.5;
          return { x: r.left + r.width * Math.min(Math.max(ranged, 0.04), 0.96), y: r.top + r.height / 2, label: (el.getAttribute('aria-label') || el.textContent || el.placeholder || el.type || '').trim().replace(/\s+/g, ' ').slice(0, 24) };
        }, [id, i]);
        if (!at) continue; // gone with an earlier click
        const where = `${file}#${id} "${at.label}"`;
        const shots = [];
        const shot = async () => {
          if (pictures) shots.push(await browser.screenshot());
        };
        await shot();
        await browser.move(at.x, at.y);
        await sleep(200);
        await shot();
        await browser.eval((id) => {
          const example = document.getElementById(id);
          const next = example.querySelector('.code');
          const film = (window.__film = { tops: [], long: 0 });
          const start = performance.now();
          let last = start;
          const frame = (now) => {
            film.long = Math.max(film.long, now - last);
            film.tops.push([now, next.getBoundingClientRect().top + scrollY]);
            last = now;
            if (now - start < 1500) requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        }, id);
        await browser.click(at.x, at.y);
        await shot();
        await sleep(80);
        await shot();
        await sleep(120);
        await shot();
        await sleep(pictures ? 700 : 1100);
        await shot();
        const seen = await browser.eval(async ([id, JUMP, renderer]) => {
          const live = document.querySelector(`#${id} .live`);
          const out = window.__errors.splice(0);
          const { tops } = window.__film;
          // A long frame may show more of a motion: what counts is the speed.
          const jump = Math.max(0, ...tops.slice(1).map(([now, top], i) => Math.abs(top - tops[i][1]) / Math.max(1, (now - tops[i][0]) / 17)));
          // What opens by 200 px glides at 22-23 px a frame at its fastest.
          const way = Math.max(...tops.map(([, top]) => top)) - Math.min(...tops.map(([, top]) => top));
          if (jump > Math.max(JUMP[0], way * JUMP[1]) && renderer === 'webgpu') out.push(`the page jumped ${Math.round(jump)} px in a frame`);
          for (const stage of live.querySelectorAll('loom-stage:not([page], [overlay])')) {
            if (stage.dataset.renderer !== renderer) out.push(`a stage is ${stage.dataset.renderer}`);
            if (stage.style.height || stage.style.overflow) out.push(`left on the stage: ${stage.style.cssText}`);
          }
          const text = (el) => `${el.localName} "${(el.textContent || el.placeholder || '').trim().slice(0, 16)}"`;
          const open = [...document.querySelectorAll('dialog[open], [popover]:popover-open, .loom-listbox:not([hidden])')].some((el) => el.checkVisibility() && el.getClientRects().length);
          for (const el of document.querySelectorAll('dialog[open], [popover]:popover-open')) {
            const box = el.getBoundingClientRect();
            if (!box.width || !el.checkVisibility()) continue;
            if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) out.push(`${el.localName}#${el.id} opens past the screen`);
            for (const rule of el.querySelectorAll('hr')) if (rule.getBoundingClientRect().width < 20) out.push('a separator has no width');
          }
          const things = [...live.querySelectorAll('button, input:not([type=radio], [type=checkbox], [type=file], [type=range]), select, textarea, summary, h3, p, output, legend, [toasts] > *')]
            .filter((el) => el.getClientRects().length && getComputedStyle(el).position !== 'fixed' && !el.closest('.loom-listbox, dialog, [popover], [carousel], [split], [vessel], [hidden], details:not([open]) > :not(summary)'));
          const r = new Map(things.map((el) => [el, el.getBoundingClientRect()]));
          for (const [i, a] of things.entries()) {
            const A = r.get(a);
            if (A.width && (A.right > innerWidth + 1 || A.left < -1)) out.push(`${text(a)} goes past the screen`);
            for (const b of things.slice(i + 1)) {
              if (a.contains(b) || b.contains(a)) continue;
              const B = r.get(b);
              if (Math.min(A.right, B.right) - Math.max(A.left, B.left) > 2 && Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top) > 2) out.push(`${text(a)} lies over ${text(b)}`);
            }
          }
          if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`the page is ${document.documentElement.scrollWidth} px wide`);
          return { out: [...new Set(out)], open };
        }, [id, JUMP, renderer]);
        done += 1;
        for (const what of seen.out) say(where, what);
        if (pictures) {
          mkdirSync(pictures, { recursive: true });
          shots.forEach((png, k) => writeFileSync(join(pictures, `${name}-${file}-${id}-${i}-${k}.png`), png));
        }
        if (seen.open) {
          await browser.press('Escape');
          await sleep(700);
          if (await browser.eval(() => [...document.querySelectorAll('dialog[open], [popover]:popover-open, .loom-listbox:not([hidden])')].some((el) => el.checkVisibility() && el.getClientRects().length))) say(where, 'still open after Escape');
        }
      }
    }
  } catch (error) {
    say(file, error.message);
  } finally {
    await browser.close();
  }
}

// Two browsers at a time, never two Safaris (it takes one session).
const work = names.map((name) => (pages.length ? pages : PAGES).map((file) => [name, file]));
await Promise.all([[0, 2], [1, 3]].map(async (lane) => {
  for (const i of lane) for (const job of work[i] ?? []) await tour(...job);
}));
await server.close();
console.log(`${done} controls worked, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
