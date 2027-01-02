const paths = {
  achieved: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 6-6',
  open: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  locked: 'M4 10h16v11H4zM7 10V7a5 5 0 0 1 10 0v3',
  pending: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  earned: 'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3Z',
  yes: 'M5 12l5 5L20 6',
  no: 'M6 6l12 12M18 6L6 18',
  attention: 'M12 5v9M12 18v1',
  alternative: 'M9 5v14M15 5v14',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  fit: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
};
export const mark = (k) =>
  `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${Object.hasOwn(paths, k) ? paths[k] : paths.open}"/></svg>`;

// Decorative marks accompany a label in the card or its accessible name.
export const seal = (state) =>
  state && Object.hasOwn(paths, state)
    ? `<span aria-hidden="true" class="jr-seal jr-${state}">${mark(state)}</span>`
    : '';
