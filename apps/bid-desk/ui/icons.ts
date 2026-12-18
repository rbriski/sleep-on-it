const paths = {
  search: "M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  flow: "M4 4h6v6H4z M14 14h6v6h-6z M10 7h4q3 0 3 3v4 M4 17h6 M7 14v6",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  copy: "M8 8h12v13H8z M4 16V3h12",
  docs: "M4 3h10l6 6v12H4z M14 3v6h6 M8 13h8 M8 17h6",
  check: "M5 12l4.5 4.5L19 7",
  right: "M5 12h14 M13 6l6 6-6 6",
  next: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6",
  add: "M5 12h14 M12 5v14",
  save: "M12 3v12 M7 10l5 5 5-5 M4 16v4h16v-4",
  shine: "M10 3C9 10 8 11 2 12c6 1 7 2 8 9 1-7 2-8 8-9-6-1-7-2-8-9z M19 2v6 M16 5h6",
  settings:
    "M3 7h3 M12 7h9 M3 17h9 M18 17h3 M12 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M18 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  flag: "M6 22V4c5-4 8 4 14 0v10c-6 4-9-4-14 0",
  retry: "M4 10a8 8 0 1 1 1 7 M4 4v6h6",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2",
  edit: "M3 21l5-1L21 7l-4-4L4 16z M14 6l4 4",
  close: "M6 6l12 12 M18 6L6 18",
};
export const icon = (key: keyof typeof paths) =>
  `<svg class="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="${paths[key]}"/></svg>`;
export const logo = `<svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#2449d2"/><path fill="#b7d4ff" d="M6 10l20-4v5L6 15z"/><path fill="white" d="M6 17l20-4v8L6 25z"/></svg>`;
