const PATHS = {
  back: 'M14.5 5l-7 7 7 7', next: 'M9.5 5l7 7-7 7', more: 'M5.5 12h.01M12 12h.01M18.5 12h.01', sort: 'M7 5v14M7 19l-3-3M7 19l3-3M13 7h8M13 12h6M13 17h4', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 104 0 2 2 0 00-4 0M7 17a2 2 0 104 0 2 2 0 00-4 0', find: 'M4.5 11a6.5 6.5 0 1013 0 6.5 6.5 0 00-13 0M16 16l4 4',
  card: 'M3 7.5A1.5 1.5 0 014.500 6h15A1.5 1.5 0 0121 7.5v9a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 16.5zM6.5 10.5h5M6.5 14h8', ok: 'M3.5 12a8.5 8.5 0 1017 0 8.5 8.5 0 00-17 0M8.3 12.3l2.6 2.6 4.9-5.3', cam: 'M4 8h3.5L9 5.5h6L16.500 8H20v11H4zM8.6 13a3.4 3.4 0 106.8 0 3.4 3.4 0 00-6.8 0', x: 'M6 6l12 12M18 6L6 18', down: 'M6 9l6 6 6-6', check: 'M5 12.5l4.5 4.5L19 7',
  tel: 'M6 4h3l1.5 4.5L8 10a12 12 0 006 6l1.500-2.5L20 15v3a2 2 0 01-2 2A14 14 0 014 6a2 2 0 012-2z', mail: 'M3 6h18v12H3zM3.5 7l8.5 6 8.5-6', map: 'M12 21s7-6.3 7-11.5a7 7 0 10-14 0C5 14.700 12 21 12 21zM9.5 9.5a2.5 2.5 0 105 0 2.5 2.5 0 00-5 0', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', web: 'M3.5 12a8.5 8.5 0 1017 0 8.5 8.5 0 00-17 0M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17',
  img: 'M4 5h16v14H4zM4 16l4.5-4.5L13 16l2.5-2.5L20 17.5M14.5 9h.01', cut: 'M12 20v-7M12 13L6 6M12 13l6-7M6 6v4M6 6h4M18 6v4M18 6h-4', cal: 'M4 6h16v14H4zM4 10.5h16M8.5 3.5V7M15.5 3.5V7', bin: 'M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13', turn: 'M19.5 12a7.5 7.5 0 11-2.5-5.6M17.5 3v4h-4', pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', plus: 'M12 5v14M5 12h14', exit: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9', undo: 'M8 5L4 9l4 4M4 9h10a5.5 5.5 0 010 11h-3',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" class={name === 'more' ? 'dots3' : undefined}>
    <path d={PATHS[name]} />
  </svg>
);
