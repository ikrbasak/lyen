/** The logo as paths: the body and the piece in a box of 64, and the word in one of 288 by 104. */
export const mark = {
  body: 'M4 4h20v20a16 16 0 0 0 16 16h20v20H40A36 36 0 0 1 4 24z',
  piece: 'M28 4h32v32H40a12 12 0 0 1-12-12z',
  word: 'M100 4h11v50a11 11 0 0 0 11 11h3v11h-3a22 22 0 0 1-22-22zM132 26h11v28a11 11 0 0 0 11 11h11v-39h11v52a22 22 0 0 1-22 22h-16v-11h16a11 11 0 0 0 11-11v-2h-11a22 22 0 0 1-22-22zM230 58v-10a22 22 0 0 0-44 0v6a22 22 0 0 0 22 22h18v-11h-18a11 11 0 0 1-10.250-7zm-11-10h-22a11 11 0 0 1 22 0zM240 76v-50h22a22 22 0 0 1 22 22v28h-11v-28a11 11 0 0 0-11-11h-11v39z',
  /** Puts the mark in front of the word. */
  fit: 'transform="translate(-1.143 -1.143) scale(1.2857)"',
} as const;
