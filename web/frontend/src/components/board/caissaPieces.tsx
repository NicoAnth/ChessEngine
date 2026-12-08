/**
 * The Caissa piece set (« Marbre, ardoise et bronze »): marble white, slate black,
 * bronze rings. One SVG per piece in assets/pieces/, rendered as <img> so each
 * file keeps its own ids. Plugged into react-chessboard through `options.pieces`
 * and reused by the promotion picker.
 */
import type { PieceRenderObject } from 'react-chessboard';
import wP from '../../assets/pieces/wP.svg';
import wN from '../../assets/pieces/wN.svg';
import wB from '../../assets/pieces/wB.svg';
import wR from '../../assets/pieces/wR.svg';
import wQ from '../../assets/pieces/wQ.svg';
import wK from '../../assets/pieces/wK.svg';
import bP from '../../assets/pieces/bP.svg';
import bN from '../../assets/pieces/bN.svg';
import bB from '../../assets/pieces/bB.svg';
import bR from '../../assets/pieces/bR.svg';
import bQ from '../../assets/pieces/bQ.svg';
import bK from '../../assets/pieces/bK.svg';

/** react-chessboard piece code ('wK', 'bP'…) → SVG url. */
export const PIECE_IMAGES: Record<string, string> = { wP, wN, wB, wR, wQ, wK, bP, bN, bB, bR, bQ, bK };

const PIECE_STYLE = {
  display: 'block',
  width: '96%',
  height: '96%',
  margin: '2%',
  filter: 'drop-shadow(0 3px 2px rgba(0, 0, 0, 0.28))',
  userSelect: 'none',
  pointerEvents: 'none',
} as const;

export const caissaPieces: PieceRenderObject = Object.fromEntries(
  Object.entries(PIECE_IMAGES).map(([code, src]) => [
    code,
    () => <img src={src} alt="" draggable={false} style={PIECE_STYLE} />,
  ]),
);
