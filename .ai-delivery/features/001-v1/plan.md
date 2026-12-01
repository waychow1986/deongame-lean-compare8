# DeonGame V1 编码计划

## 0. 依据与范围

- 依据：已确认的意图第 3 版（AC1～AC19、Q1～Q5 人的答案）、已接受的规格 `spec.md`（FR-001～FR-072、假设 A-01～A-09、观感检查点 LF-001～LF-013）、已批准的原型 `prototype/`（第 3 轮，R1～R13 已定）、项目宪章。
- 仓库现状：只有 `README.md` 与平台文件，没有已有代码、持续集成、部署脚本或基础设施定义，也没有 `.ai-delivery/system-current.md`。本计划从零新建全部代码，不改任何已有行为。
- 本次只做规格写明的内容；规格“范围外边界”列出的建议（提和、长将、登录限流、中途加电脑、手机适配等）一律不做。
- 本计划已随附写出（属于编码计划，实现中改动它们要以 `replan` 结束）：
  - `docs/dependencies.json`：依赖声明（一个依赖 `game-db`，一个应用机密 `TEST_HOOKS_TOKEN`）；
  - `deploy/probe/game-db.sh`：`game-db` 的探测脚本；
  - `docs/deployment.json`：部署声明（一个服务 `web`、`testIdentities`、`operations.errorLogRules`）；
  - `.ai-delivery/features/001-v1/runtime/deployment.json`：开发者命令。

## 1. 架构与技术选型

每个选择都按“满足需求的最简单做法”，括号里是它指回的需求或约束。

| 决定 | 做法 | 理由与出处 |
|---|---|---|
| 服务形态 | **一个** Node.js 服务 `web`：同一进程、同一端口 8080 提供网页、REST 接口 `/api/*` 和实时推送 `/socket.io/*` | 需求只有一个网页产品；单服务最简单（宪章“最简单架构”）。 |
| 语言与运行时 | TypeScript（`strict`），Node.js 22 LTS（`engines.node >=22`；Agent Pod 实际为 Node 26，代码只用两者都有的能力） | 平台预装 Node；一种语言覆盖前后端与测试。 |
| Web 框架 | Express 5 + `cookie-parser`；输入校验用 `zod` | 成熟、依赖少；宪章“验证输入”。 |
| 实时推送 | Socket.IO 4（服务端 `socket.io`，前端 `socket.io-client` 打包进页面） | FR-034“一方走完另一方立刻看到”、FR-011 列表自动更新、FR-045 对方掉线提示都需要服务端推送；测试环境经平台 HTTPS 网关转发，是否透传 WebSocket 升级无法在本环境确认，Socket.IO 在 WebSocket 不通时自动退回 HTTP 长轮询，两种情况都能工作（见 §9 假设 H-1）。 |
| 命令与推送分工 | **所有操作走 REST**（注册、登录、建房、走棋、下注……），Socket.IO **只推送**：每次房间状态变化，服务端给房间里每个人推一份“按观看者裁剪过”的完整快照 | 接口契约集中在 REST，curl/集成测试/核验都能直接调用；全量快照避免前后端增量同步出错；裁剪在服务端完成，保证 FR-022、FR-058 的“任何对局信息里也查不到”。 |
| 房间与对局状态 | 只在进程内存中（`RoomRegistry`），每个房间的操作串行执行（每房间一个 Promise 队列） | 对局是短期状态，规格没有要求服务重启后恢复对局；单进程内存是最简单做法。代价：服务重启时进行中的对局丢失（§9 风险 R-2）。因此服务只能单实例（部署声明 `description` 已写明）。 |
| 长期数据 | PostgreSQL 16（依赖 `game-db`，平台以容器运行），驱动 `pg` | AC11、AC14 要求积分和余额在重新登录、换房间后保持；账号要长期保留。 |
| 结构迁移 | 启动时执行内置的 `schema.sql`（只用 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`），本次没有迁移框架 | 从零新建、只有 3 张表，最简单。 |
| 口令 | Node 内置 `crypto.scrypt`（N=16384, r=8, p=1, 16 字节随机盐, 64 字节输出），比较用 `timingSafeEqual` | 宪章“凭据保留在服务端”；不引入原生依赖。 |
| 登录会话 | 32 字节随机令牌放在 Cookie `dg_session`（`HttpOnly; Secure; SameSite=Lax; Path=/`，30 天），库里只存令牌的 SHA-256 | AC2；Cookie 不能被页面脚本读取。`localhost` 是安全上下文，`Secure` Cookie 在本地 Playwright 中可用。 |
| 前端 | 不用前端框架：5 个 HTML 页面外壳 + 各页 TypeScript 模块，用 `esbuild` 打包到 `public/js/`；样式沿用原型第 3 轮 `style.css`（复制后删除“原型：切换状态”面板与 `.tbd` 标记样式） | 原型本身就是原生 HTML/CSS/JS，沿用它最省事、最贴近已批准的观感（LF-001～LF-013）。 |
| 游戏规则 | 纯函数引擎：`src/server/games/xiangqi/*`、`src/server/games/poker/*`，不依赖网络与数据库，单元测试全覆盖 | AC6～AC10、AC12～AC14 的规则正确性主要靠单元测试证明。前端不含规则引擎，可走落点由服务端算好下发（FR-031）。 |
| 电脑对手 | 服务端内置：象棋 `xiangqi/bot.ts`，德州 `poker/bot.ts`；**只读取和真人同样裁剪过的快照**，拿不到暗子身份和别人的底牌 | AC5、AC15；公平性 FR-022、FR-058。 |
| 计时 | 每个房间一个 `Deadlines` 对象（每步/每次行动时限、掉线重连时限、下一手开始），用注入的 `clock.now()` 和 `setTimeout` 调度到最近的到期时间 | FR-043、FR-044、FR-052、FR-064、FR-065；可注入时钟让单元测试不用真等。 |
| 日志 | 自写的 JSON 行日志（`src/server/log.ts`）：`{"time","level","msg",...}`，`level` 取 `debug/info/warn/error/fatal`；只记用户编号与房间编号，不记用户名、口令、Cookie、牌面或暗子身份 | 宪章“绝不记录 secret 或客户内容”；部署声明的 `errorLogRules` 按这个写法识别。 |

不引入的东西：Redis、消息队列、前端框架、ORM、第二个服务。

## 2. 改哪些文件与顺序

### 2.1 目录结构（全部新建）

```
package.json / package-lock.json   依赖锁定；scripts 见 §8.2
tsconfig.json                      服务端与测试的类型检查（strict，module NodeNext）
tsconfig.build.json                服务端构建（只含 src/server，输出 dist/）
tsconfig.client.json               前端（lib dom）
eslint.config.js                   typescript-eslint 推荐规则
vitest.config.ts                   单元测试：test/unit/**
vitest.integration.config.ts       集成测试：test/integration/**（串行，单线程）
Dockerfile / .dockerignore         服务 web 的镜像（§7.3）
scripts/build-client.mjs           esbuild 打包前端
src/server/
  main.ts                          入口：读配置 → 连库并建表 → 启动 HTTP + Socket.IO → 优雅退出
  config.ts                        只从环境变量读取：PORT（缺省 8080）、AIDH_DEP_GAME_DB_*、AIDH_SECRET_TEST_HOOKS_TOKEN
  log.ts                           JSON 行日志
  clock.ts                         Clock 接口（now()、setTimeout），生产用系统时钟，测试用假时钟
  db/pool.ts  db/schema.ts（建表 SQL 内嵌为字符串，构建产物无需另外复制 .sql）  db/users.ts  db/sessions.ts
                                   （结算的幂等写入放在 services/*，没有单独的 db/settlements.ts）
  auth/password.ts  auth/session.ts  auth/validate.ts（FR-002 规则）
  http/app.ts                      Express 装配、错误处理、安全响应头
  http/contract.ts                 接口契约的 zod 请求模式（§4）
  http/contract-types.ts           接口契约的 TypeScript 类型（前后端共用，前端只引用这一个文件）
  http/context.ts                  路由共用的依赖（库、时钟、推送、房间表）
  http/errors.ts                   ApiError(code, status, message, details) 与统一错误体
  http/pages.ts                    页面路由与未登录跳转（FR-007）
  http/auth-routes.ts  http/room-routes.ts  http/xiangqi-routes.ts  http/poker-routes.ts
  http/test-hooks.ts               测试造数入口（§6.4），未配置令牌时不挂载
  realtime/socket.ts               Socket.IO：Cookie 鉴权、房间订阅、在线状态、推送
  realtime/cookie.ts               握手 Cookie 解析
  rooms/types.ts                   Room、Hub、RoomContext 接口
  rooms/registry.ts                房间表、一人一房（FR-014）、大厅列表（FR-011、FR-012）、房间队列
  rooms/deadlines.ts               房间计时器
  rooms/xiangqi-room.ts            象棋房间状态机（联机/人机、开局、再来一局、掉线、结算）
  rooms/poker-room.ts              德州房间状态机（座位、电脑、开始、每手循环、掉线、离开、结算）
  games/xiangqi/board.ts           坐标（ICCS）、初始位置、位置类型
  games/xiangqi/setup.ts           随机布局（FR-021），随机源可注入
  games/xiangqi/rules.ts           走法生成、将军、照面、合法着
  games/xiangqi/game.ts            一局的引擎状态：走棋、翻开、吃子亮身份、终局判定
  games/xiangqi/view.ts            按观看者裁剪快照（不含暗子身份）
  games/xiangqi/bot.ts             电脑走棋
  games/poker/cards.ts             牌、洗牌（crypto.randomInt），可注入牌序
  games/poker/evaluator.ts         7 选 5 牌型评估与比较
  games/poker/hand.ts              一手牌的状态机：盲注、发牌、下注轮、摊牌、分池
  games/poker/view.ts              底牌可见性、当前牌型、电脑可见信息（座位与一手的快照组装在 rooms/poker-room.ts）
  games/poker/bot.ts               电脑行动
  services/xiangqi-scoring.ts      AC11/AC19 计分（事务 + 幂等）
  services/poker-settlement.ts     AC14 余额结算（事务 + 幂等）
  services/settle-retry.ts         结算写库失败时按同一幂等键在后台重试到成功（实现中拆出，ai-review 修复）
src/client/
  common/api.ts  common/socket.ts  common/topbar.ts  common/toast.ts  common/dialog.ts  common/format.ts
  pages/login.ts  pages/register.ts  pages/lobby.ts  pages/xiangqi.ts  pages/poker.ts
public/
  login.html  register.html  lobby.html  xiangqi.html  poker.html   页面外壳（结构取自原型）
  css/style.css                    取自原型第 3 轮 style.css（公共样式）
  css/lobby.css  css/xiangqi.css  css/poker.css   各页面原型内联样式，按页面分文件
  js/                              构建产物（.gitignore）
test/unit/xiangqi/*.test.ts  test/unit/poker/*.test.ts  test/unit/auth/*.test.ts  test/unit/rooms/*.test.ts
test/unit/clock.test.ts
test/integration/*.test.ts  test/integration/support/*.ts
e2e/playwright.config.ts  e2e/support/*.ts  e2e/*.spec.ts
docs/dependencies.json  docs/deployment.json  deploy/probe/game-db.sh   （本计划已写出）
```

### 2.2 实现顺序（每步按验收标准在本地 `git commit`）

| 序 | 内容 | 覆盖 | 完成标志 |
|---|---|---|---|
| 1 | 脚手架：package.json、tsconfig、eslint、vitest、esbuild、`config.ts`、`log.ts`、`db/*` 建表、`/healthz`、Dockerfile | 部署前提 | `npm run lint && npm run build && npm test` 通过；本地连 dev 库启动后 `/healthz` 返回 200 |
| 2 | 账号：口令、会话、注册/登录/退出/`/api/me`、页面路由与跳转、登录页、注册页、公共顶栏 | AC1、AC2 | 单元 + 集成 + e2e `ac01`、`ac02` 通过 |
| 3 | 房间表与大厅：建房、加入、离开、列表筛选分页、一人一房、Socket.IO 鉴权与大厅推送、大厅页 | AC3、AC4（房间部分） | e2e `ac03` 通过 |
| 4 | 象棋引擎（测试先行）：布局、位置类型走法、翻开、明子走法与放宽、吃暗子亮身份、将军/照面、将死/困毙/只剩将帅 | AC6～AC10 | `test/unit/xiangqi` 全部通过 |
| 5 | 象棋联机房间：等待对手、开局、走棋推送、认输、结算计分、再来一局、计时、掉线与重连；象棋页面 | AC4、AC10、AC11、AC16～AC18（象棋） | 集成 + e2e `ac04`、`ac06`～`ac11`、`ac16`～`ac18` 象棋部分通过 |
| 6 | 人机象棋：电脑走棋、不计分 | AC5、AC19 | e2e `ac05`、`ac19` 通过 |
| 7 | 德州引擎（测试先行）：牌型评估、一手牌状态机、下注规则、分池 | AC12～AC14 | `test/unit/poker` 全部通过 |
| 8 | 德州房间：座位、电脑玩家、开始、自动下一手、结算到余额、计时、掉线、离开；德州页面 | AC12～AC16、AC18（德州） | 集成 + e2e `ac12`～`ac16`、`ac18` 德州部分通过 |
| 9 | 测试造数入口补全、e2e 全量、观感对照原型逐页截图检查（LF-001～LF-013） | 全部 | `npm run test:e2e` 对本地服务全量通过 |

测试造数入口（§6.4）随第 2、5、8 步按需加，不单独攒到最后。

## 3. 数据模型

### 3.1 数据库（`game-db`，`src/server/db/schema.sql`）

**users**（账号，AC1、AC11、AC14）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | bigint | 主键，`generated always as identity` | 用户编号 |
| username | text | not null | 注册时的原样用户名，用于显示 |
| username_key | text | not null，唯一索引 | `lower(username)`，不区分英文大小写判重（A-01） |
| password_hash | text | not null | `scrypt$N$r$p$<盐 base64>$<哈希 base64>` |
| xiangqi_score | integer | not null，default 1000，`check (xiangqi_score >= 0)` | 象棋积分（FR-004、FR-040） |
| chip_balance | bigint | not null，default 1000 | 德州筹码余额，可为负，无下限（FR-062） |
| created_at | timestamptz | not null default now() | |

**sessions**（登录会话，AC2、A-02）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| token_hash | text | 主键 | Cookie 令牌的 SHA-256（hex） |
| user_id | bigint | not null，外键 users(id) on delete cascade，索引 | |
| created_at | timestamptz | not null default now() | |
| expires_at | timestamptz | not null | 创建后 30 天 |

登录成功时在同一事务里删除该用户的其他会话（A-02“以最新的登录为准”）。

**settlements**（结算幂等记录，保证“每局/每手最多改变一次”）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | text | 主键 | 象棋 `xq:<roomId>:<gameNo>`；德州 `pk:<roomId>:<handNo>:<userId>`（离开时提前结算）或 `pk:<roomId>:<handNo>` |
| kind | text | not null，`check (kind in ('xiangqi','poker'))` | |
| detail | jsonb | not null | 每个账号的 `{userId, before, after, delta}` 数组，以及结果/原因；不含用户名与牌面 |
| created_at | timestamptz | not null default now() | |

结算在一个事务中：先 `insert into settlements ... on conflict do nothing`，插入成功才 `update users ... returning` 改积分或余额；否则视为已结算。积分更新写成 `greatest(xiangqi_score - 10, 0)`（FR-040 最低为 0）。

### 3.2 内存模型（`rooms/*`，不落库）

- `Room`：`roomId`（随机 10 位 base36）、`game`（`xiangqi`|`poker`）、`mode`（象棋 `online`|`ai`；德州固定 `online`）、`name`（`<房主用户名>的房间`，FR-013）、`ownerUserId`、`status`、`createdAt`、成员表、`deadlines`。
- 一人一房：`userRoom: Map<userId, roomId>`（FR-014）。进入房间（建房、加入、人机开局）前检查；房间关闭、离开、德州掉线后离座时清除。
- 在线状态：`presence: Map<userId, {sockets:Set<socketId>, disconnectedAt?, reconnectDeadline?}>`，只统计在房间页面上订阅了该房间的连接（规格“掉线”指离开对局页面）。
- 象棋对局 `XiangqiGame`：`gameNo`、`board`（90 格，每格 `null` 或 `{side, type, hidden}`）、`turn`、`moveNumber`、`moves[]`、`captured`、`result`、`rematch{red,black}`、`redUserId/blackUserId`（人机时一侧为 `bot`）。暗子的 `type` 只存在于服务端引擎对象里，任何出口都经 `view.ts` 裁剪。
- 德州 `PokerTable`：9 个座位（`human{userId}` 或 `bot{botId, name}`）、`joinedAt`、`waitingForNextHand`、`leaveAfterHand`；当前一手 `Hand`（见 §5.2）；`lastHandResult`；`handNo`；`dealerSeat`。

## 4. 接口契约

契约的位置：本节是 V1 的接口契约；实现时同时写成 `src/server/http/contract.ts`（zod 模式与 TypeScript 类型，前后端共用），集成测试按它断言。系统现状由第 12 步按代码生成。

### 4.1 通用约定

- 基址：服务根地址（测试环境为 `AIDH_SERVICE_WEB_URL`）。请求与响应体都是 `application/json; charset=utf-8`；时间用 ISO 8601 UTC 字符串。
- 鉴权：除注册、登录、`/healthz` 与页面外，所有 `/api/*` 都要 Cookie `dg_session`；缺失或失效返回 `401 UNAUTHENTICATED`。
- 防跨站：所有改变状态的请求（POST/PUT/DELETE）必须带请求头 `X-Requested-With: deongame`，否则 `403 CSRF_REJECTED`（配合 `SameSite=Lax`，前端统一加这个头）。
- 错误体：`{"error":{"code":"<错误码>","message":"<给玩家看的中文提示>","details":{...可选}}}`。
- 金额与积分都是整数。牌用两字符表示：点数 `2-9 T J Q K A` + 花色 `s h d c`（例如 `As`、`Td`）。象棋坐标用 ICCS：列 `a`～`i`（从红方左手边起），行 `0`～`9`（红方底线为 0），例如红方左马位 `b0`、黑方将 `e9`。

通用错误码：

| HTTP | code | 场景 |
|---|---|---|
| 400 | `VALIDATION_FAILED` | 请求体不合格式；`details.fields` 为 `{字段名: 提示}` |
| 401 | `UNAUTHENTICATED` | 未登录或会话失效（含被另一处登录顶替） |
| 403 | `CSRF_REJECTED` | 缺少 `X-Requested-With` |
| 403 | `NOT_IN_ROOM` | 操作的房间不是自己所在的房间 |
| 404 | `ROOM_NOT_FOUND` | 房间不存在或已关闭（查询类接口） |
| 409 | `ALREADY_IN_ROOM` | 已在别的房间（FR-014）；`details.currentRoom` 为 `RoomRef` |
| 500 | `INTERNAL` | 未预期错误（日志记 `level:error`） |

### 4.2 健康检查

- `GET /healthz` → `200 {"status":"ok"}`；数据库 `SELECT 1` 失败时 `503 {"status":"db-unavailable"}`。

### 4.3 账号（AC1、AC2）

**`POST /api/auth/register`** 请求 `{username: string, password: string, confirmPassword: string}`

- `201 {"user": User}`；不建立会话（FR-004：回登录页登录）。
- `400 VALIDATION_FAILED`：`details.fields` 可含 `username`（“用户名为 3～16 个字符，只能用中文、英文字母、数字和下划线”）、`password`（“密码长度为 6～32 位”）、`confirmPassword`（“两次输入的密码不一致”）。用户名规则：`^[\p{Script=Han}A-Za-z0-9_]{3,16}$`（按 Unicode 字符计数）。
- `409 USERNAME_TAKEN`：`message` 为“这个用户名已被占用”，`details.fields.username` 同文（FR-003）。

**`POST /api/auth/login`** 请求 `{username, password}`

- `200 {"user": User}`，并 `Set-Cookie: dg_session=...`；删除该用户其他会话，并断开其他会话的实时连接（对局中按掉线处理，A-02）。
- `400 MISSING_FIELDS`：“请填写用户名和密码”（FR-005）。
- `401 INVALID_CREDENTIALS`：“用户名或密码错误”（不区分哪一项，FR-005）。

**`POST /api/auth/logout`** → `204`，删除会话并清 Cookie；该用户的实时连接断开，对局中按掉线处理（FR-070、A-07）。

**`GET /api/me`** → `200 {"user": User, "currentRoom": RoomRef | null}`；`401 UNAUTHENTICATED`。

```
User    = { id: number, username: string, xiangqiScore: number, chipBalance: number }
RoomRef = { roomId: string, game: "xiangqi"|"poker", mode: "online"|"ai", name: string,
            status: RoomStatus, activeGame: boolean,          // 有没下完的象棋或正在参加的一手（FR-016）
            reconnectDeadline: string | null,                 // 自己处于掉线状态时的回连截止时间
            url: string }                                     // 页面地址，例如 "/xiangqi/k3j9x0a1bc"
RoomStatus（象棋）= "waiting" | "playing" | "ended" | "closed"
RoomStatus（德州）= "waiting" | "playing" | "closed"
```

### 4.4 大厅与房间（AC3、AC4、AC12）

**`GET /api/rooms?game=all|xiangqi|poker&page=1&pageSize=10`**（`pageSize` 1～50，缺省 10）

```
200 { items: LobbyRoom[], page, pageSize, total }
LobbyRoom = { roomId, name, game, owner: { username, xiangqiScore: number|null },  // 象棋房间带房主积分
              seats: { taken: number, max: 2|9, bots: number },
              status: "waiting"|"playing", joinNote: string|null,                 // 德州进行中为“加入后从下一手开始”
              createdAt }
```

只列 FR-012 规定的房间：象棋 `waiting` 的联机房间；德州未满 9 人且未关闭的房间；人机房间不列。排序：创建时间新的在前。

**`POST /api/rooms`** 请求 `{game: "xiangqi"|"poker"}` → `201 {"room": RoomRef}`；`409 ALREADY_IN_ROOM`。象棋房间创建者执红（FR-034），德州房间创建者坐 0 号座位并为房主。

**`POST /api/rooms/{roomId}/join`** → `200 {"room": RoomRef}`

- `409 ROOM_FULL`：“房间已满，无法加入”，`details.reason` 为 `full` 或 `closed`（FR-015，关闭的房间也用这个提示）。
- `409 ALREADY_IN_ROOM`。加入自己已在的房间视为成功（幂等）。
- 象棋：第二人加入即开局（FR-034）。德州：坐到编号最小的空座位；牌局进行中加入时 `waitingForNextHand=true`（FR-053）。

**`POST /api/rooms/{roomId}/leave`** → `204`

- 象棋：`waiting` 时房主离开，房间关闭（FR-035）；`ended` 时任一方离开，房间关闭，对方收到 `status:"closed"` 快照（FR-039）；`playing` 时返回 `409 GAME_IN_PROGRESS`（“对局进行中，请先认输”），离开对局页面按掉线处理（FR-044）。人机房间：`ended` 时离开即关闭。
- 德州：正在参加一手时按弃牌处理，立即结算该玩家本手输赢 `-已下注总额`（FR-054）；不在手中直接离座（A-09）；房主离开时房主转给最早入座、仍在座的真人，没有则房间关闭（FR-054）。

**`GET /api/rooms/{roomId}/state`** → `200 XiangqiState | PokerState`（按调用者裁剪，与实时推送同一份）；`403 NOT_IN_ROOM`；`404 ROOM_NOT_FOUND`。

### 4.5 象棋（AC4～AC11、AC16～AC19）

**`POST /api/xiangqi/ai-games`** → `201 {"room": RoomRef}`；`409 ALREADY_IN_ROOM`。直接开局，玩家执红（FR-036）。

**`POST /api/rooms/{roomId}/xiangqi/moves`** 请求 `{from: "b0", to: "c2", moveNumber: number}`（`moveNumber` 为客户端看到的当前步数，防止重复提交）

- `200 XiangqiState`。
- `409 GAME_NOT_ACTIVE`：对局不在进行中。
- `409 NOT_YOUR_TURN`：“还没轮到你”（FR-031）。
- `409 STALE_MOVE`：`moveNumber` 与当前不一致（页面需刷新快照）。
- `422 ILLEGAL_MOVE`：`details.reason` 与提示：

| reason | message（示例） | 出处 |
|---|---|---|
| `NOT_OWN_PIECE` | 只能走自己的棋子 | FR-031 |
| `HIDDEN_PATTERN` | 暗子在马位，第一步只能按马走 | FR-024 |
| `PIECE_PATTERN` | 车只能直走 / 马走日且不能蹩马腿 …（按真实身份） | FR-026、FR-027 |
| `OWN_PIECE_AT_TARGET` | 不能吃自己的棋子 | FR-028 |
| `SELF_CHECK` | 这样走后你的将（帅）会被将军 | FR-030 |
| `FLYING_GENERAL` | 这样走后将帅会照面 | FR-030 |

**`POST /api/rooms/{roomId}/xiangqi/resign`** → `200 XiangqiState`（立即结束，判自己负，FR-037）；`409 GAME_NOT_ACTIVE`。

**`POST /api/rooms/{roomId}/xiangqi/rematch`** → `200 XiangqiState`；联机：记下自己已点，双方都点后开新一局并红黑互换（FR-039）；人机：立即开新一局，玩家仍执红；`409 GAME_NOT_ENDED`。

**XiangqiState**（实时推送与 `GET state` 相同）

```
{ game: "xiangqi", roomId, name, mode: "online"|"ai", status: "waiting"|"playing"|"ended"|"closed",
  serverNow: string,
  you: { side: "red"|"black" },
  players: { red: Player|null, black: Player|null },
  gameNo: number,
  board: Piece[],                                    // 只列有子的点
  turn: "red"|"black", moveNumber: number,           // moveNumber 从 0 起，每走一步 +1
  turnDeadline: string|null,                         // 当前一步的截止时间（电脑回合为 null，FR-043/A-04）
  inCheck: "red"|"black"|null,
  legalMoves: { [from: string]: string[] } | null,   // 只在轮到自己时给出（FR-031 标出可走位置）
  lastMove: Move|null, moves: Move[],                // 着法记录（FR-025、FR-028）
  captured: { red: CapturedPiece[], black: CapturedPiece[] },   // 按被吃一方分组
  result: Result|null,
  rematch: { red: boolean, black: boolean } }
Player = { username: string, isBot: boolean, xiangqiScore: number|null,   // 电脑为 null
           connected: boolean, reconnectDeadline: string|null }           // 掉线时给出回连截止（FR-045）
Piece  = { square: string, side: "red"|"black", hidden: boolean,
           positionType: PieceType|null,             // 暗子给出所在原始位置的类型（公开信息）；明子为 null
           type: PieceType|null }                    // 暗子一律为 null（FR-022）
PieceType = "king"|"advisor"|"elephant"|"horse"|"rook"|"cannon"|"pawn"
Move   = { n: number, side, from, to, movedAs: PieceType,        // 按什么走（暗子为位置类型）
           revealed: PieceType|null,                              // 暗子走完翻开的身份（FR-025）
           captured: CapturedPiece|null, check: boolean }
CapturedPiece = { side, type: PieceType, wasHidden: boolean }     // 暗子被吃亮出身份（FR-028）
Result = { winner: "red"|"black"|null,
           reason: "checkmate"|"stalemate"|"resign"|"timeout"|"disconnect"|"bare-kings",
           scored: boolean,                                       // 人机为 false（FR-041）
           scores: { red: ScoreChange, black: ScoreChange } | null }   // 只有联机对局
ScoreChange = { before: number, after: number, delta: number }
```

### 4.6 德州扑克（AC12～AC16、AC18）

**`POST /api/rooms/{roomId}/poker/bots`** 请求 `{seat: 0..8}` → `200 PokerState`（FR-050）
**`DELETE /api/rooms/{roomId}/poker/bots/{seat}`** → `200 PokerState`
**`POST /api/rooms/{roomId}/poker/start`** → `200 PokerState`（FR-051）
**`POST /api/rooms/{roomId}/poker/actions`** 请求 `{handNo: number, action: "fold"|"check"|"call"|"raise"|"allin", amount?: number}`

- `raise` 的 `amount` 为“这一轮下注到的总额”（没人下注时即“下注 X”，有人下注时即“加注到 X”）；`allin` 不带 `amount`。
- `200 PokerState`。

| HTTP | code | 场景 |
|---|---|---|
| 403 | `NOT_OWNER` | 非房主加/移电脑或开始（FR-051） |
| 409 | `NOT_WAITING` | 不在“等待开始”时加/移电脑或开始（A-05） |
| 409 | `SEAT_TAKEN` / `SEAT_EMPTY` | 座位已有人 / 该座位不是电脑 |
| 409 | `TABLE_FULL` | 已满 9 人 |
| 409 | `NOT_ENOUGH_PLAYERS` | 在座不足 2 人时开始：“至少 2 人才能开始” |
| 409 | `NOT_YOUR_TURN` | 不是自己行动 |
| 409 | `STALE_HAND` | `handNo` 不是当前一手 |
| 422 | `INVALID_ACTION` | `details.reason`：`CANNOT_CHECK`（有人下注不能过牌）、`NOTHING_TO_CALL`、`RAISE_TOO_SMALL`（附 `minRaiseTo`）、`RAISE_EXCEEDS_STACK`（附 `maxRaiseTo`，每手额度上限 FR-061）、`RAISE_NOT_ALLOWED`（不足一个完整加注的全下没有重新开放加注，FR-057） |

**PokerState**

```
{ game: "poker", roomId, name, status: "waiting"|"playing"|"closed", serverNow,
  ownerUsername: string, youAreOwner: boolean,
  blinds: { small: 10, big: 20 }, handAllowance: 1000, actionSeconds: 30,
  you: { seat: number, chipBalance: number, waitingForNextHand: boolean },
  seats: (Seat|null)[9],
  hand: Hand|null,
  lastHandResult: HandResult|null,
  nextHandAt: string|null,                           // 每手结束 5 秒后（FR-052）
  log: LogEntry[] }                                  // 最近 30 条：行动、超时自动行动、加入/离开
Seat = { seat, kind: "human"|"bot", username: string, isOwner: boolean,
         chipBalance: number|null,                   // 电脑为 null（FR-055）
         connected: boolean, reconnectDeadline: string|null,      // FR-065
         waitingForNextHand: boolean,
         inHand: boolean, folded: boolean, allIn: boolean,
         stack: number,                              // 本手剩余（每手额度 1000 − 本手已下注）
         streetBet: number, handBet: number,
         lastAction: { action: "fold"|"check"|"call"|"raise"|"allin"|"sb"|"bb", amount: number|null,
                       auto: "timeout"|"left"|null } | null,
         holeCards: string[] | null }                // 只有自己；摊牌时亮出的玩家对所有人可见（FR-058）
Hand = { handNo, dealerSeat, smallBlindSeat, bigBlindSeat,
         street: "preflop"|"flop"|"turn"|"river"|"showdown",
         board: string[], pot: number, currentBet: number,
         toActSeat: number|null, actionDeadline: string|null,
         yourOptions: { canFold, canCheck, callAmount, canRaise, minRaiseTo, maxRaiseTo,
                        handRankName: string|null } | null }   // 只在轮到自己时
HandResult = { handNo, pot, showdown: boolean,
               winners: [{ seat, username, amount, rank: HandRank|null, bestCards: string[]|null }],
               revealed: [{ seat, holeCards: string[], rank: HandRank }],      // 摊牌时未弃牌者
               you: { participated: boolean, delta: number, balanceBefore: number, balanceAfter: number } | null }
HandRank = "straight-flush"|"four-of-a-kind"|"full-house"|"flush"|"straight"|"three-of-a-kind"|"two-pair"|"one-pair"|"high-card"
```

### 4.7 实时推送（Socket.IO，路径 `/socket.io`）

- 握手用 Cookie `dg_session` 鉴权，失败时拒绝连接（`connect_error` 的 `message` 为 `UNAUTHENTICATED`）。
- 客户端 → 服务端：`lobby:watch`（无参数，大厅页）；`room:watch {roomId}`（房间页；登记在线，FR-044 回连判定以它为准）。
- 服务端 → 客户端：
  - `lobby:changed {}`：房间列表有变化（合并 300 ms 内的变化），客户端重新 `GET /api/rooms`（FR-011）。
  - `room:state XiangqiState|PokerState`：房间每次变化后推给房间内每个人各自的裁剪快照（FR-034、FR-045、FR-053）。
  - `me:changed {user: User}`：积分或余额变化（顶栏更新，FR-042、FR-060）。
  - `session:ended {reason: "logged-out"|"replaced"}`：会话被退出或被另一处登录顶替，客户端跳到登录页。
- `pingInterval` 10 s、`pingTimeout` 10 s：页面关闭时立即断开；断网最多约 20 s 判定断开，之后开始 60 s 回连计时。

## 5. 规则与状态机的实现要点

只写规格没有落到实现层面、实现时容易做错的地方；规则本身以规格为准。

### 5.1 盲棋（`games/xiangqi/*`）

- **原始位置与位置类型**（`board.ts`）：红方 `a0/i0` 车、`b0/h0` 马、`c0/g0` 相、`d0/f0` 仕、`e0` 帅、`b2/h2` 炮、`a3/c3/e3/g3/i3` 兵；黑方按行号 `9-r` 镜像（`e9` 将）。
- **布局**（`setup.ts`，FR-021）：每方 15 枚非将帅棋子的类型多重集合用 Fisher–Yates（`crypto.randomInt`）打乱后放到本方 15 个原始位置；随机源经参数注入，单元测试用固定种子。
- **走法生成**（`rules.ts`）：`movementType(piece) = piece.hidden ? positionType(square) : piece.type`。
  - 暗子按位置类型且按“原位置的走法限制”走：仕位只能在本方九宫内斜走一格；相位走田且不过河（从原始位置出发本来就到不了河对岸）；兵位向前一格（FR-024）。
  - 明子：仕斜走一格**不限九宫**，相走田、塞象眼**不限河界**（FR-026）；兵、将、车、马、炮按正常规则（FR-027）。
  - 吃子：目标点为对方子（暗或明）即可吃（FR-028）。
  - 合法着 = 伪合法着中，走后己方将帅不被攻击且将帅不照面（FR-030）。攻击判定对暗子同样用 `movementType`（FR-029）。
  - 引擎只在“走完”时翻开：`hidden=false`，记录 `revealed`；被吃的暗子 `CapturedPiece.wasHidden=true` 并带真实 `type`。
- **终局**（每步后对轮到的一方判定，FR-032、FR-033）：没有合法着 → 被将军为 `checkmate`、否则为 `stalemate`，该方负；棋盘上只剩两个将帅 → `bare-kings` 和棋。
- **公平性**（FR-022）：`view.ts` 是唯一出口，暗子只输出 `positionType`，`type` 恒为 `null`；单元测试对裁剪后的 JSON 全文断言不含暗子身份。
- **电脑**（`bot.ts`，AC5）：输入是电脑一方的裁剪快照（看不到任何暗子身份）。对每个合法着打分后选最高分（同分随机）：能将死对方 +10000；吃明子按子力（车 9、炮 4.5、马 4、相 2、仕 2、兵 1）；吃暗子按对方剩余未知棋子的平均子力；走后落点被对方攻击且没有保护时减去自身子力（暗子按己方未知平均子力）；将军 +0.5；随机扰动 ±0.1。只有一个难度。电脑每步延迟 0.8～1.5 秒再走，期间快照显示轮到电脑、`turnDeadline=null`，页面显示“电脑正在思考…”（FR-036）。
- **计分**（`services/xiangqi-scoring.ts`，FR-040、FR-041）：联机对局结束时在一个事务中写 `settlements(xq:<roomId>:<gameNo>)` 并更新两人积分；胜方 +10，负方 `greatest(score-10,0)`，和棋不变；人机对局不写库，`result.scored=false`。结算完成后才推送 `ended` 快照与 `me:changed`。

### 5.2 德州扑克（`games/poker/*`）

- **一手牌参与者**：开始时在座、`waitingForNextHand=false`、未标记离座的玩家（真人加电脑），至少 2 人。每人 `stack=1000`（FR-061）。
- **庄家与盲注**（FR-056）：第一手庄家为参与者中座位号最小者，之后每手顺时针移到下一位参与者。两人时庄家下小盲；三人以上庄家左边第一位下小盲、再左边下大盲。
- **发牌顺序**（测试造数需要，§6.4）：洗好的牌序 `deck[]`，从小盲起顺时针每人一张发两轮底牌；之后烧 1 张、翻 3 张；烧 1 张、转牌 1 张；烧 1 张、河牌 1 张。
- **下注**（FR-057）：最小下注为大盲 20；最小加注到 `currentBet + lastRaiseSize`；全下不足一个完整加注时不更新 `lastRaiseSize`，已行动过且面对的只是这次不完整加注的玩家只能跟注或弃牌（`RAISE_NOT_ALLOWED`）。一轮结束条件：所有未弃牌且未全下的玩家都已行动并且下注额相同。只剩一人未弃牌立即结束；所有人（或只剩一人以外）全下时自动发完剩余公共牌。
- **分池**（FR-059）：每人每手上限都是 1000，所有全下的额度都相同，因此不会产生边池；实现仍按“贡献额分层”计算底池（几行代码，防止将来改额度出错），单元测试覆盖。平分时零头给庄家左边第一位赢家。
- **牌型评估**（`evaluator.ts`）：枚举 7 张中的 21 种 5 张组合，计算 `(牌型等级, 比较键)`，A 可作 5-high 顺子的最小点。只比点数不比花色。
- **结算**（`services/poker-settlement.ts`，FR-062）：一手结束时在一个事务中写 `settlements(pk:<roomId>:<handNo>)` 并给每位真人参与者 `chip_balance += 赢回 - 本手下注`（无下限）；电脑不记账（FR-055）。中途离开的玩家在离开时用 `pk:<roomId>:<handNo>:<userId>` 单独结算 `-本手下注`，一手结束时不再重复结算。
- **超时与掉线**（FR-064、FR-065）：每次轮到真人行动设 30 秒截止；到期时能过牌就过牌，否则弃牌，`lastAction.auto="timeout"`，并写一条日志。玩家掉线超过 60 秒后，他在这一手剩下的每次行动在轮到时**立即**按超时处理（不再等 30 秒，见 §10 D-3），这一手结束后自动离座。
- **自动下一手**（FR-052、A-06）：一手结束后设 `nextHandAt = now + 5 s`；到时先让标记离座的人离座，参与者 ≥2 则开始下一手，否则回到 `waiting`。
- **电脑**（`bot.ts`，AC15）：输入是电脑座位的裁剪快照（只有自己的底牌）。翻牌前按起手牌分档；翻牌后用 300 次蒙特卡洛模拟估计胜率；胜率高于 0.75 加注到约 2/3 底池（不超过本手剩余，不低于最小加注），高于底池赔率则跟注/过牌，否则能过牌就过牌、不能就弃牌。行动延迟 0.6～1.2 秒。电脑的行动经同一个 `applyAction` 校验，保证符合规则。

### 5.3 房间、在线状态与计时（`rooms/*`、`realtime/socket.ts`）

- 每个房间的所有变化（REST 操作、计时到期、电脑行动、连接变化）都排进该房间的串行队列执行，执行完成后推送一次快照并在需要时触发 `lobby:changed`。
- 在线判定：用户在该房间有至少一个 `room:watch` 连接即为在线。最后一个连接断开时记录 `reconnectDeadline = now + 60 s`，推送对方可见的掉线状态；截止前回来则清除（FR-044、FR-045、FR-065）。
- 象棋掉线到期：对局进行中则判掉线方负，`reason="disconnect"`（人机同样，不计分）。象棋每步到期：判轮到的一方负，`reason="timeout"`。两种到期都与对方在不在线无关。
- 截止时间都存为绝对时间，推送给前端的是 `turnDeadline`/`actionDeadline`/`reconnectDeadline` 和 `serverNow`，前端按两者之差倒数，避免客户端时钟偏差。
- 退出登录、被另一处登录顶替：断开该用户所有连接，按掉线处理（FR-070、A-02、A-07）。
- 大厅横幅（FR-016）：`GET /api/me` 的 `currentRoom.activeGame=true` 时显示“回到对局”与 `reconnectDeadline` 倒计时。

## 6. 页面与可测性约定

### 6.1 页面路由（`http/pages.ts`）

| 地址 | 页面 | 未登录时 |
|---|---|---|
| `/` | 已登录跳 `/lobby`，否则跳 `/login` | — |
| `/login` | 登录页；查询参数 `notice=registered`（注册成功）、`notice=auth-required`（请先登录，FR-007）、`notice=logged-out`（已退出登录）显示对应提示 | 可访问 |
| `/register` | 注册页 | 可访问 |
| `/lobby` | 大厅 | 302 → `/login?notice=auth-required` |
| `/xiangqi/{roomId}` | 盲棋房间/对局 | 同上 |
| `/poker/{roomId}` | 德州牌桌 | 同上 |

房间页面加载时如果自己不在该房间（`403 NOT_IN_ROOM` 或 `404`），跳回大厅并提示。页面布局、文字与样式取自原型第 3 轮对应页面（去掉原型状态面板与“已定 Rn”标记），对照 LF-001～LF-013。

### 6.2 关键控件的无障碍角色与可见名称

端到端用例与核验只用下列角色和名称定位（Playwright `getByRole`/`getByLabel`/`getByTestId`），实现必须照此提供。

**公共顶栏**：`role=banner`；“象棋积分”数值 `data-testid="topbar-score"`；“德州筹码余额”数值 `data-testid="topbar-chips"`（负数带 `-` 号，并加 class `neg`）；用户名文本 `data-testid="topbar-username"`；按钮“退出登录”；房间页有链接“← 返回大厅”。确认框统一用 `role=dialog`（`aria-labelledby` 指向标题），按钮“确定”/“取消”。

**登录页**：标题 `heading` “登录 DeonGame”；输入框 label “用户名”“密码”；按钮“登录”；链接“注册”；错误提示 `role=alert`。
**注册页**：标题“注册账号”；label “用户名”“密码”“确认密码”；按钮“注册”；链接“去登录”；每个字段的错误提示 `role=alert` 且 `aria-describedby` 关联到输入框。

**大厅**：两个游戏卡 `role=region`，名称“中国象棋（盲棋）”“德州扑克”；象棋卡内按钮“创建房间”“和电脑对战”，德州卡内按钮“创建房间”；创建确认框按钮“创建”“取消”；房间列表 `role=table` 名称“可加入的房间”，筛选按钮 `role=tab`（“全部”“中国象棋（盲棋）”“德州扑克”），每行 `role=row`，行内按钮“加入”；分页按钮“上一页”“下一页”；“你已经在一个房间里”对话框内按钮“知道了”“回到我的房间”；回到对局横幅 `role=status`，按钮“回到对局”，倒计时 `data-testid="reconnect-seconds"`。

**盲棋页**：
- 棋盘 `role=grid` 名称“棋盘”；每个交叉点一个 `role=gridcell` 内的按钮，`aria-label` 形如 `b0 红方暗子（马位）`、`e9 黑方將`、`c4 空`，并带 `data-square="b0"`；选中的格子 `aria-pressed=true`，可走落点 `data-target="true"`。
- 双方信息条 `data-testid="player-bar-red"` / `player-bar-black`，内含名字、“执红/执黑”、积分或“电脑”、剩余秒数 `data-testid="turn-seconds"`、掉线标记文字“已掉线”。
- 提示区 `role=status` `data-testid="hint"`（例如“暗子在马位，第一步只能按马走”“你被将军了”“还没轮到你”“电脑正在思考…”“等待对手加入…”）。
- “被吃的棋子”区 `data-testid="captured-mine"`、`captured-theirs`，暗子被吃的条目带文字“暗”；“着法记录” `role=list` 名称“着法记录”，最新在上。
- 按钮“认输”（确认框按钮“认输”“继续下棋”）、“离开房间”（等待时）、结算框 `role=dialog` 名称为结果“你赢了/你输了/和棋”，内含 `data-testid="result-reason"`、`data-testid="score-change"`（“象棋积分 A → B（+10）”或“和电脑的对局不计积分”），按钮“再来一局”“返回大厅”/“离开房间”。

**德州页**：
- 座位 `role=group`，名称为玩家名（空座为“空座位 N”），带 `data-seat="N"`；座位内 `data-testid="seat-stack"`（本手剩余）、`seat-balance`（余额或“电脑玩家，不计余额”）、`seat-status`（弃牌/跟注 20/思考中/超时自动弃牌/已掉线…），标记文字“小盲”“大盲”“庄”“电脑”“掉线”。
- 牌用 `role=img`，`aria-label` 为中文牌名（例如“黑桃A”“红桃10”），背面为“牌背”。
- 牌桌中央 `data-testid="hand-info"`（“第 N 手 · 翻牌”）、`data-testid="board"`、`data-testid="pot"`。
- 等待开始时：空座位按钮“+ 加入电脑玩家”，电脑座位按钮“移除电脑玩家”，文字“在座 N / 9 人”，按钮“开始”。
- 操作栏：按钮“弃牌”“过牌”/“跟注 X”/“全下 X”，滑块 `role=slider` 名称“加注金额”，按钮“½ 底池”“底池”“全下”“下注 X”/“加注到 X”；剩余秒数 `data-testid="action-seconds"`；当前牌型 `data-testid="my-hand-rank"`。
- 结算面板 `role=status` `data-testid="hand-result"`，含“你本手 +X / −X / ±0，筹码余额 A → B”；下一手倒计时 `data-testid="next-hand-seconds"`。
- 按钮“离开房间”（确认框按钮“离开”“留下”）。

### 6.3 公开观察点（产品有意改变行为的状态）

都从已登录玩家可调用的 `GET /api/me`、`GET /api/rooms`、`GET /api/rooms/{roomId}/state` 读取（Socket.IO `room:state` 推送同样内容），不另设端点：

| 观察点 | 位置 | 取值 |
|---|---|---|
| 账号积分、余额 | `/api/me` → `user.xiangqiScore`、`user.chipBalance` | 整数；积分 ≥0，余额可负 |
| 所在房间、可回对局 | `/api/me` → `currentRoom.status`、`activeGame`、`reconnectDeadline` | 见 §4.3 |
| 大厅可见房间 | `/api/rooms` → `items[]` | 见 §4.4 |
| 象棋房间状态 | `state.status` | `waiting`/`playing`/`ended`/`closed` |
| 暗子与翻开 | `state.board[].hidden/positionType/type`、`moves[].revealed`、`captured.*[].wasHidden` | 见 §4.5 |
| 象棋结果 | `state.result.winner/reason/scored/scores` | `reason`：`checkmate`/`stalemate`/`resign`/`timeout`/`disconnect`/`bare-kings` |
| 掉线 | `players.*.connected/reconnectDeadline`、`seats[].connected/reconnectDeadline` | 布尔与时间 |
| 德州每手 | `hand.street/toActSeat/actionDeadline`、`seats[].lastAction.auto` | `auto`：`timeout`/`left`/`null` |
| 德州结算 | `lastHandResult.winners/revealed/you.delta/balanceBefore/balanceAfter` | 见 §4.6 |

### 6.4 造数与清理入口

- **默认**：经公开接口造数——测试用例自己注册账号（用户名 `t_` + 10 位随机小写字母数字，共 12 个字符，符合 FR-002）、登录、建房、加入、走棋、下注；清理时离开房间并删除测试账号（下面第 6 项）。
- **只在测试环境开放的造数入口**（`http/test-hooks.ts`）：只有环境变量 `AIDH_SECRET_TEST_HOOKS_TOKEN` 有值时才挂载（dev、test 环境；生产不提供该机密，入口不存在、一律 404）；每个请求必须带请求头 `X-Test-Hooks-Token`，值不符返回 404；只能作用于用户名以 `t_` 开头的账号及其所在房间，否则 `403 NOT_TEST_ACCOUNT`。用途与理由：

| # | 入口 | 请求 → 响应 | 为什么需要（要随机、罕见或要等很久的状态） |
|---|---|---|---|
| 1 | `POST /api/test/rooms/{roomId}/fast-forward` | `{seconds: 1..600}` → `200 {deadlines:{turn,reconnect:{...},nextHand}}`：把该房间所有未到期的截止时间提前 N 秒并立即检查到期 | AC16、AC18 要等 60 秒/30 秒；用例和核验可以不真等。只影响这一个房间。 |
| 2 | `PUT /api/test/rooms/{roomId}/xiangqi/position` | `{turn:"red"\|"black", pieces:[{square, side, type, hidden}]}` → `200 XiangqiState`：替换进行中对局的局面并清空着法记录；`hidden:true` 的子必须位于本方非将帅原始位置；必须各有一个将帅 | AC8、AC9、AC10 需要“某暗子是某身份”“翻开的象已在河对岸”“一步将死”等随机布局很难出现的局面。 |
| 3 | `GET /api/test/rooms/{roomId}/xiangqi/hidden` | → `200 {gameNo, pieces:[{square, side, type}]}`：当前所有暗子的真实身份 | AC6“多局排列不总相同”与 AC7/AC8“翻开的身份正确”要对照真实身份；正常接口按 FR-022 查不到。 |
| 4 | `PUT /api/test/rooms/{roomId}/poker/next-deck` | `{cards: string[]}`（不重复，1～52 张）→ `204`：下一手按 §5.2 的发牌顺序先用这些牌，其余随机 | AC13 平分底池、指定牌型比牌，随机洗牌无法保证出现。 |
| 5 | `PUT /api/test/rooms/{roomId}/poker/bot-policy` | `{policy:"default"\|"check-call"\|"fold"}` → `204`：该房间电脑的行动方式 | AC12～AC15 用例需要一手牌稳定走到摊牌或稳定提前结束；`default` 是产品行为，另两种只在测试中使用。 |
| 6 | `PUT /api/test/users/{username}/balances` | `{xiangqiScore?: number≥0, chipBalance?: number}` → `200 User` | AC11“积分不足 10 时减到 0”、AC14“余额为负”要先有这些余额，正常玩要很多局。 |
| 7 | `DELETE /api/test/users/{username}` | → `204`：让该账号离开所在房间并删除账号、会话（结算记录保留） | 清理测试账号。 |

### 6.5 端到端用例怎么运行

- 位置：`e2e/*.spec.ts`，配置 `e2e/playwright.config.ts`；`@playwright/test` 固定为 1.65.1，使用镜像预装在 `PLAYWRIGHT_BROWSERS_PATH=/ms-playwright` 的 Chromium，不下载浏览器。
- 地址：`baseURL = process.env.AIDH_SERVICE_WEB_URL`；没有设置时报错退出（不猜地址）。本地自测时开发者先 `npm run dev` 再设 `AIDH_SERVICE_WEB_URL=http://localhost:8080`。
- 造数令牌：从 `AIDH_SECRET_TEST_HOOKS_TOKEN` 读取，只放进请求头，不打印。用到造数入口的用例在令牌缺失时失败并说明缺少该机密（不跳过）。
- 每个用例自建账号与房间、`afterEach` 清理，互不依赖、可重复执行；双人场景用两个独立的 browser context。`workers: 2`、`retries: 0`（平台会自动重跑一次失败的命令）、单用例超时 120 秒。
- 命令：`npm run test:e2e`（= `playwright test -c e2e/playwright.config.ts`）。
- 用例清单（文件名即验收标准）：`ac01-register`、`ac02-login-logout`、`ac03-lobby`、`ac04-xiangqi-online-room`、`ac05-xiangqi-ai`、`ac06-xiangqi-layout`、`ac07-hidden-move`、`ac08-reveal`、`ac09-cross-river`、`ac10-checkmate`、`ac11-scoring`、`ac12-poker-hand`、`ac13-poker-showdown`、`ac14-negative-chips`、`ac15-poker-bots`、`ac16-timeouts`、`ac17-resign`、`ac18-reconnect`、`ac19-ai-unscored`。冒烟候选：`ac04`（注册登录建房加入走一步）与 `ac12`（建德州房加电脑打一手）。

## 7. 依赖与部署

### 7.1 外部依赖（`docs/dependencies.json`，已写出）

| 依赖 | 推荐形态 | 用途 | 应用读取的变量 |
|---|---|---|---|
| `game-db`（PostgreSQL 16） | `container`：镜像 `postgres:16`，以镜像自带的非 root 用户 `999:999` 运行，`PGDATA` 放在挂载点下的子目录 `pgdata`（数据目录要求属主为自己），持久存储 2 GiB，口令由平台生成（`generatedSecrets: POSTGRES_PASSWORD`） | 账号、会话、积分、余额、结算记录 | `AIDH_DEP_GAME_DB_ADDRESS`（主机:端口）、`_DATABASE`、`_USERNAME`、`_PASSWORD`（机密）、`_SSLMODE`（`disable`/`require`）；只支持 `AIDH_DEP_GAME_DB_AUTH_MODE=credential` |

- dev、test 都用真实实例（`realInstance` 都为 true）；没有模拟服务。
- 没有客户要求的硬性约束，`constraints` 不写。
- 探测脚本 `deploy/probe/game-db.sh`：只用 bash 与 python3 标准库，按 PostgreSQL 协议连接（支持 SCRAM-SHA-256、MD5、明文口令，`SSLMODE=require` 时先协商 TLS 并校验证书），执行 `SELECT 1`；口令被拒写 `authenticated:false`。SCRAM 计算已用 RFC 7677 的标准测试向量在本地核对通过，连不上的路径也已本地验证；对真实 PostgreSQL 的完整握手只能在第 6 步由平台验证（§9 H-2）。
- 共享建议：复用他人实例时为本项目单独建库与用户。
- 应用机密 `TEST_HOOKS_TOKEN`（dev、test，`required:false`）：服务用它决定是否开放 §6.4 的造数入口。生产不提供。
- 应用连接池：`pg.Pool`，`max: 10`，`ssl` 按 `SSLMODE`（`require` 时 `rejectUnauthorized: true`）。

### 7.2 部署声明（`docs/deployment.json`，已写出）

- 一个服务 `web`：构建上下文 `.`、构建文件 `Dockerfile`、端口 8080、健康检查 `/healthz`（含数据库连通）、对外。只能单实例（房间状态在内存）。
- `testIdentities`：`TEST_HOOKS_TOKEN`——端到端用例、冒烟与核验调用造数入口用；值与同名应用机密的 test 值相同。测试账号由用例自建，不预置。
- `operations.errorLogRules`：
  - `app-error-log`（`kind: structured`，`level` ∈ `error`/`fatal`，消息字段 `msg`，高）——应用捕获到的未预期错误、数据库结算失败、进程级未捕获异常；
  - `app-warn-burst`（`kind: structured`，`level=warn`，5 分钟内 20 次才报，低）——例如数据库重连、实时连接异常频繁；
  - `node-fatal`（`kind: pattern`，`pattern` 为 `FATAL ERROR: (?<message>.+)`，高）——Node 运行时的致命错误（例如内存耗尽），它不经应用日志器、不是 JSON。
  - 应用日志写法因此约定为：每行一个 JSON 对象，字段 `time`、`level`（小写字符串）、`msg`，再加 `event`、`roomId`、`userId` 等；业务上可预期的拒绝（走法违规、口令错误）记 `info`，不记 `warn`/`error`。

### 7.3 镜像（`Dockerfile`）

两阶段：`node:22-bookworm-slim` 中 `npm ci` → `npm run build` → `npm prune --omit=dev`；运行阶段只复制 `dist/`、`public/`、`node_modules/`、`package.json`，`ENV NODE_ENV=production PORT=8080`，`USER 10001`，`CMD ["node","dist/server/main.js"]`。`.dockerignore` 排除 `.git`、`.ai-delivery`、`node_modules`、`test`、`e2e`。

## 8. 怎么证明做对

### 8.1 验收标准与测试对照

| AC | 单元（developerTests） | 集成（integrationTests，真实 dev 库） | 端到端（functionalTests，测试环境） |
|---|---|---|---|
| AC1 | 用户名/口令格式 | 注册、重名（含大小写）、初始 1000/1000 | `ac01` 注册→登录；重名提示 |
| AC2 | 口令哈希、会话令牌 | 登录、错口令、退出、未登录 401、另一处登录顶替 | `ac02` 登录/错口令/退出；未登录访问大厅被带到登录页 |
| AC3 | 列表过滤规则 | 列表筛选、分页、`lobby:changed` 推送 | `ac03` 两个游戏卡、房间出现在另一人的列表中 |
| AC4 | — | 建房、加入、第三人 `ROOM_FULL`、走棋推送给对方 | `ac04` A 建房→B 列表中看到并加入→双方同一盘→A 走一步 B 看到→C 加入被拒 |
| AC5 | 电脑只出合法着（随机局面 1000 次）、电脑看不到暗子 | 人机对局电脑自动应着 | `ac05` 开始人机局，连走数步，电脑每步都应着 |
| AC6 | 布局：将帅原位、每方 15 子在本方原位、多次布局不全相同、裁剪后不含身份 | 快照 JSON 不含暗子身份 | `ac06` 双方页面暗子都只显示“暗”；连开 3 局用造数入口 3 读身份，不全相同 |
| AC7 | 各位置类型的暗子走法与拒绝 | 违规着返回 `HIDDEN_PATTERN` | `ac07` 点马位暗子只标出马的落点；走到非法点被拒并看到提示 |
| AC8 | 翻开、翻开后按身份走、吃暗子亮身份 | 走后 `revealed`、被吃 `wasHidden` | `ac08` 用造数入口 2 布置已知身份→走后双方看到身份；吃暗子后双方被吃区显示身份带“暗” |
| AC9 | 明仕/明象出九宫、过河、在对岸继续走 | — | `ac09` 布置明象在河边→过河→再走一步，均被接受 |
| AC10 | 将军、照面、自将被拒；将死、困毙、只剩将帅 | 将死后双方收到 `result` | `ac10` 布置一步将死局面→走出将死→双方看到结果；自将着被拒 |
| AC11 | 计分规则（含扣到 0） | 结算事务幂等、积分持久 | `ac11` 联机局认输→胜 +10/负 -10；造数入口 6 把负方设为 5→负后为 0；重新登录顶栏积分不变 |
| AC12 | 盲注、发牌、四轮下注、行动顺序、加注规则 | 建德州房、他人加入、开始、行动推送 | `ac12` 建房加 1 电脑（check-call）→开始→界面依次出现 2 张底牌、3/1/1 张公共牌；过牌/跟注/加注/弃牌按钮可用 |
| AC13 | 牌型评估全部牌型与比较、平分与零头 | 摊牌结果与余额 | `ac13` 造数入口 4 指定牌序→摊牌赢家与牌型正确；另一个牌序平分底池 |
| AC14 | 每手额度 1000 上限、余额无下限 | 余额为负时照常参加、换房/重登保持 | `ac14` 造数入口 6 设余额 -500→顶栏红色 -500→打一手输→继续扣；新房间与重新登录后不变 |
| AC15 | 电脑行动合法 | 房主加/移电脑、非房主被拒、1 人 + 1 电脑可开始 | `ac15` 加满到 9 人后不能再加；移除；1 真人 + 1 电脑开始，电脑自动行动 |
| AC16 | 象棋每步到期判负；德州到期过牌/弃牌（假时钟） | 用造数入口 1 触发到期 | `ac16` 象棋快进 60 秒判超时负；德州快进 30 秒自动过牌/弃牌、牌局继续 |
| AC17 | 认输判负 | 认输结算 | `ac17` 认输确认→双方看到结果，联机按负计分 |
| AC18 | 掉线到期判负/自动行动、回连清除 | 断开连接→回连→状态恢复 | `ac18` 关闭 B 页面→A 看到“已掉线”倒计时→B 重新登录→大厅横幅“回到对局”→回到原局看到最新局面；另一局快进 60 秒判负 |
| AC19 | 人机不计分 | 人机结束后积分不变 | `ac19` 人机局认输与超时后积分不变，结算框写“不计积分” |

观感检查点 LF-001～LF-013：实现第 9 步逐页截图，与原型第 3 轮对应状态对照，在实现报告中记录。

### 8.2 开发者命令（`.ai-delivery/features/001-v1/runtime/deployment.json`，已写出）

| 类别 | 命令 | 内容 | 全量一次大致用时 |
|---|---|---|---|
| setup | `npm ci --no-audit --no-fund` | 安装依赖 | 约 1 分钟 |
| staticAnalysis | `npm run lint` | `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.client.json && eslint .` | 约 30 秒 |
| build | `npm run build` | `tsc -p tsconfig.build.json`（输出 `dist/`）+ `node scripts/build-client.mjs`（输出 `public/js/`） | 约 20 秒 |
| developerTests | `npm test` | `vitest run -c vitest.config.ts`（规则引擎、电脑、计分、校验；不连库） | 约 30 秒 |
| integrationTests | `npm run test:integration` | `vitest run -c vitest.integration.config.ts`：在进程内以随机端口启动应用，连接注入的 dev `game-db`（读取 `AIDH_DEP_GAME_DB_*`；造数令牌在进程内随机生成，不需要机密），用 `fetch` 与 `socket.io-client` 驱动；只建 `t_` 账号并在 `afterAll` 删除 | 约 2 分钟 |
| functionalTests | `npm ci --no-audit --no-fund && npm run test:e2e` | 对 `AIDH_SERVICE_WEB_URL` 运行 §6.5 的 19 组用例（命令自带安装，不依赖之前是否装过） | 约 8 分钟 |

`package.json` 另有 `npm run dev`（本地启动，读取同样的环境变量）。所有测试命令在没有测试时都会失败（vitest/playwright 的“无测试”判失败）。

## 9. 风险、待验证假设与规格问题

### 9.1 风险

| 编号 | 风险 | 影响 | 处理 |
|---|---|---|---|
| R-1 | 范围大：两个完整游戏、两个电脑对手、实时推送、计时掉线，一次编码会话可能做不完 | 交付延后 | §2.2 按验收标准分步提交，实现报告“进度”记录到哪一步，下一会话接着做；拆分建议见 §11 |
| R-2 | 房间与对局只在内存：服务重启或重新部署时，进行中的对局与房间丢失（账号、积分、余额不受影响，已结束的结算已落库） | 重启瞬间在玩的人要重新开房 | 规格没有要求跨重启保留对局；按最简单做法接受，部署声明写明只能单实例。若技术负责人要求跨重启保留，需要另做持久化，工作量明显增加 |
| R-3 | 象棋“等待对手”的房间，房主关掉页面后房间仍留在大厅列表里，直到房主回来离开；之后有人加入就开局，房主 60 秒内没回来会判负扣分 | 少数情况下出现“僵尸”房间与房主意外判负 | 规格只对“对局中”掉线做了规定（FR-044），本计划不自行增加关闭规则；如需要，建议在验收时提出新需求（例如“等待中的房主掉线超过 60 秒房间自动关闭”） |
| R-4 | 断网（而不是关页面）时，服务端最多约 20 秒（心跳 10+10 秒）才能发现断开，此后才开始 60 秒回连计时 | 实际可回连时间比 60 秒略长 | 关页面、退出登录、被顶替都是立即发现；断网检测靠心跳无法做到 0 延迟，按通行做法接受 |
| R-5 | （已关闭）部署声明中 `errorLogRules` 的规则类型字段名：首版用了 `type`，平台检查指出应为 `kind`，已改为 `kind: structured/pattern`，规则内容不变 | 无 | 已按平台检查反馈修正 |
| R-6 | `TEST_HOOKS_TOKEN` 同时出现在依赖声明 `secrets`（服务需要它来校验）和部署声明 `testIdentities`（测试与核验需要它）中 | 平台若不允许同名，会拒收其中一处 | 被拒时去掉 `testIdentities` 中的这一项——依赖声明中应用机密的 test 值本来也注入 `functionalTests` 与核验（`runtime/candidate.md`、`runtime/independent-test.md`），用例照常读取 `AIDH_SECRET_TEST_HOOKS_TOKEN` |

### 9.2 待验证假设

| 编号 | 假设 | 依赖它的决定 | 验证失败时的后备 |
|---|---|---|---|
| H-1 | 测试环境的 HTTPS 网关能转发 Socket.IO：WebSocket 升级或至少 HTTP 长轮询（普通请求一定能转发） | 实时推送方案 | Socket.IO 在 WebSocket 不通时自动退回长轮询，不需要改代码；单实例下长轮询无需粘性会话 |
| H-2 | 探测脚本的 PostgreSQL 握手对真实 `postgres:16` 容器可用（本环境没有 PostgreSQL，只验证了 SCRAM 计算和连不上的情况） | 第 6 步依赖探测 | 探测失败时按平台反馈修正脚本（属于编码计划的文件，按规定以 `replan` 回到本步骤） |
| H-3 | 依赖声明中的应用机密会注入到服务容器（`AIDH_SECRET_TEST_HOOKS_TOKEN`） | 测试环境开放造数入口 | 若没有注入，造数入口在测试环境不存在，`ac08`～`ac11`、`ac13`、`ac14`、`ac16`、`ac18` 中依赖造数的部分会失败并给出明确原因；这时以 `asks` 请技术负责人决定注入方式，不改用别的开关 |
| H-4 | `postgres:16` 镜像以 `999:999` 非 root 运行、`PGDATA` 在挂载点子目录时能正常初始化 | 依赖容器 | 失败时改用 `postgres:16-alpine`（用户 `70:70`），属于依赖声明修订 |
| H-5 | 运行 `functionalTests` 的环境能访问 npm 仓库（命令里含 `npm ci`） | e2e 运行 | 不能访问时平台会在第 8 步报错；改为依赖 `developerSetupCommands` 已安装的 `node_modules` |

### 9.3 规格问题

没有发现与意图矛盾、缺少必须规则或做不到的规格条目。上面的 R-3、R-4 是规格边界外的情况，记录在此供批准时参考，不改变规格。

## 10. 本计划自定的技术做法（不改变已确认的产品行为）

- D-1 象棋坐标采用 ICCS（列 a～i、行 0～9），接口、无障碍名称与测试统一使用。理由：通行记法，便于核验对照。
- D-2 走棋与德州行动都带 `moveNumber`/`handNo`，防止网络重试造成重复走子。
- D-3 德州玩家掉线超过 60 秒后，这一手里再轮到他时立即按超时处理（过牌或弃牌），不再等 30 秒。理由：规格 FR-065 写“这一手剩下的行动都按超时处理”，结果（过牌或弃牌）与等满 30 秒相同，只是不让其他玩家再白等；请技术负责人批准时确认。
- D-4 改变状态的请求要求 `X-Requested-With: deongame` 请求头，防跨站请求伪造。理由：宪章“验证输入、最小权限”。
- D-5 发牌含烧牌（§5.2），与正常规则一致；造数入口 4 的牌序按含烧牌的顺序解释。
- D-6 大厅房间列表按创建时间新的在前，每页 10 行。
- D-7 页面提示、空列表说明、加载状态等辅助显示按 FR-072 由实现自定，并在实现报告中列出。

## 11. 拆分建议

推荐**不拆分**，按 §2.2 九步在同一交付中依次实现，每步按验收标准提交，实现报告“进度”记录当前步骤，编码会话中断时下一会话接着做。理由：两个游戏共用账号、大厅、房间、实时推送和计时，拆开后第二个交付仍要回改这些公共部分。

如果技术负责人希望降低单次交付的风险，备选拆法：

1. 交付 A（先）：账号、大厅、房间、盲棋联机与人机、计时认输掉线（象棋部分）——AC1～AC11、AC16～AC19 的象棋部分；德州扑克游戏卡在大厅中显示但不可创建。
2. 交付 B（后）：德州扑克房间、规则、电脑玩家、负数筹码、德州计时与掉线——AC12～AC15，以及 AC3、AC16、AC18 的德州部分。

注意：备选拆法中交付 A 的大厅暂时不能创建德州房间，属于范围变化，需要产品负责人同意。
