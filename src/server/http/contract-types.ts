// 接口契约的类型（plan.md §4）。前后端共用；只含类型，不含运行时代码。

export type GameKind = 'xiangqi' | 'poker';
export type RoomMode = 'online' | 'ai';
export type RoomStatus = 'waiting' | 'playing' | 'ended' | 'closed';

export interface User {
  id: number;
  username: string;
  xiangqiScore: number;
  chipBalance: number;
}

export interface RoomRef {
  roomId: string;
  game: GameKind;
  mode: RoomMode;
  name: string;
  status: RoomStatus;
  activeGame: boolean;
  reconnectDeadline: string | null;
  url: string;
}

export interface MeResponse {
  user: User;
  currentRoom: RoomRef | null;
}

export interface LobbyRoom {
  roomId: string;
  name: string;
  game: GameKind;
  owner: { username: string; xiangqiScore: number | null };
  seats: { taken: number; max: 2 | 9; bots: number };
  status: 'waiting' | 'playing';
  joinNote: string | null;
  createdAt: string;
}

export interface LobbyPage {
  items: LobbyRoom[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

// ---------- 象棋 ----------
export type Side = 'red' | 'black';
export type PieceType = 'king' | 'advisor' | 'elephant' | 'horse' | 'rook' | 'cannon' | 'pawn';

export interface XqPlayer {
  username: string;
  isBot: boolean;
  xiangqiScore: number | null;
  connected: boolean;
  reconnectDeadline: string | null;
}

export interface XqPiece {
  square: string;
  side: Side;
  hidden: boolean;
  positionType: PieceType | null;
  type: PieceType | null;
}

export interface CapturedPiece {
  side: Side;
  type: PieceType;
  wasHidden: boolean;
}

export interface XqMove {
  n: number;
  side: Side;
  from: string;
  to: string;
  movedAs: PieceType;
  revealed: PieceType | null;
  captured: CapturedPiece | null;
  check: boolean;
}

export interface ScoreChange {
  before: number;
  after: number;
  delta: number;
}

export type XqResultReason = 'checkmate' | 'stalemate' | 'resign' | 'timeout' | 'disconnect' | 'bare-kings';

export interface XqResult {
  winner: Side | null;
  reason: XqResultReason;
  scored: boolean;
  scores: { red: ScoreChange; black: ScoreChange } | null;
}

export interface XiangqiState {
  game: 'xiangqi';
  roomId: string;
  name: string;
  mode: RoomMode;
  status: 'waiting' | 'playing' | 'ended' | 'closed';
  serverNow: string;
  you: { side: Side };
  players: { red: XqPlayer | null; black: XqPlayer | null };
  gameNo: number;
  board: XqPiece[];
  turn: Side;
  moveNumber: number;
  turnDeadline: string | null;
  inCheck: Side | null;
  legalMoves: Record<string, string[]> | null;
  lastMove: XqMove | null;
  moves: XqMove[];
  captured: { red: CapturedPiece[]; black: CapturedPiece[] };
  result: XqResult | null;
  rematch: { red: boolean; black: boolean };
}

// ---------- 德州扑克 ----------
export type PokerAction = 'fold' | 'check' | 'call' | 'raise' | 'allin';
export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export type HandRank =
  | 'straight-flush'
  | 'four-of-a-kind'
  | 'full-house'
  | 'flush'
  | 'straight'
  | 'three-of-a-kind'
  | 'two-pair'
  | 'one-pair'
  | 'high-card';

export interface SeatLastAction {
  action: PokerAction | 'sb' | 'bb';
  amount: number | null;
  auto: 'timeout' | 'left' | null;
}

export interface Seat {
  seat: number;
  kind: 'human' | 'bot';
  username: string;
  isOwner: boolean;
  chipBalance: number | null;
  connected: boolean;
  reconnectDeadline: string | null;
  waitingForNextHand: boolean;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  stack: number;
  streetBet: number;
  handBet: number;
  lastAction: SeatLastAction | null;
  holeCards: string[] | null;
}

export interface HandOptions {
  canFold: boolean;
  canCheck: boolean;
  callAmount: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  handRankName: string | null;
}

export interface HandView {
  handNo: number;
  dealerSeat: number;
  smallBlindSeat: number;
  bigBlindSeat: number;
  street: Street;
  board: string[];
  pot: number;
  currentBet: number;
  toActSeat: number | null;
  actionDeadline: string | null;
  yourOptions: HandOptions | null;
}

export interface HandResult {
  handNo: number;
  pot: number;
  showdown: boolean;
  winners: { seat: number; username: string; amount: number; rank: HandRank | null; bestCards: string[] | null }[];
  revealed: { seat: number; holeCards: string[]; rank: HandRank }[];
  you: { participated: boolean; delta: number; balanceBefore: number; balanceAfter: number } | null;
}

export interface PokerLogEntry {
  time: string;
  text: string;
}

export interface PokerState {
  game: 'poker';
  roomId: string;
  name: string;
  status: 'waiting' | 'playing' | 'closed';
  serverNow: string;
  ownerUsername: string;
  youAreOwner: boolean;
  blinds: { small: number; big: number };
  handAllowance: number;
  actionSeconds: number;
  you: { seat: number; chipBalance: number; waitingForNextHand: boolean };
  seats: (Seat | null)[];
  hand: HandView | null;
  lastHandResult: HandResult | null;
  nextHandAt: string | null;
  log: PokerLogEntry[];
}

export type RoomState = XiangqiState | PokerState;
