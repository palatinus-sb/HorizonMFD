import { theme, type ThemeConfig } from "antd";

// The app's one look, after Star Citizen's launcher and website: deep navy panels, a light "holo" blue for
// everything you act on, and controls with a small radius and the bottom-right corner cut off (chamfer.ts).
// Every page except the layout widgets draws with these tokens; the viewer's chrome uses layoutTheme.ts instead.

/** The raw colors, for the few places that are not antd components (the page background in index.html). */
export const PALETTE = {
  background: "#08131c",
  surface: "#0d1c28",
  raised: "#122636",
  border: "#1f3a50",
  text: "#dce8f2",
  muted: "#8aa3b6",
  primary: "#5aaef4",
  /** Text on a filled primary button: dark, like the site's "Download". */
  onPrimary: "#06111a",
  /** Border of outlined controls (buttons, the home page's cards): blue-tinted, turning primary on hover. */
  controlBorder: "#2c5878",
  success: "#3fcf8e",
  warning: "#f0b23a",
  error: "#f2545b",
} as const;

export const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Corner radius, and how much of the bottom-right corner the chamfer cuts off (px). */
export const RADIUS = 4;
export const CHAMFER = 8;

/** Border width of the controls you act on (buttons, inputs, selects, checkboxes); cards and tables keep 1px. */
export const CONTROL_BORDER = 2;

/** The controls' border width, per antd component (a component token overrides the global lineWidth there). */
export const CONTROL_TOKENS = {
  Input: { lineWidth: CONTROL_BORDER },
  InputNumber: { lineWidth: CONTROL_BORDER },
  Select: { lineWidth: CONTROL_BORDER },
  Checkbox: { lineWidth: CONTROL_BORDER },
  Radio: { lineWidth: CONTROL_BORDER },
} satisfies ThemeConfig["components"];

/** The buttons and the colors shared by the app theme and the layout themes (layoutTheme.ts). */
export function buttonTokens(primary: string, onPrimary: string, border: string): NonNullable<ThemeConfig["components"]>["Button"] {
  return {
    primaryColor: onPrimary,
    primaryShadow: "none",
    defaultShadow: "none",
    dangerShadow: "none",
    defaultBg: "transparent",
    defaultBorderColor: border,
    defaultHoverBg: "transparent",
    defaultHoverBorderColor: primary,
    defaultHoverColor: primary,
    fontWeight: 600,
    lineWidth: CONTROL_BORDER,
  };
}

export const appTheme: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: PALETTE.primary,
    colorInfo: PALETTE.primary,
    colorSuccess: PALETTE.success,
    colorWarning: PALETTE.warning,
    colorError: PALETTE.error,
    colorLink: PALETTE.primary,
    colorBgBase: PALETTE.background,
    colorBgLayout: PALETTE.background,
    colorBgContainer: PALETTE.surface,
    colorBgElevated: PALETTE.raised,
    colorBorder: PALETTE.border,
    colorBorderSecondary: PALETTE.border,
    colorTextBase: PALETTE.text,
    colorTextSecondary: PALETTE.muted,
    fontFamily: FONT_FAMILY,
    fontSize: 14,
    borderRadius: RADIUS,
    borderRadiusLG: RADIUS,
    borderRadiusSM: RADIUS,
  },
  components: {
    ...CONTROL_TOKENS,
    Button: buttonTokens(PALETTE.primary, PALETTE.onPrimary, PALETTE.controlBorder),
    Layout: { headerBg: PALETTE.surface, headerHeight: 52, headerPadding: "0 16px", bodyBg: PALETTE.background },
    Menu: { itemBg: PALETTE.surface, horizontalLineHeight: "50px", itemSelectedColor: PALETTE.primary },
    Card: { headerFontSize: 13 },
  },
};
