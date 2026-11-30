import { createTheme, type MantineColorsTuple } from "@mantine/core";
import tokens from "@bi-education/design-system/tokens.json";

// Brand theme is derived entirely from the design-system tokens package.
// Updating colors/fonts/radii means bumping @bi-education/design-system and
// running `npm update` — no edits here. The 10-step scales map 1:1 onto
// Mantine color tuples.
const asTuple = (scale: string[]) => scale as unknown as MantineColorsTuple;

export const theme = createTheme({
  primaryColor: "brand",
  // index 6 of the indigo scale is #27348b — the BI logo mark color.
  primaryShade: { light: 6, dark: 6 },
  colors: {
    brand: asTuple(tokens.colors.indigo),
    royal: asTuple(tokens.colors.royal),
    slate: asTuple(tokens.colors.slate),
  },
  white: "#ffffff",
  black: tokens.colors.slate[9],

  fontFamily: tokens.fonts.sans, // Montserrat (replaced Gotham in v1.1.0)
  headings: {
    fontFamily: tokens.fonts.display, // Montserrat display
    fontWeight: "800",
  },

  defaultRadius: "md",
  radius: {
    xs: tokens.radius.xs,
    sm: tokens.radius.sm,
    md: tokens.radius.md,
    lg: tokens.radius.lg,
    xl: tokens.radius.xl,
  },

  // Cool, indigo-tinted elevation (never harsh black).
  shadows: {
    xs: tokens.shadows.xs,
    sm: tokens.shadows.sm,
    md: tokens.shadows.md,
    lg: tokens.shadows.lg,
    xl: tokens.shadows.xl,
  },

  components: {
    // Brand buttons are pills; brand cards are ~16px (lg).
    Button: { defaultProps: { radius: "xl" } },
    Card: { defaultProps: { radius: "lg" } },
  },
});
