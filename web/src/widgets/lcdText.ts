import type { TextAlign } from "../layout/types";

/** Characters per line of a character LCD when the layout doesn't say (the common 16×2 module). */
export const LCD_COLUMNS = 16;
export const LCD_MIN_COLUMNS = 4;
export const LCD_MAX_COLUMNS = 40;

/** The columns to draw: the layout's, kept to a sensible range. */
export function lcdColumns(columns: number | undefined): number {
  if (columns === undefined || !Number.isFinite(columns)) return LCD_COLUMNS;
  return Math.min(LCD_MAX_COLUMNS, Math.max(LCD_MIN_COLUMNS, Math.round(columns)));
}

/**
 * One line of a character LCD: exactly `columns` characters, the text placed by `align` and cut when
 * too long. Spaces are kept, so text can be laid out by hand (e.g. "GEAR        DOWN").
 */
export function lcdRow(text: string | undefined, columns: number, align: TextAlign): string[] {
  const chars = [...(text ?? "").replace(/[\r\n\t]/g, " ")].slice(0, columns);
  const room = columns - chars.length;
  const before = align === "right" ? room : align === "center" ? Math.floor(room / 2) : 0;
  return [...Array<string>(before).fill(" "), ...chars, ...Array<string>(room - before).fill(" ")];
}

/**
 * A line with a value: the text at the left and the value at the right edge, spaces between. The
 * value is kept whole (cut only when longer than the line); the text is cut to leave a space before it.
 * Without a value it's a plain line placed by `align` (lcdRow).
 */
export function lcdJustified(text: string | undefined, value: string | undefined, columns: number, align: TextAlign): string[] {
  if (!value) return lcdRow(text, columns, align);
  const clean = (s: string) => [...s.replace(/[\r\n\t]/g, " ")];
  const right = clean(value).slice(-columns);
  const room = columns - right.length;
  const left = clean(text ?? "").slice(0, Math.max(0, room - 1));
  return [...left, ...Array<string>(room - left.length).fill(" "), ...right];
}
