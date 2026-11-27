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
  const accent = role(layoutTheme, "accent");
  return {
    algorithm: theme.darkAlgorithm,
    token: {
      colorPrimary: accent,
      colorInfo: accent,
      colorLink: accent,
      colorSuccess: role(layoutTheme, "active"),
      colorWarning: role(layoutTheme, "processing"),
      colorError: role(layoutTheme, "rejected"),
      colorBgBase: role(layoutTheme, "background"),
      colorBgContainer: role(layoutTheme, "panel"),
      colorBgElevated: role(layoutTheme, "panel"),
      colorBorder: role(layoutTheme, "border"),
      colorBorderSecondary: role(layoutTheme, "border"),
      colorTextBase: role(layoutTheme, "text"),
      colorTextSecondary: role(layoutTheme, "muted"),
      fontFamily: FONT_FAMILY,
      fontSize: 14,
      borderRadius: RADIUS,
      borderRadiusLG: RADIUS,
      borderRadiusSM: RADIUS,
    },
    // The same shapes as the app (filled accent with the background as its text), in the layout's colors.
    components: { ...CONTROL_TOKENS, Button: buttonTokens(accent, role(layoutTheme, "background"), role(layoutTheme, "border")) },
  };
}
