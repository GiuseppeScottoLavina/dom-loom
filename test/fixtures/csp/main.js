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
