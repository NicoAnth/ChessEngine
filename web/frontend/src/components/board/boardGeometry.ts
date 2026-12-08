/**
 * Square coordinates on the displayed board, as fractions of the board (0-8),
 * so overlays scale with the board whatever its pixel size.
 */

export type Orientation = 'white' | 'black';

/** Column (0 = left) and row (0 = top) of a square like "e4" as displayed, or null. */
export function squareCell(square: string, orientation: Orientation): { col: number; row: number } | null {
  if (!/^[a-h][1-8]$/.test(square)) return null;
  const file = square.charCodeAt(0) - 97; // a = 0
  const rank = Number(square[1]) - 1; // 1 = 0
  return orientation === 'white' ? { col: file, row: 7 - rank } : { col: 7 - file, row: rank };
}

/** Centre of a square in board units (0-8 on each axis). */
export function squareCenter(square: string, orientation: Orientation): { x: number; y: number } | null {
  const cell = squareCell(square, orientation);
  return cell ? { x: cell.col + 0.5, y: cell.row + 0.5 } : null;
}
