import type { PromotionPiece, Square } from '../types/chess'

export interface LessonReply {
  from: Square
  to: Square
}

export interface LessonTask {
  prompt: string
  from: Square
  to: Square
  promotion?: PromotionPiece
  fen?: string
  priorTargetOccurrences?: number
  reply?: LessonReply
}

export interface Lesson {
  title: string
  summary: string
  tasks: LessonTask[]
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export const LESSONS: Lesson[] = [
  {
    title: 'The pawn',
    summary: 'A pawn moves one square forward, two squares on its first move, captures diagonally, and promotes on the last rank.',
    tasks: [
      { prompt: 'Move the pawn to e4.', from: 'e2', to: 'e4', fen: START },
      { prompt: 'Move the pawn to d5.', from: 'd7', to: 'd5' },
      { prompt: 'Capture the opponent\'s pawn on d5.', from: 'e4', to: 'd5' },
      {
        prompt: 'Promote the pawn to a queen.',
        from: 'e7',
        to: 'e8',
        promotion: 'queen',
        fen: '7k/4P3/8/8/8/8/8/4K3 w - - 0 1',
      },
    ],
  },
  {
    title: 'The rook',
    summary: 'A rook moves any number of empty squares along a rank or a file.',
    tasks: [
      {
        prompt: 'Move the rook up the file to a4.',
        from: 'a1',
        to: 'a4',
        fen: '4k3/3p4/8/8/8/8/8/R3K3 w - - 0 1',
        reply: { from: 'e8', to: 'e7' },
      },
      { prompt: 'Move the rook along the rank to d4.', from: 'a4', to: 'd4', reply: { from: 'e7', to: 'e8' } },
      { prompt: 'Capture the pawn on d7.', from: 'd4', to: 'd7' },
    ],
  },
  {
    title: 'The knight',
    summary: 'A knight moves in an L: two squares one way and one square sideways. It can jump.',
    tasks: [
      {
        prompt: 'Move the knight to f3.',
        from: 'g1',
        to: 'f3',
        fen: '4k3/p7/8/8/7p/8/8/4K1N1 w - - 0 1',
        reply: { from: 'e8', to: 'e7' },
      },
      { prompt: 'Capture the pawn on h4.', from: 'f3', to: 'h4', reply: { from: 'e7', to: 'e8' } },
      { prompt: 'Move the knight to f5.', from: 'h4', to: 'f5' },
    ],
  },
  {
    title: 'The bishop',
    summary: 'A bishop moves any number of empty squares diagonally and stays on one square color.',
    tasks: [
      {
        prompt: 'Move the bishop to c4.',
        from: 'f1',
        to: 'c4',
        fen: '4k3/7p/8/8/8/8/p7/4KB2 w - - 0 1',
        reply: { from: 'e8', to: 'e7' },
      },
      { prompt: 'Capture the pawn on a2.', from: 'c4', to: 'a2' },
    ],
  },
  {
    title: 'The queen',
    summary: 'A queen moves as a rook and as a bishop.',
    tasks: [
      {
        prompt: 'Move the queen along the file to d4.',
        from: 'd1',
        to: 'd4',
        fen: '4k3/p7/8/8/8/8/8/3QK3 w - - 0 1',
        reply: { from: 'e8', to: 'f8' },
      },
      { prompt: 'Capture the pawn on a7.', from: 'd4', to: 'a7' },
    ],
  },
  {
    title: 'The king',
    summary: 'A king moves one square in any direction.',
    tasks: [
      {
        prompt: 'Move the king to e2.',
        from: 'e1',
        to: 'e2',
        fen: '4k3/8/8/8/8/8/P7/4K3 w - - 0 1',
        reply: { from: 'e8', to: 'e7' },
      },
      { prompt: 'Move the king to f3.', from: 'e2', to: 'f3', reply: { from: 'e7', to: 'e8' } },
      { prompt: 'Move the king to f2.', from: 'f3', to: 'f2' },
    ],
  },
  {
    title: 'Special moves',
    summary: 'En passant captures a pawn that has just moved two squares. Castling moves the king two squares toward a rook. A pawn promotes on the last rank.',
    tasks: [
      {
        prompt: 'Move the pawn two squares to d5.',
        from: 'd7',
        to: 'd5',
        fen: '4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1',
      },
      { prompt: 'Capture the pawn en passant on d6.', from: 'e5', to: 'd6' },
      {
        prompt: 'Castle kingside.',
        from: 'e1',
        to: 'g1',
        fen: '4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1',
      },
      {
        prompt: 'Castle queenside.',
        from: 'e1',
        to: 'c1',
        fen: '4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1',
      },
      {
        prompt: 'Promote the pawn to a queen.',
        from: 'e7',
        to: 'e8',
        promotion: 'queen',
        fen: '7k/4P3/8/8/8/8/8/4K3 w - - 0 1',
      },
    ],
  },
  {
    title: 'Check, checkmate, and stalemate',
    summary: 'Check attacks the king. Checkmate is check with no escape. Stalemate is no legal move and no check, so the game is drawn.',
    tasks: [
      {
        prompt: 'Give check: move the rook to a8.',
        from: 'a1',
        to: 'a8',
        fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1',
      },
      { prompt: 'The king is in check. Move it to e7.', from: 'e8', to: 'e7' },
      {
        prompt: 'Move the queen to c7 to stalemate the king.',
        from: 'b6',
        to: 'c7',
        fen: 'k7/8/1QK5/8/8/8/8/8 w - - 0 1',
      },
      {
        prompt: 'Play e4 to begin Scholar\'s mate.',
        from: 'e2',
        to: 'e4',
        fen: START,
        reply: { from: 'e7', to: 'e5' },
      },
      {
        prompt: 'Move the queen to h5.',
        from: 'd1',
        to: 'h5',
        reply: { from: 'b8', to: 'c6' },
      },
      {
        prompt: 'Move the bishop to c4.',
        from: 'f1',
        to: 'c4',
        reply: { from: 'g8', to: 'f6' },
      },
      { prompt: 'Capture on f7. Scholar\'s mate.', from: 'h5', to: 'f7' },
    ],
  },
  {
    title: 'Draws',
    summary: 'The game is drawn after 50 moves with no pawn move or capture, after the same position three times, or when neither side has enough material to mate.',
    tasks: [
      {
        prompt: 'Move the rook to h4. Fifty moves with no pawn move or capture is a draw.',
        from: 'h1',
        to: 'h4',
        fen: '4k3/8/8/8/8/8/8/4K2R w - - 99 80',
      },
      {
        prompt: 'Move the rook to a2. This position has now occurred three times.',
        from: 'a1',
        to: 'a2',
        fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1',
        priorTargetOccurrences: 2,
      },
      {
        prompt: 'Capture the rook on d2. King versus king is a draw.',
        from: 'e1',
        to: 'd2',
        fen: '4k3/8/8/8/8/8/3r4/4K3 w - - 0 1',
      },
      {
        prompt: 'Capture the knight on a3. A king and bishop versus a king is a draw.',
        from: 'c1',
        to: 'a3',
        fen: '4k3/8/8/8/8/n7/8/2B1K3 w - - 0 1',
      },
    ],
  },
]
