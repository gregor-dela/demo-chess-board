import type { ReactNode } from 'react'
import type { PieceColor, PieceSet, PieceType } from '../types/chess'
import { getPieceSymbol } from '../utils/chessUtils'

interface PieceGlyphProps {
  type: PieceType
  color: PieceColor
  pieceSet?: PieceSet
}

// Original silhouettes share a baseline and a turned foot. The outline doubles
// as the engraving color so even small captures read on a dark background.
const silhouettes: Record<PieceType, ReactNode> = {
  pawn: (
    <>
      <path d="M19 48Q26 42 26 34H23Q20 31 25 29A10 10 0 1 1 39 29Q44 31 41 34H38Q38 42 45 48Z" />
      <path d="M26 34H38" />
      <path d="M36 15Q42 26 30 30H36Q46 23 36 15M33 36Q33 41 28 47H42Q37 42 37 36Z" fill="currentColor" stroke="none" opacity=".18" />
    </>
  ),
  rook: (
    <>
      <path d="M12 11H21V19H27V11H37V19H43V11H52V24L45 30L46 42L50 48H14L18 42L19 30L12 24Z" />
      <path d="M14 25H50M19 30H45M18 42H46" />
      <path d="M39 31H44L45 41H37ZM18 43H46L49 47H15Z" fill="currentColor" stroke="none" opacity=".18" />
    </>
  ),
  knight: (
    <>
      <path d="M15 48C16 39 28 36 29 27L18 34Q14 37 10 32L8 28L19 14L18 7L26 11L31 6L34 11C48 13 54 28 50 48Z" />
      <path d="M34 12C45 19 46 32 43 40M21 21L24 19M13 29L14 28" fill="none" />
      <path d="M31 23C36 32 27 39 24 43H47V47H17C20 39 33 35 31 23" fill="currentColor" stroke="none" opacity=".18" />
    </>
  ),
  bishop: (
    <>
      <circle cx="32" cy="9" r="4" />
      <path d="M32 13C14 26 17 33 25 38L23 42L16 48H48L41 42L39 38C47 33 50 26 32 13Z" />
      <path d="M39 19L31 29M25 38H39M23 42H41" />
      <path d="M41 24Q41 33 27 37H38Q46 32 41 24M34 43H41L46 47H29Z" fill="currentColor" stroke="none" opacity=".18" />
    </>
  ),
  queen: (
    <>
      <path d="M9 19L22 30L19 13L28 27L32 9L36 27L45 13L42 30L55 19L46 39V43L49 48H15L18 43V39Z" />
      <circle cx="9" cy="19" r="3" />
      <circle cx="19" cy="13" r="3" />
      <circle cx="32" cy="9" r="3.5" />
      <circle cx="45" cy="13" r="3" />
      <circle cx="55" cy="19" r="3" />
      <path d="M18 39Q32 35 46 39M18 43H46" fill="none" />
      <path d="M32 28L35 31L32 34L29 31Z" fill="currentColor" stroke="none" />
      <path d="M17 35Q32 31 47 35L46 38Q32 34 18 38ZM19 44H45L47 47H17Z" fill="currentColor" stroke="none" opacity=".18" />
    </>
  ),
  king: (
    <>
      <path d="M29 22V15H24V9H29V4H35V9H40V15H35V22" />
      <path d="M32 18Q38 19 40 25C52 16 62 30 47 40L46 44L49 48H15L18 44L17 40C2 30 12 16 24 25Q26 19 32 18Z" />
      <path d="M24 25L28 33M40 25L36 33M17 40Q32 34 47 40M18 44Q32 40 46 44" fill="none" />
      <path d="M13 30Q17 36 32 34Q47 36 51 30L46 38Q32 33 18 38ZM18 45Q32 41 46 45L47 47H17Z" fill="currentColor" stroke="none" opacity=".18" />
    </>
  ),
}

export default function PieceGlyph({ type, color, pieceSet }: PieceGlyphProps) {
  if (pieceSet !== 'svg') return getPieceSymbol(type, color)

  const white = color === 'white'
  const outline = white ? '#131c2d' : '#f5efdf'
  return (
    <svg
      viewBox="0 0 64 64"
      width="1em"
      height="1em"
      className="pointer-events-none"
      aria-hidden="true"
      focusable="false"
      color={outline}
      fill={white ? '#fffcf2' : '#101a2d'}
      stroke={outline}
      strokeWidth={white ? 2.8 : 2.2}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {silhouettes[type]}
      <g transform={type === 'pawn' ? 'translate(6 0) scale(.8125 1)' : undefined}>
        <path d="M14 48H50L54 54V57H10V54Z" />
        <path d="M11 53H53V56H11Z" fill="currentColor" stroke="none" opacity=".22" />
      </g>
    </svg>
  )
}
