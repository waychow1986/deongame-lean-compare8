# 系统现状：DeonGame 对战游戏大厅

> 本文只记录仓库代码中已有的事实，每条注明出处（仓库相对路径）。依据：交付 DLV-20261201-A9960465E059 V1（`.ai-delivery/features/001-v1/`）发布时分支上的代码。本次交付之前仓库只有 `README.md`，本文为首次建立。

## 1. 概览

- 系统是一个网页对战游戏大厅，提供账号（注册、登录、退出）、大厅与房间，以及两个游戏：中国象棋盲棋（揭棋）和德州扑克。出处：`package.json`（`description`）、`public/lobby.html`、`src/server/http/app.ts`。
- 一个 Node.js 进程同时提供网页、REST 接口（`/api`）和实时推送（Socket.IO，`/socket.io`）。出处：`src/server/http/app.ts`、`src/server/realtime/socket.ts`、`docs/deployment.json`（服务 `web`）。
- 房间和进行中的对局只保存在进程内存中（`RoomRegistry`），不写数据库；账号、会话、象棋积分、德州筹码余额和结算幂等记录保存在 PostgreSQL（依赖 `game-db`）。因此服务只能单实例运行，进程重启后所有房间和进行中的对局丢失。出处：`src/server/rooms/registry.ts`、`src/server/db/schema.ts`、`docs/deployment.json`（`description`：“只能单实例运行”）、`docs/dependencies.json`（`purpose`）。

## 2. 技术栈与版本

| 项 | 版本 | 出处 |
|---|---|---|
| Node.js | `>=22`；镜像 `node:22-bookworm-slim` | `package.json`（`engines`）、`Dockerfile` |
| TypeScript | `~6.0`（锁定 6.0.3） | `package.json`、`package-lock.json` |
| Express | `^5.3.0`（5.3.0） | 同上 |
| Socket.IO / socket.io-client | `^4.8.4`（4.8.4） | 同上 |
| pg（node-postgres） | `^8.23.1`（8.23.1） | 同上 |
| zod | `^4.6.7`（4.6.7） | 同上 |
| cookie-parser | `^1.4.7`（1.4.7） | 同上 |
| esbuild（前端打包） | `^0.28.2`（0.28.2） | 同上、`scripts/build-client.mjs` |
| Vitest（单元、集成测试） | `^5.1.2`（5.1.2） | 同上 |
| Playwright（端到端测试） | `1.65.1` | 同上 |
| ESLint / typescript-eslint | `^9.39.5` / `^8.74.0` | 同上、`eslint.config.js` |
| PostgreSQL（依赖 `game-db` 推荐容器） | `postgres:16` | `docs/dependencies.json` |

- 模块格式为 ESM（`"type": "module"`）；服务端按 `NodeNext` 编译到 `dist/server`，前端按 `Bundler` 解析、由 esbuild 打包到 `public/js/`（不入库，见 `.gitignore`）。出处：`package.json`、`tsconfig.json`、`tsconfig.build.json`、`tsconfig.client.json`、`scripts/build-client.mjs`、`.gitignore`。
- 前端没有使用框架：原生 TypeScript 直接操作 DOM，页面为 `public/*.html` 静态文件加每页一个脚本。出处：`src/client/pages/*.ts`、`public/*.html`。
- 口令哈希使用 Node.js 内置 `crypto.scrypt`；随机数（房间号、洗牌、暗子打乱）使用 `crypto.randomInt`。出处：`src/server/auth/password.ts`、`src/server/rooms/registry.ts`、`src/server/games/poker/cards.ts`、`src/server/games/xiangqi/setup.ts`。

## 3. 目录与模块

| 路径 | 作用 | 出处 |
|---|---|---|
| `src/server/main.ts` | 进程入口：读配置、建连接池、建表、启动 HTTP，处理 SIGTERM/SIGINT 优雅退出 | 该文件 |
| `src/server/config.ts` | 只从环境变量读配置 | 该文件 |
| `src/server/log.ts` | JSON 行日志 | 该文件 |
| `src/server/clock.ts` | 可注入时钟（`systemClock`、测试用 `FakeClock`） | 该文件 |
| `src/server/db/` | 连接池与建表（`pool.ts`、`schema.ts`）、账号（`users.ts`）、会话（`sessions.ts`） | 目录内文件 |
| `src/server/auth/` | 口令哈希（`password.ts`）、会话令牌（`session.ts`）、注册校验（`validate.ts`） | 目录内文件 |
| `src/server/http/` | Express 应用（`app.ts`）、各组路由、请求体校验（`contract.ts`，zod）、前后端共用的接口类型（`contract-types.ts`）、错误（`errors.ts`）、页面路由（`pages.ts`）、测试造数入口（`test-hooks.ts`） | 目录内文件 |
| `src/server/realtime/` | Socket.IO 鉴权、订阅与推送（`socket.ts`）、Cookie 解析（`cookie.ts`） | 目录内文件 |
| `src/server/rooms/` | 房间表与串行队列（`registry.ts`）、房间接口（`types.ts`）、具名截止时间（`deadlines.ts`）、象棋房间（`xiangqi-room.ts`）、德州房间（`poker-room.ts`） | 目录内文件 |
| `src/server/games/xiangqi/` | 盲棋棋盘坐标（`board.ts`）、开局布局（`setup.ts`）、走法与将军（`rules.ts`）、对局引擎（`game.ts`）、按观看者裁剪（`view.ts`）、电脑（`bot.ts`） | 目录内文件 |
| `src/server/games/poker/` | 牌与洗牌（`cards.ts`）、牌型评估（`evaluator.ts`）、一手牌状态机（`hand.ts`）、按观看者裁剪（`view.ts`）、电脑（`bot.ts`） | 目录内文件 |
| `src/server/services/` | 象棋计分（`xiangqi-scoring.ts`）、德州余额结算（`poker-settlement.ts`）、结算失败重试（`settle-retry.ts`） | 目录内文件 |
| `src/client/common/` | 接口调用、弹窗、格式化、Socket 连接、提示、顶栏 | 目录内文件 |
| `src/client/pages/` | 页面脚本：`login`、`register`、`lobby`、`xiangqi`、`poker` | 目录内文件、`scripts/build-client.mjs` |
| `public/` | 页面 HTML 与 CSS（`public/css/`）；构建后的 `public/js/` | 目录内文件 |
| `test/unit/`、`test/integration/` | Vitest 单元测试、连接真实数据库的集成测试 | 目录内文件、`vitest*.config.ts` |
| `e2e/` | Playwright 端到端用例（每条验收标准一个文件 `acNN-*.spec.ts`）与夹具 | 目录内文件 |
| `deploy/probe/game-db.sh` | 依赖 `game-db` 的探测脚本 | 该文件、`docs/dependencies.json` |
| `docs/dependencies.json`、`docs/deployment.json` | 依赖声明、部署声明 | 文件本身 |

## 4. 命令

| 命令 | 内容 | 出处 |
|---|---|---|
| `npm ci --no-audit --no-fund` | 安装依赖 | `.ai-delivery/features/001-v1/runtime/deployment.json`（`developerSetupCommands`） |
| `npm run lint` | `tsc --noEmit`（服务端+测试、前端两套配置）后 `eslint .` | `package.json` |
| `npm run build` | `tsc -p tsconfig.build.json`（输出 `dist/server`）+ `node scripts/build-client.mjs`（输出 `public/js`） | `package.json` |
| `npm test` | Vitest 单元测试（`test/unit/**/*.test.ts`） | `package.json`、`vitest.config.ts` |
| `npm run test:integration` | Vitest 集成测试（`test/integration/**/*.test.ts`，串行，超时 30 秒），需要 `AIDH_DEP_GAME_DB_*` 指向真实 PostgreSQL | `package.json`、`vitest.integration.config.ts`、`test/integration/support/harness.ts` |
| `npm run test:e2e` | Playwright 端到端用例，需要 `AIDH_SERVICE_WEB_URL`（被测服务地址）与 `AIDH_SECRET_TEST_HOOKS_TOKEN` | `package.json`、`e2e/playwright.config.ts`、`e2e/support/fixtures.ts` |
| `npm run dev` | 构建后启动 `node dist/server/main.js` | `package.json` |
| `npm start` | `node dist/server/main.js` | `package.json` |

## 5. 配置、依赖与部署

### 5.1 环境变量

| 变量 | 用途 | 出处 |
|---|---|---|
| `PORT` | 监听端口，默认 8080 | `src/server/config.ts`、`Dockerfile` |
| `AIDH_DEP_GAME_DB_ADDRESS` | 数据库 `主机:端口`（无端口时 5432），必填 | `src/server/config.ts` |
| `AIDH_DEP_GAME_DB_DATABASE` / `_USERNAME` / `_PASSWORD` | 数据库名、用户、口令，必填 | `src/server/config.ts` |
| `AIDH_DEP_GAME_DB_SSLMODE` | `require` 时启用 TLS（校验证书），其他值或缺省为不加密 | `src/server/config.ts`、`src/server/db/pool.ts` |
| `AIDH_DEP_GAME_DB_AUTH_MODE` | 只支持 `credential` 或不设，其他值启动失败 | `src/server/config.ts` |
| `AIDH_SECRET_TEST_HOOKS_TOKEN` | 设置时挂载测试造数入口 `/api/test/*`；不设时这些入口不存在 | `src/server/config.ts`、`src/server/http/app.ts` |
| `DG_LOG_SILENT` | 为 `1` 时只输出 fatal 日志 | `src/server/log.ts` |

- 代码中不含连接信息或机密，全部来自环境变量。出处：`src/server/config.ts`（文件头注释与实现）。

### 5.2 外部依赖

- `game-db`（PostgreSQL）：唯一的外部依赖。推荐形态为平台容器 `postgres:16`（端口 5432、存储 2Gi、以 999:999 运行），dev 与 test 环境都用真实实例；接入字段 ADDRESS、DATABASE、USERNAME、PASSWORD（机密）、SSLMODE。探测脚本 `deploy/probe/game-db.sh` 用 python3 标准库完成 PostgreSQL 握手与 SCRAM 认证并执行查询。出处：`docs/dependencies.json`、`deploy/probe/game-db.sh`。
- 应用机密 `TEST_HOOKS_TOKEN`：只用于 dev、test 环境，非必需。出处：`docs/dependencies.json`（`secrets`）。
- 连接池：最多 10 个连接，连接超时 10 秒；启动时在咨询锁 `pg_advisory_lock(80420261)` 下执行建表语句。出处：`src/server/db/pool.ts`。

### 5.3 部署

- 服务 `web`：用 `Dockerfile` 构建，端口 8080，健康检查 `/healthz`，对外暴露。出处：`docs/deployment.json`。
- 镜像两阶段构建：`npm ci` → `npm run build` → `npm prune --omit=dev`；运行阶段 `NODE_ENV=production`、`USER 10001`、`CMD node dist/server/main.js`。出处：`Dockerfile`、`.dockerignore`。
- `/healthz`：执行 `SELECT 1`，成功返回 `{"status":"ok"}`，失败返回 503 `{"status":"db-unavailable"}`。出处：`src/server/http/app.ts`。
- 测试身份 `TEST_HOOKS_TOKEN`：端到端用例、冒烟与核验调用造数入口时放在请求头 `X-Test-Hooks-Token`；测试账号不预置，用例自行注册 `t_` 开头的账号，用完经造数入口删除。出处：`docs/deployment.json`（`testIdentities`）、`e2e/support/fixtures.ts`。
- 错误日志规则：结构化字段 `level` 为 `error`/`fatal` 记为高严重度；`warn` 在 5 分钟内达到 20 条记为低严重度；`FATAL ERROR:` 文本记为高严重度。出处：`docs/deployment.json`（`operations.errorLogRules`）。

## 6. 数据模型

### 6.1 数据库（启动时执行，只用 `IF NOT EXISTS`；没有迁移版本管理）

出处：`src/server/db/schema.ts`、`src/server/db/pool.ts`（`migrate`）。

| 表 | 列 | 说明 |
|---|---|---|
| `users` | `id` bigint 自增主键；`username` text；`username_key` text（唯一索引）；`password_hash` text；`xiangqi_score` integer 默认 1000，`CHECK (>= 0)`；`chip_balance` bigint 默认 1000（无下限）；`created_at` | `username_key` 为用户名转小写，用于不区分英文大小写判重（`src/server/auth/validate.ts`、`src/server/db/users.ts`） |
| `sessions` | `token_hash` text 主键（会话令牌的 SHA-256 十六进制）；`user_id` 外键（删除用户时级联删除）；`created_at`；`expires_at` | 索引 `sessions_user_id_idx` |
| `settlements` | `id` text 主键（幂等键）；`kind` `'xiangqi'`/`'poker'`；`detail` jsonb；`created_at` | 结算幂等记录 |

- 结算幂等键：象棋 `xq:<房间号>:<局号>`；德州一手结束 `pk:<房间号>:<手号>`；德州中途离开者 `pk:<房间号>:<手号>:<用户编号>`。同一键再次结算时返回首次结算的结果，不重复修改积分或余额。出处：`src/server/rooms/xiangqi-room.ts`（`finish`）、`src/server/rooms/poker-room.ts`（`endHand`、`settleLeaver`）、`src/server/services/xiangqi-scoring.ts`、`src/server/services/poker-settlement.ts`。
- `detail` 内容：象棋为 `{result:{winner,reason}, red, black, accounts:[{userId,before,after,delta}]}`；德州为 `{roomId, handNo, pot 或 reason:'left', accounts:[...]}`。出处：同上两个 services 文件与调用处。

### 6.2 内存模型（不落库）

- `RoomRegistry`：`rooms`（房间号→房间）、`userRoom`（用户→所在房间，一人同一时间只在一个房间）、每个房间一条串行 Promise 队列、`presence`（用户→观看自己房间的 Socket 连接集合）。房间号为 10 位小写字母数字。出处：`src/server/rooms/registry.ts`。
- 象棋房间：成员（最多 2 名真人）、红黑座位（真人或电脑 `bot`）、引擎 `XiangqiEngine`（90 格棋盘、着法、被吃子、结果）、局号、再来一局标记、掉线集合、截止时间。出处：`src/server/rooms/xiangqi-room.ts`、`src/server/games/xiangqi/game.ts`。
- 德州房间：9 个座位（真人或电脑）、房主、当前一手 `PokerHand`、手号、庄家位、本手参加者、上一手结果、最近 30 条牌局记录、掉线集合、超时集合、截止时间。出处：`src/server/rooms/poker-room.ts`、`src/server/games/poker/hand.ts`。
- 截止时间 `Deadlines`：按名字（`turn`、`action`、`nextHand`、`reconnect:<用户>`）登记，只用一个定时器调度到最近的到期时间，到期回调排进房间队列执行。出处：`src/server/rooms/deadlines.ts`。

## 7. 接口

### 7.1 通用约定

出处：`src/server/http/app.ts`、`src/server/http/auth-routes.ts`、`src/server/http/errors.ts`、`src/server/http/contract.ts`。

- 所有响应带 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: same-origin`；不发送 `X-Powered-By`；`trust proxy` 开启。
- `/api/*` 响应带 `Cache-Control: no-store`；请求体 JSON 上限 32kb。
- CSRF：`/api/*` 下除 GET/HEAD/OPTIONS 外的请求必须带 `X-Requested-With: deongame`，否则 403 `CSRF_REJECTED`。
- 错误体：`{"error":{"code","message","details?"}}`；请求体格式不合格时 400 `VALIDATION_FAILED`（`details.fields` 为字段→提示）；未登录 401 `UNAUTHENTICATED`；房间不存在 404 `ROOM_NOT_FOUND`；不是房间成员 403 `NOT_IN_ROOM`；未知接口 404 `NOT_FOUND`；未处理异常 500 `INTERNAL`（记 error 日志）。
- 鉴权：Cookie `dg_session`（`httpOnly`、`secure`、`sameSite=lax`、`path=/`、有效期 30 天）；服务端只存令牌的 SHA-256。出处：`src/server/auth/session.ts`、`src/server/db/sessions.ts`。
- 接口类型定义在 `src/server/http/contract-types.ts`，前端经 `tsconfig.client.json` 共用。

### 7.2 账号（`src/server/http/auth-routes.ts`）

| 方法与路径 | 行为 |
|---|---|
| `POST /api/auth/register` | 体 `{username,password,confirmPassword}`；用户名 3～16 个字符（中文、英文字母、数字、下划线），密码 6～32 位，两次一致（`src/server/auth/validate.ts`）；成功 201 `{user}`，不建立会话；用户名（不区分英文大小写）已占用 409 `USERNAME_TAKEN`；格式不对 400 `VALIDATION_FAILED` 带各字段提示 |
| `POST /api/auth/login` | 体 `{username,password}`；未填写 400 `MISSING_FIELDS`；用户名不存在或口令错误统一 401 `INVALID_CREDENTIALS`（“用户名或密码错误”，用户不存在时也做一次哈希比较）；成功 200 `{user}` 并设置 Cookie；同时删除该用户的其他会话，并断开其其他实时连接（推送 `session:ended`，原因 `replaced`），即每个账号只保留最新一次登录 |
| `POST /api/auth/logout` | 删除当前会话、清除 Cookie、断开该用户实时连接（原因 `logged-out`），204 |
| `GET /api/me` | 需登录；返回 `{user:{id,username,xiangqiScore,chipBalance}, currentRoom: RoomRef 或 null}` |

- 口令哈希格式 `scrypt$N$r$p$盐$哈希`，N=16384、r=8、p=1、64 字节，比较用 `timingSafeEqual`。出处：`src/server/auth/password.ts`。

### 7.3 大厅与房间（`src/server/http/room-routes.ts`，均需登录）

| 方法与路径 | 行为 |
|---|---|
| `GET /api/rooms?game=all\|xiangqi\|poker&page=&pageSize=` | 大厅列表，`pageSize` 1～50（默认 10），按创建时间新的在前；返回 `{items,page,pageSize,total}` |
| `POST /api/rooms` | 体 `{game:'xiangqi'\|'poker'}`；建联机房间，创建者成为第一个成员；201 `{room}` |
| `POST /api/xiangqi/ai-games` | 建人机象棋房间并立即开局；201 `{room}` |
| `POST /api/rooms/:roomId/join` | 加入；房间不存在或已关闭、已满时 409 `ROOM_FULL`（`details.reason` 为 `closed`/`full`）；已在本房间时直接返回 |
| `POST /api/rooms/:roomId/leave` | 离开，204 |
| `GET /api/rooms/:roomId/state` | 当前用户视角的房间快照（`XiangqiState` 或 `PokerState`） |

- 一人一房：已在别的房间时建房、加入返回 409 `ALREADY_IN_ROOM`，`details.currentRoom` 给出所在房间。出处：`src/server/rooms/registry.ts`（`assertFree`）。
- 房间名固定为“<房主用户名>的房间”。出处：`src/server/rooms/xiangqi-room.ts`、`src/server/rooms/poker-room.ts`（`join`）。
- 大厅列出：象棋只列联机、等待对手中的房间；德州列出未关闭且未坐满 9 人的房间（含牌局进行中，提示“加入后从下一手开始”）。人机房间不列出。出处：两个房间文件的 `lobbyEntry`。
- 同一房间的所有变更都经房间串行队列执行，执行后把快照推给房间里每个人并（300 毫秒合并）通知大厅。出处：`src/server/rooms/registry.ts`（`run`、`afterChange`、`lobbyChanged`）。

### 7.4 象棋（`src/server/http/xiangqi-routes.ts`，均需登录且为房间成员）

| 方法与路径 | 行为 |
|---|---|
| `POST /api/rooms/:roomId/xiangqi/moves` | 体 `{from,to,moveNumber}`（坐标 ICCS `a0`～`i9`）；不是象棋房间 409 `WRONG_GAME`；对局不在进行 409 `GAME_NOT_ACTIVE`；没轮到 409 `NOT_YOUR_TURN`；`moveNumber` 与当前不符 409 `STALE_MOVE`；违规 422 `ILLEGAL_MOVE`（`details.reason` 为 `NOT_OWN_PIECE`/`HIDDEN_PATTERN`/`PIECE_PATTERN`/`OWN_PIECE_AT_TARGET`/`SELF_CHECK`/`FLYING_GENERAL`）；成功返回最新快照 |
| `POST /api/rooms/:roomId/xiangqi/resign` | 认输，返回快照 |
| `POST /api/rooms/:roomId/xiangqi/rematch` | 对局结束后请求再来一局；未结束 409 `GAME_NOT_ENDED` |

- 结算重试期间（见 §8.3）走棋、认输、离开返回 409 `GAME_NOT_ACTIVE`“对局已结束，正在结算，请稍候”。对局进行中离开房间返回 409 `GAME_IN_PROGRESS`（需先认输）。出处：`src/server/rooms/xiangqi-room.ts`。
- 快照 `XiangqiState`：`players`、`board`（暗子只给 `positionType`，`type` 恒为 `null`）、`turn`、`moveNumber`、`turnDeadline`、`inCheck`、`legalMoves`（只在轮到本人时给出）、`lastMove`、`moves`（新的在前）、`captured`、`result`、`rematch`、`serverNow`。出处：`src/server/http/contract-types.ts`、`src/server/rooms/xiangqi-room.ts`（`state`）、`src/server/games/xiangqi/view.ts`。

### 7.5 德州扑克（`src/server/http/poker-routes.ts`，均需登录且为房间成员）

| 方法与路径 | 行为 |
|---|---|
| `POST /api/rooms/:roomId/poker/bots` | 体 `{seat:0..8}`；房主在等待开始时加入电脑玩家 |
| `DELETE /api/rooms/:roomId/poker/bots/:seat` | 房主在等待开始时移除电脑玩家 |
| `POST /api/rooms/:roomId/poker/start` | 房主开始；在座不足 2 人 409 `NOT_ENOUGH_PLAYERS` |
| `POST /api/rooms/:roomId/poker/actions` | 体 `{handNo, action:'fold'\|'check'\|'call'\|'raise'\|'allin', amount?}`；`raise` 的 `amount` 为“加注到”的本轮总额 |

- 错误码：`WRONG_GAME`、`NOT_OWNER`(403)、`NOT_WAITING`、`TABLE_FULL`、`SEAT_TAKEN`、`SEAT_EMPTY`、`STALE_HAND`、`NOT_YOUR_TURN`（均 409），行动不合规 422 `INVALID_ACTION`（`details.reason` 为 `CANNOT_CHECK`/`NOTHING_TO_CALL`/`RAISE_TOO_SMALL`/`RAISE_EXCEEDS_STACK`/`RAISE_NOT_ALLOWED`）。出处：`src/server/rooms/poker-room.ts`、`src/server/games/poker/hand.ts`。
- 快照 `PokerState`：`blinds`、`handAllowance`、`actionSeconds`、`seats`（底牌只给本人，摊牌时亮出未弃牌者）、`hand`（含 `yourOptions` 与当前牌型名，只在轮到本人时给出）、`lastHandResult`（含本人 `delta`、`balanceBefore`、`balanceAfter`）、`nextHandAt`、`log`。出处：`src/server/http/contract-types.ts`、`src/server/rooms/poker-room.ts`（`state`）、`src/server/games/poker/view.ts`。

### 7.6 实时推送（Socket.IO，`src/server/realtime/socket.ts`）

- 路径 `/socket.io`，握手时用 Cookie `dg_session` 鉴权，失败返回错误 `UNAUTHENTICATED`；ping 间隔与超时各 10 秒；不提供客户端脚本（`serveClient:false`）。
- 客户端→服务端：`lobby:watch`（订阅大厅）、`room:watch {roomId}`（订阅自己所在房间；不是成员时回 `room:gone`）。
- 服务端→客户端：`room:state`（按用户裁剪的快照）、`lobby:changed`、`me:changed {user}`（积分/余额变化）、`session:ended {reason:'logged-out'|'replaced'}`（随后断开）。
- 在线状态：用户在其房间的所有连接断开时按掉线处理，第一个连接重新订阅时按重连处理。出处：`src/server/rooms/registry.ts`（`attach`、`detach`）。

### 7.7 页面路由（`src/server/http/pages.ts`）

- `/`：已登录跳 `/lobby`，否则 `/login`。`/login`、`/register` 公开。`/lobby`、`/xiangqi/:roomId`、`/poker/:roomId` 需登录，未登录 302 到 `/login?notice=auth-required`。页面 `Cache-Control: no-store`。
- 静态资源：`/css`（缓存 1 小时）、`/js`（缓存 5 分钟）。出处：`src/server/http/app.ts`。

### 7.8 测试造数入口（`src/server/http/test-hooks.ts`）

- 只在设置了 `AIDH_SECRET_TEST_HOOKS_TOKEN` 时挂载在 `/api/test`；请求头 `X-Test-Hooks-Token` 不符时一律 404；只能操作 `t_` 开头的测试账号，以及真人成员全是测试账号的房间（否则 403 `NOT_TEST_ACCOUNT`）。
- 入口：`POST /rooms/:roomId/fast-forward`（所有截止时间提前 1～600 秒）、`PUT /rooms/:roomId/xiangqi/position`（布置局面）、`GET /rooms/:roomId/xiangqi/hidden`（读取暗子真实身份）、`PUT /rooms/:roomId/poker/next-deck`（指定下一手牌序）、`PUT /rooms/:roomId/poker/bot-policy`（`default`/`check-call`/`fold`）、`PUT /users/:username/balances`（设置积分与余额）、`DELETE /users/:username`（移出房间并删除账号）。

## 8. 业务规则（按代码）

### 8.1 账号

- 新账号象棋积分 1000、德州筹码余额 1000（表默认值）。象棋积分与筹码余额是两个独立字段。出处：`src/server/db/schema.ts`。
- 没有找回密码、修改资料、管理后台等接口。出处：`src/server/http/` 下全部路由文件。

### 8.2 盲棋（揭棋）

- 开局：将帅明摆在 `e0`/`e9`；每方 15 枚非将帅棋子的类型用 Fisher–Yates（`crypto.randomInt`）打乱，背面朝上放在本方 15 个非将帅原始位置上，不跨阵营。出处：`src/server/games/xiangqi/setup.ts`、`src/server/games/xiangqi/board.ts`。
- 暗子按所在原始位置的类型走（`movementType`）；暗子在仕位只能在九宫内斜走一格；暗子兵不能横走。走完一步（含吃子）立即翻开。出处：`src/server/games/xiangqi/rules.ts`、`src/server/games/xiangqi/game.ts`（`play`）。
- 明子按真实身份走；明士不受九宫限制（斜走一格），明象不受河界限制（走田、塞象眼仍判）；将帅只在九宫内；兵过河后可横走。出处：`src/server/games/xiangqi/rules.ts`（`pseudoTargets`）。
- 被吃的暗子在 `captured` 中给出真实身份并标 `wasHidden`，对双方可见。出处：`src/server/games/xiangqi/game.ts`、`src/server/rooms/xiangqi-room.ts`（`state`）。
- 会使本方被将军或将帅照面的着法被拒绝；暗子攻击按位置类型计算。出处：`src/server/games/xiangqi/rules.ts`（`checkMove`、`isAttacked`）。
- 终局：每步后对轮到的一方判定——无合法着且被将军为 `checkmate`、无合法着未被将军为 `stalemate`（均判对方胜）；棋盘只剩两个将帅为和棋 `bare-kings`。另有 `resign`、`timeout`、`disconnect`。代码中没有其他和棋规则（例如重复局面、步数上限、子力不足）。出处：`src/server/games/xiangqi/game.ts`（`judge`）。
- 联机房间：房主执红；第二人加入即开局；第三人 409 `ROOM_FULL`。人机房间：玩家执红，电脑执黑，建房即开局。等待对手时房主离开、或对局结束后任一方离开，房间关闭。出处：`src/server/rooms/xiangqi-room.ts`（`join`、`leave`）。
- 再来一局：联机需双方都请求，新局红黑互换；人机请求后立即开新局。出处：`src/server/rooms/xiangqi-room.ts`（`requestRematch`）。
- 计时：真人每步 60 秒，超时判负；掉线后 60 秒内重新订阅房间可继续，超时判负（`disconnect`）。出处：`src/server/rooms/xiangqi-room.ts`（`MOVE_SECONDS`、`RECONNECT_SECONDS`、`afterTurnChange`、`armReconnect`）。
- 电脑：思考延迟 0.8～1.5 秒；只读取裁剪后的棋盘（看不到暗子身份），对每个合法着按吃子价值、将军/将死/困毙、落点是否受攻击打分，加少量随机，取最高分（一层搜索）。出处：`src/server/games/xiangqi/bot.ts`、`src/server/rooms/xiangqi-room.ts`。

### 8.3 象棋计分

- 只有联机且双方都是真人的对局计分：胜 +10；负 -10，最低为 0；和棋不变。人机对局 `scored:false`，不写库。出处：`src/server/services/xiangqi-scoring.ts`（`scoreAfter`）、`src/server/rooms/xiangqi-room.ts`（`finish`）。
- 计分在一个事务中完成：先插入幂等记录，再 `FOR UPDATE` 锁两人账号并更新积分。出处：`src/server/services/xiangqi-scoring.ts`。
- 结算写库失败时按同一幂等键后台重试，间隔 1、2、5、10、30 秒，之后每 30 秒，直到成功；连续 5 次失败时记 `settle_stuck` 错误日志。重试期间对局停在“结算中”（不计时、不给出结果），成功后才结束并推送。出处：`src/server/services/settle-retry.ts`、`src/server/rooms/xiangqi-room.ts`（`finish`）。

### 8.4 德州扑克

- 无限注，小盲 10、大盲 20；每手每位玩家的额度固定为 1000（`HAND_ALLOWANCE`），与账号余额无关，本手下注总额不超过 1000。出处：`src/server/games/poker/hand.ts`。
- 同桌 2～9 个座位（真人加电脑）；房主只能在等待开始时加入、移除电脑玩家，电脑依次命名“电脑 1”“电脑 2”…（取最小未用编号）。出处：`src/server/rooms/poker-room.ts`（`MAX_SEATS`、`addBot`、`removeBot`、`start`）。
- 一手流程：庄家位每手顺时针移到下一位在座者；两人时庄家下小盲，三人以上庄家左边下小盲、再左边下大盲；从小盲起发两轮底牌；翻牌前从大盲左边开始行动，翻牌后从庄家左边第一位能行动者开始；每条街发牌前烧一张；只剩一人未弃牌时直接赢；能行动者不超过 1 人时自动发完公共牌摊牌。出处：`src/server/games/poker/hand.ts`。
- 加注：最小加注额为上一次完整加注的大小（翻牌后首次下注至少 20）；不足一个完整加注的全下不重新开放加注权。出处：`src/server/games/poker/hand.ts`（`options`、`act`）。
- 摊牌：7 选 5 枚举评估，只比点数不比花色（A-2-3-4-5 为最小顺子）；按投入额分层计算主池与边池，同牌力平分，零头从庄家左边第一位赢家起逐一分配。出处：`src/server/games/poker/evaluator.ts`、`src/server/games/poker/hand.ts`（`showdown`）。
- 结算：一手结束时每位真人的 `赢回 - 投入` 在一个事务中计入 `chip_balance`，余额无下限，可以为负；余额为零或负的玩家照常参加。中途离开按弃牌处理并立即按自己的幂等键结算本手投入。结算失败的重试与象棋相同；重试期间这一手停在结束状态、不给出结果、不排下一手。出处：`src/server/services/poker-settlement.ts`、`src/server/rooms/poker-room.ts`（`endHand`、`settleLeaver`）。
- 一手结算后 5 秒自动开始下一手；在座不足 2 人时回到等待开始。牌局进行中加入的玩家从下一手开始参加。出处：`src/server/rooms/poker-room.ts`（`NEXT_HAND_SECONDS`、`nextHand`、`join`）。
- 计时：每次行动 30 秒，超时能过牌就过牌，否则弃牌。掉线 60 秒内回来可继续；超过 60 秒，这一手剩下的行动轮到时立即按超时处理，并在下一次一手结束后离座（不在一手中时同样在下一次一手结束后离座；房间处于等待开始时留在座位上）。出处：`src/server/rooms/poker-room.ts`（`ACTION_SECONDS`、`RECONNECT_SECONDS`、`schedule`、`reconnectExpired`、`nextHand`）。
- 离开：房主离开时房主转交给最早入座的真人；没有真人时房间关闭。出处：`src/server/rooms/poker-room.ts`（`removeHuman`）。
- 电脑：思考延迟 0.6～1.2 秒；只读取自己的底牌与公开信息；翻牌前按起手牌分档估计胜率（按对手数扣减），翻牌后用 300 次蒙特卡洛估计胜率；胜率 > 0.75 且可加注时加注到“当前最高注 + 2/3 底池”（到上限时全下），否则能过牌就过牌，胜率高于底池赔率则跟注，否则弃牌。电脑行动被拒时按超时处理。出处：`src/server/games/poker/bot.ts`、`src/server/games/poker/view.ts`（`botView`）、`src/server/rooms/poker-room.ts`（`botAct`）。

## 9. 前端页面

- 页面：`/login`、`/register`、`/lobby`、`/xiangqi/:roomId`、`/poker/:roomId`，各自加载 `public/js/<页面>.js`。出处：`public/*.html`、`scripts/build-client.mjs`。
- 接口调用统一带 `X-Requested-With: deongame`；收到 401 `UNAUTHENTICATED` 跳到 `/login?notice=auth-required`。出处：`src/client/common/api.ts`。
- 顶栏显示用户名、象棋积分、德州筹码余额（千分位，负数带 `-` 并加 `neg` 样式）与“退出登录”，订阅 `me:changed` 实时更新。出处：`src/client/common/topbar.ts`、`src/client/common/format.ts`。
- 登录页提示：`registered`、`auth-required`、`logged-out`、`replaced`。出处：`src/client/pages/login.ts`。
- 大厅：两张游戏卡（“中国象棋（盲棋）”：创建房间、和电脑对战；“德州扑克”：创建房间），可加入房间表格（按游戏筛选、每页 10 个、上一页/下一页），订阅 `lobby:changed` 刷新；用户已在某个房间时顶部横幅提供“回到对局/回到房间”，掉线时显示重连剩余秒数。出处：`public/lobby.html`、`src/client/pages/lobby.ts`。
- 倒计时按服务端 `serverNow` 校正。出处：`src/client/common/format.ts`（`ServerTime`）。
- 象棋页与德州页通过 `room:watch` 订阅快照、`GET /api/rooms/:roomId/state` 拉取快照，并调用 §7.4、§7.5 的接口。出处：`src/client/pages/xiangqi.ts`、`src/client/pages/poker.ts`。
- 以电脑浏览器布局为主；窄屏只有少量 `@media`（`max-width` 600/760/900px）缩放与单列处理，没有专门的手机布局。出处：`public/css/style.css`、`public/css/lobby.css`、`public/css/xiangqi.css`、`public/css/poker.css`。

## 10. 约定

- 日志：JSON 行 `{"time","level","msg",...}`，info/debug 写 stdout，warn/error/fatal 写 stderr；只记用户编号、房间编号、事件名（`event` 字段，如 `auth.login`、`room.created`、`xiangqi.ended`、`poker.hand_ended`、`settle_stuck`），不记用户名、口令、Cookie、牌面或暗子身份。出处：`src/server/log.ts` 及各调用处。
- 暗子身份与他人底牌只在服务端引擎内，离开引擎的唯一出口是按观看者裁剪的 `view.ts`。出处：`src/server/games/xiangqi/view.ts`、`src/server/games/poker/view.ts`。
- 时间经可注入的 `Clock` 获取，单元测试用 `FakeClock`；电脑思考延迟可用 `botDelayFactor` 设为 0。出处：`src/server/clock.ts`、`src/server/http/app.ts`、`src/server/rooms/registry.ts`。
- 请求体用 zod 校验（`parse`），失败统一 400 `VALIDATION_FAILED`。出处：`src/server/http/contract.ts`。
- 用户可见文案均为简体中文。出处：`src/server/http/errors.ts`、`src/server/games/xiangqi/rules.ts`、`public/*.html`。

## 11. 测试

- 单元测试（`test/unit/`）：注册校验与口令、假时钟、盲棋走法规则、裁剪与电脑、德州牌型评估、一手牌状态机、电脑决策。出处：`test/unit/**`。
- 集成测试（`test/integration/`）：起真实服务连接真实 PostgreSQL，覆盖账号、大厅与象棋房间、德州房间、负数余额、计时与掉线，以及通过包装连接池注入写库失败的结算重试。出处：`test/integration/*.test.ts`、`test/integration/support/harness.ts`。
- 端到端（`e2e/`）：`ac01`～`ac19` 每条验收标准一个用例文件，对已部署服务运行（2 个 worker、不重试、单用例超时 120 秒）。出处：`e2e/*.spec.ts`、`e2e/playwright.config.ts`。

## 12. 已知限制（代码现状）

- 房间与对局只在内存，进程重启丢失；不支持多实例。出处：`src/server/rooms/registry.ts`、`docs/deployment.json`。
- 数据库结构只靠启动时的 `CREATE ... IF NOT EXISTS`，没有迁移版本管理；以后改列需要另行处理。出处：`src/server/db/schema.ts`。
- 会话 Cookie 固定带 `secure`，只能经 HTTPS（或浏览器视为安全的 localhost）使用。出处：`src/server/http/auth-routes.ts`。
- 象棋和棋只有“只剩将帅”一种判定。出处：`src/server/games/xiangqi/game.ts`。
- 过期的会话记录不会被主动清理（查询时按 `expires_at` 过滤），只在同一用户再次登录（删除其全部旧会话）或退出登录（删除当前会话）时删除。出处：`src/server/db/sessions.ts`。
