// 接口契约的请求体校验（zod）。响应类型见 contract-types.ts。
import { z } from 'zod';
import { ApiError } from './errors.js';

export const RegisterBody = z.object({
  username: z.string().max(200),
  password: z.string().max(200),
  confirmPassword: z.string().max(200),
});

export const LoginBody = z.object({
  username: z.string().max(200).optional().default(''),
  password: z.string().max(200).optional().default(''),
});

export const ListRoomsQuery = z.object({
  game: z.enum(['all', 'xiangqi', 'poker']).optional().default('all'),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(50).optional().default(10),
});

export const CreateRoomBody = z.object({ game: z.enum(['xiangqi', 'poker']) });

const SQUARE = z.string().regex(/^[a-i][0-9]$/);
export const MoveBody = z.object({ from: SQUARE, to: SQUARE, moveNumber: z.number().int().min(0) });

export const AddBotBody = z.object({ seat: z.number().int().min(0).max(8) });

export const PokerActionBody = z.object({
  handNo: z.number().int().min(1),
  action: z.enum(['fold', 'check', 'call', 'raise', 'allin']),
  amount: z.number().int().min(0).max(1_000_000).optional(),
});

const CARD = z.string().regex(/^[2-9TJQKA][shdc]$/);
const PIECE_TYPE = z.enum(['king', 'advisor', 'elephant', 'horse', 'rook', 'cannon', 'pawn']);
export const TestPositionBody = z.object({
  turn: z.enum(['red', 'black']),
  pieces: z
    .array(z.object({ square: SQUARE, side: z.enum(['red', 'black']), type: PIECE_TYPE, hidden: z.boolean() }))
    .min(2)
    .max(32),
});
export const TestFastForwardBody = z.object({ seconds: z.number().int().min(1).max(600) });
export const TestDeckBody = z.object({ cards: z.array(CARD).min(1).max(52) });
export const TestBotPolicyBody = z.object({ policy: z.enum(['default', 'check-call', 'fold']) });
export const TestBalancesBody = z.object({
  xiangqiScore: z.number().int().min(0).max(1_000_000_000).optional(),
  chipBalance: z.number().int().min(-1_000_000_000_000).max(1_000_000_000_000).optional(),
});

/** 按模式解析，不合格时抛 400 VALIDATION_FAILED。 */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const issue of r.error.issues) fields[issue.path.join('.') || '_'] = '格式不正确';
  throw new ApiError(400, 'VALIDATION_FAILED', '请求格式不正确', { fields });
}
