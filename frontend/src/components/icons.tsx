// Иконки меню — простые SVG без отдельной библиотеки.
const paths: Record<string, string> = {
  sales: "M4 20h16M7 16v-4M12 16V7M17 16v-7",
  dashboard: "M3 3h7v7H3zM14 3h7v4h-7zM14 10h7v11h-7zM3 13h7v8H3z",
  workspace: "M3 7h18v13H3zM8 7V4h8v3M3 12h18",
  tasks: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2",
  tiers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5",
  projects: "M3 5h7l2 2h9v12H3z",
  templates: "M4 4h16v4H4zM4 12h7v8H4zM15 12h5v8h-5z",
  types: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13v7M13 16.5h7",
  dictionaries: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-5-6",
  regulations: "M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2zM4 17a2 2 0 0 1 2-2h12M8 7h6M8 11h6",
  audit: "M6 3h9l4 4v14H6zM9 12h7M9 16h7M9 8h3",
};

export function Icon({ name, size = 20 }: { name: keyof typeof paths | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={paths[name] ?? paths.dashboard} />
    </svg>
  );
}
