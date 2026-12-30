# ChessDrive

Turn any text, image or video into chess games. Then turn the games back into the exact same file.

![ChessDrive playing a hidden message as a chess game](docs/screenshot.png)

## The idea

1. A computer stores everything as 0s and 1s.
2. In chess, you can choose from many legal moves on every turn.
3. So give each legal move its own code, and let your data pick which move to play.

The finished games **are** your data. Replay them and you get the same 0s and 1s back.

## Example: the letter `A`

On a computer, `A` is `0100 0001`.

| Next bits | Player | Move with that code |
| --- | --- | --- |
| `0100` | White | c3 |
| `0001` | Black | a6 |

So the game `1. c3 a6` means `A`.

To read it back, replay the game and write down the code of each move: `0100 0001`. That is `A` again.

## How does a move get its code?

On every turn, the app:

1. Lists all the legal moves in a fixed order.
2. Numbers them, starting from 0.
3. Writes that number in 0s and 1s.

White's first turn has 20 legal moves: 8 pawns with 2 moves each, and 2 knights with 2 moves each. Here are some of them:

| Number | Move | Code |
| --- | --- | --- |
| 0 | a3 | `0000` |
| 1 | a4 | `0001` |
| 4 | c3 | `0100` |
| 9 | e4 | `1001` |

After every move the board changes, so the app makes a new list. Saving and reading make the same list, so they always agree.

## How much can one move store?

More legal moves means more bits:

| Legal moves | Bits per move |
| --- | --- |
| 2 | 1 |
| 4 | 2 |
| 8 | 3 |
| 16 | 4 |
| 32 | 5 |

- A normal turn has about 30 legal moves, so most moves store 4 or 5 bits.
- One letter takes about 2 moves.
- A 245 KB photo became 4,242 games.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer.

```
git clone https://github.com/gargshishirr/chessdrive.git
cd chessdrive
npm install
npm start
```

Then open http://localhost:4640.

## Use it

**Turn something into chess**

1. Type a message, or drop in an image, video or any file.
2. Press **Turn into chess** and watch the games play.
3. Press **Download chess file** to save them.

**Get it back**

1. Open the **Decode** tab.
2. Drop in the chess file. Your original appears, with every byte checked.

## Good to know

- The chess file is about 12 times bigger than the original, so this is for fun, not for saving space.
- Files can be up to 100 MB. That took about 45 seconds on an 8-core Mac.
- Every move is legal, but the play looks random because your data picks the moves.
- It is not a lock. Anyone with this app can read your games.
- Don't edit, delete or reorder the games, or the data can't be rebuilt.
- Everything runs in your browser. Nothing is uploaded.

## A small secret

Real files also store a name, a size and a check code, so their games are a little longer than the `A` example. They always start with a famous opening, and it tells you what is inside:

| Opening | Inside |
| --- | --- |
| Ruy Lopez (3. Bb5) | Text |
| Scotch Game (3. d4) | Text, compressed |
| Italian Game (3. Bc4) | File |
| Three Knights (3. Nc3) | File, compressed |

## Code

- `src/core`: the chess rules, and turning data into games and back
- `src/ui`: the page
- `npm test`: runs the tests

Chess pieces by [Alexis Luengas](https://github.com/LexLuengas/chessnut-pieces), Apache 2.0.
