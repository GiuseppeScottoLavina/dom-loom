import '../../../src/loom.css';
import '../../../src/index.js';

document.querySelector('#ask').addEventListener('click', () => document.querySelector('#window').showModal());

/** A row that comes in, then the page turned with the stage inside it. */
window.change = async () => {
  await document.querySelector('#main').transition(() => {
    const row = document.createElement('li');
    row.dataset.key = 'c';
    row.textContent = 'Third';
    document.querySelector('#rows').append(row);
  });
  await document.querySelector('#views').transition(() => {
    const title = document.createElement('h2');
    title.textContent = 'Turned';
    document.querySelector('.view').prepend(title);
  }, { style: 'curl' });
};

/** The page's picture becomes a green one of its own making; says the colour that the stage draws there. */
window.picture = async () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 60, height: 60 });
  const context = canvas.getContext('2d');
  context.fillStyle = '#0f0';
  context.fillRect(0, 0, 60, 60);
  const img = document.querySelector('img');
  img.src = URL.createObjectURL(await new Promise((resolve) => canvas.toBlob(resolve)));
  await img.decode();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const stage = document.querySelector('#main');
  const drawn = stage.querySelector('canvas');
  await new Promise((resolve) => { drawn.addEventListener('effectframe', resolve, { once: true }); stage.wake(); });
  const [from, box] = [drawn.getBoundingClientRect(), img.getBoundingClientRect()];
  const k = drawn.width / from.width;
  const copy = Object.assign(document.createElement('canvas'), { width: drawn.width, height: drawn.height }).getContext('2d');
  copy.drawImage(drawn, 0, 0);
  return [...copy.getImageData((box.x + 30 - from.x) * k, (box.y + 30 - from.y) * k, 1, 1).data].slice(0, 3);
};
