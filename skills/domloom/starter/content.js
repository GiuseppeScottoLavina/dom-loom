// Everything that makes this app yours: its words and its data. Change this file first.
// The colours are at the top of style.css. main.js and index.html work as they are.
export const content = {
  app: 'Blend Lab',
  unit: 'g', // what the amounts are in: g, €, min, km…
  step: 5, // how much one press of + or − changes an amount

  // The two pages.
  make: {
    link: 'Blend',
    kicker: 'On the bench',
    parts: 'Beans', // title of the list
    chart: 'Composition', // title of the ring
    add: 'Add a bean',
    save: 'Save blend',
    empty: 'No beans yet. Add the first one.',
  },
  shelf: {
    link: 'Shelf',
    title: 'Saved blends',
    create: 'New blend',
    empty: 'Nothing saved yet.',
  },

  // The two windows.
  addPart: { title: 'Add a bean', name: 'Bean', amount: 'Amount', submit: 'Add to the blend' },
  newOne: { title: 'New blend', name: 'Name', submit: 'Start blending' },

  cancel: 'Cancel',

  // The notices. {name} is replaced.
  saved: '{name} is on the shelf.',
  removed: '{name} removed.',
  undo: 'Undo',
  remove: 'Remove {name}', // read aloud on the ✕ of a row

  // What the page opens with: a name and its parts, [name, amount].
  first: { name: 'Sunday filter', parts: [['Ethiopia Guji', 180], ['Brazil Cerrado', 95], ['Sumatra Mandheling', 45]] },
  shelfStart: [
    { name: 'Morning espresso', parts: [['Brazil Cerrado', 240], ['Colombia Huila', 120], ['India Robusta', 40]] },
    { name: 'Slow cold brew', parts: [['Kenya Nyeri', 150], ['Guatemala Antigua', 150]] },
  ],
  // Offered while typing the name of a part.
  suggestions: ['Brazil Cerrado', 'Colombia Huila', 'Costa Rica Tarrazú', 'Ethiopia Guji', 'Guatemala Antigua', 'India Robusta', 'Kenya Nyeri', 'Rwanda Musasa', 'Sumatra Mandheling'],
};
