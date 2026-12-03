// PROTOTYPE - NOT FOR PRODUCTION
// Question: does Tac-Tik played online feel right and fun, like at the table?
// Date: 2026-11-29
// Every tuning value lives here, each with value, min, max and step. The game reads them live
// through tune.<name> (index.html); the tweak panel, an add-on, writes them back here.
window.CONFIG = {
  seed: 1, // every gameplay random call reads rng(), seeded from this (or ?seed= in the address)
  volume: { value: 0.5, min: 0, max: 1, step: 0.05 },
  // Rules (from the Tac-Tik rulebook; every player online must use the same file)
  holesPerSeat: { value: 18, min: 12, max: 24, step: 1 },   // track holes per colour (guessed: the rulebook gives no count)
  startOffset: { value: 5, min: 1, max: 10, step: 1 },      // where the start hole sits on each side, in holes from the corner
  handSize: { value: 5, min: 3, max: 6, step: 1 },          // cards dealt to each player per round with 4 or 6 players (asked for: 5; rulebook: 4)
  handSize2: { value: 6, min: 4, max: 8, step: 1 },         // cards per round with 2 players (rulebook: 6, no exchange)
  holesPerSeat6: { value: 14, min: 10, max: 18, step: 1 },  // track holes per colour on the 6-player hexagon board (guessed)
  discardAll: { value: 1, min: 0, max: 1, step: 1 },        // 1: no move and no pawn on the track = throw the whole hand, else one card (asked for) · 0: always one card (rulebook)
  // Bots
  botDelay: { value: 0.9, min: 0.1, max: 3, step: 0.1 },    // seconds a bot "thinks" before playing
  botNoise: { value: 6, min: 0, max: 40, step: 1 },         // random points added to each bot option: higher = more human mistakes
  botEatWeight: { value: 1.0, min: 0, max: 3, step: 0.1 },  // how much a bot values sending an opponent home
  botJokerCost: { value: 6, min: 0, max: 30, step: 1 },     // points a bot loses by spending its Joker (keeps it for later)
  // Feel
  hop: { value: 1.1, min: 0, max: 3, step: 0.1 },             // how high a pawn hops per hole, in pawn radii
  flyTime: { value: 0.55, min: 0.1, max: 1.5, step: 0.05 },    // seconds a captured pawn takes to sail back to its camp
  tapPhone: { value: 36, min: 18, max: 60, step: 2 },         // tap radius on phones, in game pixels (the board is small there)
  toastTime: { value: 1.6, min: 0.5, max: 4, step: 0.1 },    // seconds the big "your turn" sign stays
  passTime: { value: 0.8, min: 0.2, max: 2, step: 0.1 },     // seconds a passed card takes to fly to the partner
  animStep: { value: 0.11, min: 0.03, max: 0.4, step: 0.01 }, // seconds per hole when a pawn moves
  takeoverWait: { value: 9, min: 3, max: 60, step: 1 },       // online: seconds a bot turn can stall before another player runs it
};

// The Tac-Tik online server (the same one the phone app uses), so web and app players share rooms.
// Empty: the server on this computer (ws://localhost:3000, or the address the page came from).
// Once the server is online, put its address here, e.g. 'wss://tac-tik.onrender.com'.
window.SERVER_URL = '';
window.SERVER_PORT = 3000;
