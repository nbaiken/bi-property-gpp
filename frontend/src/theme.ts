import { createTheme, type MantineColorsTuple } from "@mantine/core";

// Цифровая палитра брендбука BI Group (раздел 3.13):
// #27348B — цвет лого (основной), #1E1E4F — тёмный, #0922D6 — акцентный синий,
// #6767DB — фиолетовый, #4989E8 — голубой, #FBD1BA — персиковый акцент.
// Шрифт: Inter — ровные цифры и кириллица в таблицах (по брендбуку Gotham/Montserrat).
export const brand = {
  indigo: "#27348B",
  navy: "#1E1E4F",
  blue: "#0922D6",
  violet: "#6767DB",
  sky: "#4989E8",
  peach: "#FBD1BA",
};

const indigo: MantineColorsTuple = [
  "#eef0fa", "#dadeef", "#b2badf", "#8893cf", "#6572c2", "#4f5dba",
  "#27348b", "#212c77", "#1b2463", "#141b4f",
];
const royal: MantineColorsTuple = [
  "#e8ebff", "#cdd3ff", "#9aa5fd", "#6474fb", "#3a4cf9", "#1d34f8",
  "#0922d6", "#0619b0", "#04138c", "#020d69",
];
const peach: MantineColorsTuple = [
  "#fff3ec", "#fde5d8", "#fbd1ba", "#f6b38f", "#f2986b", "#ef8753",
  "#ee7d45", "#d46a36", "#bd5d2e", "#a54f24",
];

export const theme = createTheme({
  primaryColor: "indigo",
  primaryShade: { light: 6, dark: 4 },
  colors: { indigo, royal, peach },
  black: brand.navy,
  fontFamily: "Inter, 'Segoe UI', Roboto, Arial, sans-serif",
  headings: { fontFamily: "Inter, 'Segoe UI', Roboto, Arial, sans-serif", fontWeight: "700" },
  defaultRadius: "md",
  components: {
    Button: { defaultProps: { radius: "xl" } },
    Card: { defaultProps: { radius: "lg", withBorder: true } },
    Badge: { styles: { root: { textTransform: "none", fontWeight: 600 } } },
  },
});
