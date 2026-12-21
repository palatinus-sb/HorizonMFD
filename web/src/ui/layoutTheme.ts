import { theme, type ThemeConfig } from "antd";
import { DEFAULT_THEME, resolveColor, type ThemeRole } from "../layout/theme";
import { buttonTokens, CONTROL_TOKENS, FONT_FAMILY, RADIUS } from "./theme";

/** A role's color as antd can use it: resolved one level, and never a CSS variable (antd derives shades from it). */
function role(layoutTheme: Record<string, string> | undefined, key: ThemeRole): string {
  const color = resolveColor(`var(--theme-${key})`, layoutTheme);
  return color === undefined || color.includes("var(") ? DEFAULT_THEME[key] : color;
}

/**
 * The antd theme for the viewer's and editor's own controls (toolbars, page tabs, banners), from the layout's
 * theme, so they match the layout they sit on. Hover and active shades are derived from these by antd.
 */
export function antThemeFor(layoutTheme: Record<string, string> | undefined): ThemeConfig {
  // The viewer's highlight is the active color; surfaces are derived from the background by the dark algorithm.
  const active = role(layoutTheme, "active");
  const frame = role(layoutTheme, "frame");
  const background = role(layoutTheme, "background");
  return {
    // Not on top of the app theme: its explicit surfaces (colorBgLayout, colorBgElevated…) would win over the ones
    // derived from the layout's background, and the page selector, tooltips and notices would stay app-navy.
    inherit: false,
    algorithm: theme.darkAlgorithm,
    token: {
      colorPrimary: active,
      colorInfo: active,
      colorLink: active,
      colorSuccess: role(layoutTheme, "success"),
      colorWarning: role(layoutTheme, "processing"),
      colorError: role(layoutTheme, "rejected"),
      colorBgBase: background,
      colorBorder: frame,
      colorBorderSecondary: frame,
      colorTextBase: role(layoutTheme, "text"),
      colorTextSecondary: role(layoutTheme, "muted"),
      fontFamily: FONT_FAMILY,
      fontSize: 14,
      borderRadius: RADIUS,
      borderRadiusLG: RADIUS,
      borderRadiusSM: RADIUS,
    },
    // The same shapes as the app (filled active color with the background as its text), in the layout's colors.
    components: {
      ...CONTROL_TOKENS,
      Button: buttonTokens(active, background, frame),
      // The current page in the standby color (the layout's buttons' resting color), not the highlight.
      Segmented: { itemSelectedBg: role(layoutTheme, "standby"), itemSelectedColor: background },
    },
  };
}

/** On top of antThemeFor, for the viewer's page selector: its arrow buttons highlight in the standby color too. */
export function pageNavTheme(layoutTheme: Record<string, string> | undefined): ThemeConfig {
  return { components: { Button: buttonTokens(role(layoutTheme, "standby"), role(layoutTheme, "background"), role(layoutTheme, "frame")) } };
}
