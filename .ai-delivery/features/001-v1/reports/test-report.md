# DeonGame V1 独立测试报告（第 9 步，第 1 轮，全量）

- 测试环境：`AIDH_SERVICE_WEB_URL`（https://cand-a9960465e059.eastus2.cloudapp.azure.com），候选提交 `2917940e027078f77b7889ce70dcb79679aa781e`。
- 依据：意图第 3 版 AC1～AC19；规格 FR-001～FR-072、A-01～A-09、观感检查点 LF-001～LF-013；原型第 3 轮（`prototype/`）；编码计划 §4 接口契约、§6 可测性约定（造数入口只在需要的条目使用，只作用于本次自建的 `t_` 测试账号）。
- 方法：临时 Playwright 脚本（仓库外 `/tmp/vt`）驱动 Chromium，桌面 1440×900 与手机竖屏 390×844；纯数据规则经公开接口验证并保存接口返回。每个条目使用独立新建的测试账号。造数令牌只放在请求头，不写入任何证据。
- 证据目录：`evidence/`（按条目分子目录）。
- 补录说明（2026-12-01 续做会话）：上一次提交时，各条引用的 `steps-and-api.log`（含 AC16、AC18 的 `xq-`/`pk-steps-and-api.log`）与 `evidence/LF/app/steps-and-measurements.log` 没有写进 `evidence/`，平台检查判为“证据不存在”。本会话没有补写或改写旧记录，而是在同一测试环境、同一候选版本上，用临时脚本（仓库外 `/tmp/vt2`）经公开接口和造数入口把每条的关键操作重新跑了一遍。脚本逐个请求记下请求与响应（口令、Cookie、造数令牌都已省略），每个判定点写一行 `CHECK [PASS/FAIL]`。这些记录中的账号与房间号是本次新建的，与先前截图里的不同。AC5、AC7、AC15、AC18 象棋这 4 份记录第一次重跑时出现过 `FAIL`，原因都在脚本：取错了着法记录的方向（着法列表最新的在前），选错了走法（例如兵位暗子翻开后是仕，脚本仍按直走去走，产品拒绝是对的），或者没有替中途加入的玩家行动。修正脚本后，该条整条重跑，最终各记录都是 `FAIL 0`。重跑结果与先前结论一致，没有改变任何一条的判定。

## 要判定的条目与预期

| 编号 | 考什么 | 风险 | 预期结果（出处） |
|---|---|---|---|
| AC1 | 注册 | 中 | 新用户名注册成功→登录页提示→可登录；占用名（含大小写不同，A-01）被拒并提示“这个用户名已被占用”；格式不符（FR-002）被拒并在输入项旁说明 |
| AC2 | 登录与退出 | 高 | 正确登录进大厅；错误密码/不存在用户统一“用户名或密码错误”；未填提示；退出需确认，回登录页“已退出”；未登录访问大厅/房间被带到登录页“请先登录”，接口 401 |
| AC3 | 大厅 | 中 | 两个游戏卡；可加入房间列表、筛选；象棋只列等待中联机房，德州列未满 9 人房；人机不列 |
| AC4 | 象棋联机房间 | 高 | A 建房后 B 列表可见；B 加入自动开局，同一盘棋，A 走一步 B 立即看到；第三人加入被拒“房间已满，无法加入” |
| AC5 | 人机对战 | 中 | 点“和电脑对战”开局，玩家执红；电脑自动走合法棋；可一直进行到结束 |
| AC6 | 开局布局 | 高 | 将帅明摆 e0/e9；每方 15 暗子在本方原始位置；任何接口/页面查不到暗子身份；多局排列不同 |
| AC7 | 暗子走法 | 高 | 暗子第一步只能按位置类型走（马位按马、炮位按炮、兵位按兵、车/相/仕位），不符被拒并提示 |
| AC8 | 翻开 | 高 | 走完立即翻开，双方看到身份；之后按真实身份走；暗子被吃亮出身份并标“暗” |
| AC9 | 过河 | 高 | 翻开后的士、象可在对岸、过河、离开九宫，不被拒 |
| AC10 | 胜负 | 高 | 将死/困毙判负，双方看到结果；自将/照面的走法被拒 |
| AC11 | 积分 | 高 | 联机胜 +10、负 −10（不足 10 减到 0）、和棋不变；顶栏显示；重新登录不变 |
| AC12 | 德州房间与牌局 | 高 | 建房、他人加入；≥2 人可开始；盲注 10/20、两张底牌、翻牌 3、转牌 1、河牌 1；按序行动，弃/过/跟/加 |
| AC13 | 德州结算 | 高 | 按牌型比牌、只剩一人直接赢、平分；显示本手输赢与余额 |
| AC14 | 负数筹码 | 高 | 每手额度 1000、下注不超 1000；输赢计入余额；负数显示负号并醒目；继续参加、继续扣；换房/重登不变 |
| AC15 | 德州电脑玩家 | 中 | 房主加/移电脑；最多 9 人、至少 2 人；1 真人 + 电脑可开；电脑自动合法行动 |
| AC16 | 超时 | 高 | 象棋 60 秒未走判负；德州 30 秒未行动可过则过否则弃，牌局继续 |
| AC17 | 认输 | 高 | 确认后立即结束判负，双方看到；联机按负计分 |
| AC18 | 断线重连 | 高 | 60 秒内回到原对局看到最新局面并继续；超时未回按超时（象棋判负、德州自动过/弃） |
| AC19 | 人机不计分 | 高 | 人机胜/负/认输/超时后积分不变 |
| LF-001～LF-013 | 观感检查点 | 中 | 按规格“观感检查点”与原型第 3 轮逐屏对照 |

## 进度

- 已验：AC1～AC19、LF-001～LF-013（全部，结论见下）。
- 续做会话（2026-12-01）：补上了缺失的 21 份 `steps-and-api.log` 与 `evidence/LF/app/steps-and-measurements.log`，都是重新实测得到的，见上面的“补录说明”。另修正了“观察 1”中关于手机大厅横向滚动的描述。
- 剩余：无
- 下一步：提交结果信封（已提交）

## 逐条结论

### AC1 注册 —— 达标

- 预期：新用户名注册成功、回登录页提示后可登录；已占用用户名（含仅大小写不同，A-01）被拒并提示；格式不符（FR-002）被拒并在输入项旁说明；新账号积分 1000、余额 1000（FR-004）。
- 操作与结果：界面注册 `t_rp02jtvsk5` → 跳到 `/login?notice=registered`，显示“注册成功，请用新账号登录。”并自动填好用户名 → 登录进入大厅，顶栏积分 1,000、余额 1,000。再用同名、全大写同名注册，均停留在注册页，用户名输入项下方显示“用户名“…”已被占用，请换一个。”，接口 `409 USERNAME_TAKEN`。用户名 `ab`、17 位、含 `-!`，密码 5 位、33 位，两次密码不一致，均被拒并在对应项下说明原因（接口 `400 VALIDATION_FAILED`）。合法中文用户名 + 6 位密码注册 `201`。
- 证据：`evidence/AC1/01-register-empty.png`、`02-after-register-login.png`、`03-lobby-after-login.png`、`04-dup-same.png`、`05-dup-case.png`、`06-format-errors.png`、`steps-and-api.log`。

### AC2 登录与退出 —— 达标

- 预期：正确凭据进大厅；密码错/用户不存在统一提示“用户名或密码错误”；未填提示两项都要填；退出需确认，回登录页提示已退出；未登录（含退出后）访问大厅/房间被带到登录页“请先登录”（FR-005～FR-007）。
- 操作与结果：未登录访问 `/lobby`、`/xiangqi/…`、`/poker/…` 均跳 `/login?notice=auth-required`，显示“请先登录。未登录不能进入大厅和房间。”；`/api/me`、`/api/rooms` 返回 `401`。空提交提示“请填写用户名和密码。”；错误密码与不存在用户提示相同“用户名或密码错误，请重新输入。”，停留在登录页；密码框为 `type=password`。正确登录进入 `/lobby`。点“退出登录”弹确认框（“取消”后仍在大厅），“确定”后到 `/login?notice=logged-out`“你已退出登录。”，Cookie 已清除，再访问 `/lobby` 被拦截；旧会话 Cookie 调 `/api/me` 返回 `401`。
- 证据：`evidence/AC2/01-unauth-lobby-redirect.png`～`07-lobby-after-logout-redirect.png`、`steps-and-api.log`。

### AC3 大厅 —— 达标

- 预期：大厅有“中国象棋（盲棋）”“德州扑克”两个游戏与可加入房间列表（含筛选）；象棋只列等待对手的联机房，德州列未满 9 人的房，人机对局不列；列表变化不需刷新（FR-010～FR-013）。
- 操作与结果：B 先打开大厅（空列表说明），随后 A 在界面创建象棋房、D 经接口创建德州房、C 开人机对局；B 不刷新，约 2.5 秒内列表出现“t_dhl6jkmwgb的房间 德州扑克 1/9 等待开始”与“t_ae4t2u5w7d的房间 中国象棋（盲棋）房主 积分 1,000 1/2 等待对手”，各有“加入”按钮；人机房不在列表（接口 `items` 中也没有）。页签“中国象棋（盲棋）”“德州扑克”只显示对应房间。象棋房两人后从列表消失。
- 证据：`evidence/AC3/01-lobby-B-before.png`、`02-lobby-B-realtime-list.png`、`03-tab-xiangqi.png`、`04-tab-poker.png`、`steps-and-api.log`。

### AC4 象棋联机房间 —— 达标

- 预期：A 建房 → B 列表可见 → B 加入自动开局（A 执红、B 执黑），双方同一盘棋；A 走一步 B 立即看到；满两人后第三人不能加入（FR-034、FR-015）。
- 操作与结果：A 在大厅点象棋“创建房间”→“创建”，进入等待界面；B 在列表点“加入”，双方页面开局，接口 `status=playing`，A `side=red`、B `side=black`，双方 `board` 完全一致（逐子比较）。B 界面己方黑子在下方。A 点 `a3` 暗子，提示“这枚暗子在兵位，第一步按兵的走法走…”，只标出 `a4`；点 `a4` 后 B 界面 21 ms 内显示该子到 `a4` 并翻开为“炮”，着法记录“1. 红 暗子(兵位) a3→a4 → 翻开为 炮”，轮到 B 并开始 60 秒倒计时。A 在 B 回合走棋 `409 NOT_YOUR_TURN`“还没轮到你”；B 走红子 `422 NOT_OWN_PIECE`。第三人 E 加入 `409 ROOM_FULL`“房间已满，无法加入”；直接打开房间地址被带回大厅并提示“你不在那个房间里，或房间已关闭。”。
- 证据：`evidence/AC4/01-A-create-confirm.png`～`08-third-player-direct-url.png`、`state-A-start.json`、`state-B-start.json`、`steps-and-api.log`。

### AC6 开局布局 —— 达标

- 预期：将帅明摆 `e0`/`e9`；每方 15 枚暗子在本方 15 个原始位置，每方构成 2 车 2 马 2 相 2 仕 2 炮 5 兵；双方都查不到暗子身份（界面、接口、实时推送）；多局排列不总相同（FR-020～FR-023）。
- 操作与结果：A 建房、B 加入，连续 5 局（认输后双方“再来一局”）。每局双方 `GET state` 都是 32 子：2 个明子（红帅 `e0`、黑将 `e9`），30 个 `hidden:true` 的暗子，每个暗子 `type:null`、`positionType` 与所在原始位置一致。用造数入口 3 读取真实身份（只作对照）：每方构成正确、都在本方原始位置；5 局得到 5 种不同排列。页面 30 个暗子的无障碍名称只写“黑方暗子（车位）”这类位置类型；页面 HTML、`localStorage` 与 39 个 WebSocket 推送帧中没有任何带非空 `type` 的暗子。界面上暗子显示为带“暗”字的背面棋子，将帅明摆（红方视角与黑方视角各一张）。
- 证据：`evidence/AC6/01-red-view-start.png`、`02-black-view-start.png`、`03-black-view-game5.png`、`state-red-game1.json`、`state-black-game1.json`、`hidden-truth-5-games.txt`、`ws-frames-sample.txt`、`page-red.html`、`steps-and-api.log`。

### AC7 暗子走法 —— 达标

- 预期：暗子第一步只能按所在原始位置的类型走（车、马含蹩腿、炮含隔子吃、相含田字、仕限九宫、兵只向前一格），不符合的被拒绝，棋子留在原处，提示“暗子在 X 位，第一步只能按 X 走”（FR-024、FR-031）。
- 操作与结果：界面点红方 `b0` 暗子，提示“这枚暗子在马位，第一步按马的走法走…”，只标出 `a2`、`c2`；点 `b2` 暗子只标出炮的直线与隔子吃 `b9`；点 `b0` 后点不合规的 `b1`，棋子仍在 `b0`，提示区与浮层显示“暗子在马位，第一步只能按马走”。开局时接口给出的红方 `legalMoves` 与位置类型完全一致（如 `a3:[a4]`、`d0:[e1]`、`c0:[e2,a2]`）。接口逐类提交非法走法：马位直走/马腿被挡（`b0→d1`）、炮位斜走/不隔子吃（`b2→b7`）、车位斜走、相位直走/斜一格/走两田过河、仕位直走/出九宫、兵位横走/走两格/后退/斜走，全部 `422 HIDDEN_PATTERN` 且提示对应位置类型；走到己子 `422 OWN_PIECE_AT_TARGET`；之后 `moveNumber` 仍为 0。合法第一步：马位 `b0→c2`（翻开为兵，仍按马走）、炮位 `b2→b9` 隔子吃、相位 `c0→e2`、仕位 `d0→e1`、车位 `a0→a2`、兵位 `g3→g4` 全部 `200`，`movedAs` 为位置类型，翻开身份与造数入口 3 的真实身份一致。
- 证据：`evidence/AC7/01-select-horse-b0.png`、`02-select-cannon-b2.png`、`03-invalid-target-click.png`、`04-after-legal-first-moves.png`、`legalMoves-red-move0.json`、`state-after.json`、`steps-and-api.log`。

### AC8 翻开 —— 达标

- 预期：暗子走完一步（含吃子）立即翻开，双方看到身份；之后只能按真实身份走；未翻开就被吃的暗子对双方亮出身份，被吃区带“暗”标，着法记录写明（FR-025、FR-027、FR-028）。
- 操作与结果：联机对局用造数入口 2 布置局面（红 `b0` 暗子真身为车、`h2` 暗子真身为兵；黑 `h9` 暗子真身为车、`a9` 真身为马等）。布置后黑方接口里 `b0`/`h2` 只有 `positionType`，`type:null`。红 `h2→h9`（按炮隔 `h7` 吃）：`revealed:"pawn"`、`captured:{side:black,type:rook,wasHidden:true}`；黑方界面 `h9` 立刻显示红“兵”，浮层“被吃的暗子亮出身份：車（车）”，“对方吃掉的我方棋子”显示“車”带“暗”标，红方“我方吃掉的对方棋子”同样显示；着法记录“1. 红 暗子(炮位) h2→h9 吃 暗子（亮出：車） → 翻开为 兵”。黑 `a9→a8`（按车走）翻开为马；随后该马直走 `a8→a7` 被拒 `PIECE_PATTERN`“马走日，且不能蹩马腿”，按马走 `a8→b6` 成功；红 `b0→c2`（按马走）翻开为車，黑方界面 `c2` 为“红方俥”；之后按马形 `c2→d4` 被拒“车只能直走…”，直走 `c2→c8` 成功；翻开的兵在对方底线横走 `h9→g9` 成功。
- 证据：`evidence/AC8/01-red-position.png`、`02-red-after-capture-hidden.png`、`03-black-after-capture-hidden.png`、`04-red-final.png`、`05-black-final.png`、`state-red-final.json`、`state-black-final.json`、`steps-and-api.log`；另见 AC7 中 `b2→b9` 隔子吃暗子的记录。

### AC9 过河 —— 达标

- 预期：翻开的士、象可在对岸、可过河、离开九宫，按士（斜一格）、象（田字、塞象眼）的步法继续走，不被拒（FR-026）。
- 操作与结果：造数布置翻开的红相 `c4`、红仕 `d1`/`g7`（`g7` 已在对岸）、黑象 `g5`、黑士 `d5`。界面点红相 `c4`，提示“相（已翻开）按相的正常走法走。翻开后的相可以离开九宫、过河。”，可走点含过河的 `a6`；点 `a6` 完成过河。随后接口：黑象过河 `g5→i3`、红相在对岸 `a6→c8`、黑士过河离开九宫 `d5→e4`、红仕离开九宫 `d1→c2`、黑士在对岸 `e4→f3`、红仕在对岸 `g7→h8`、黑象深入红方底线 `i3→g1`、红相 `c8→a6` 全部 `200`；塞象眼的 `c8→e6`（`d7` 有子）被拒“相走田字，且不能塞相眼”。双方界面显示对岸的士、象与完整着法记录。
- 证据：`evidence/AC9/01-red-elephant-c4-targets.png`、`02-red-elephant-crossed-to-a6.png`、`03-red-final.png`、`04-black-final.png`、`state-final.json`、`steps-and-api.log`。

### AC10 胜负 —— 达标

- 预期：被将死或无子可走（困毙）的一方负，双方都看到结果与原因；走后自己被将军或将帅照面的走法被拒；被将军时提示“你被将军了”（FR-029～FR-032、FR-038）。
- 操作与结果：①造数布置一步杀，红方在界面点 `b0` 再点 `b9`：`status=ended`，`result={winner:red, reason:checkmate, scored:true}`；红方弹窗“你赢了 / t_mbif5jn0l3被将死。/ 象棋积分 1,000 → 1,010（+10）”，黑方弹窗“你输了 / 你被将死。/ 象棋积分 1,000 → 990（-10）”；结束后再走棋 `409 GAME_NOT_ACTIVE`。②困毙局面（黑只剩将、红 `a7→a8` 后黑无合法着且未被将军）：`reason:stalemate`，黑方弹窗“你输了 / 你无子可走（困毙）。”。③被牵制的马离线 `d4→c6` 被拒 `SELF_CHECK`“这样走后你的帅会被将军”；炮离开将帅之间 `e4→a4` 被拒 `FLYING_GENERAL`“这样走后将帅会照面”；暗子挡在将帅之间时帅移到同一列被允许。④红方被车将军：提示区“你被将军了！必须应将…”，帅有红圈标记；不应将的 `a1→a2`、暗兵 `c3→c4` 被拒；界面点 `a1` 只标出 `e1`，点 `a2` 提示“这样走后你的帅会被将军”；垫车 `a1→e1` 成功。
- 证据：`evidence/AC10/01-mate-in-one-before.png`、`02-mate-red-dialog.png`、`03-mate-black-dialog.png`、`04-stalemate-black-dialog.png`、`05-in-check-hint.png`、`06-in-check-illegal-click.png`、`state-checkmate.json`、`state-stalemate.json`、`steps-and-api.log`。

### AC11 积分 —— 达标

- 预期（FR-040～FR-042）：联机结束胜方 +10、负方 −10，负方不足 10 时扣到 0（胜方仍 +10），和棋不变；顶栏与结算框显示，重新登录不变；每局只结算一次；象棋不影响筹码。推算：1000/1000 → 1010/990；负方 6 → 0（−6）；负方 10 → 0；负方 0 → 0；负方 11 → 1；和棋 500/7 → 500/7。
- 操作与结果：用造数入口 6 设好起始积分、入口 2 布置一步杀后由红方走杀，`/api/me` 实测：1000/1000→1010/990；1000/6→1010/0；50/10→60/0；0/0→10/0；0/11→10/1，全部与推算一致。负方界面结算框“你输了 / 你被将死。/ 象棋积分 6 → 0（-6）/ 积分最低为 0，不会减成负数”，顶栏 0；胜方“象棋积分 1,000 → 1,010（+10）”，顶栏 1,010。双方重新登录后接口与大厅顶栏仍为 1010 与 0；对局结束后再认输 `409 GAME_NOT_ACTIVE`，积分不再变。只剩将帅的和棋：`reason:bare-kings`，500/7 不变，结算框“和棋 / 双方都只剩将帅，判和。/ 象棋积分 500 → 500（不变）”。下完象棋后双方筹码余额仍为 1000。
- 证据：`evidence/AC11/01-loser-6-to-0-dialog.png`、`02-winner-dialog.png`、`03-loser-relogin-lobby.png`、`04-draw-dialog.png`、`steps-and-api.log`。

### AC17 认输 —— 达标

- 预期：对局中可随时认输，需再确认；确认后立即结束判认输方负，双方看到结果；联机按负计分（FR-037、FR-040）。
- 操作与结果：联机对局黑方点“认输”，弹框“确定认输吗？认输后对局立即结束，判你负，象棋积分 -10（最低为 0）。”，点“继续下棋”后对局仍 `playing`；再点“认输”→“认输”：`result={winner:red, reason:resign}`，黑方弹窗“你输了 / 你认输了。/ 象棋积分 1,000 → 990（-10）”，红方弹窗“你赢了 / t_rb3pen3fqs认输了。/ 1,000 → 1,010（+10）”，`/api/me` 1010/990。再来一局（红黑互换）后，不在自己回合的一方认输同样立即生效并按负计分（990→1000、1010→1000）。
- 证据：`evidence/AC17/01-resign-confirm.png`、`02-resigner-dialog.png`、`03-opponent-dialog.png`、`steps-and-api.log`。

### AC5 人机对战 —— 达标

- 预期：大厅点“和电脑对战”直接开局，玩家执红先走；电脑自动走符合盲棋规则的棋，等待时显示“电脑正在思考…”；对局可进行到结束（FR-036、A-04）。
- 操作与结果：界面点象棋卡“和电脑对战”进入 `/xiangqi/…`，`mode=ai`、玩家 `side=red`，对手“电脑”（`isBot:true`）。玩家每步随机选一个合法着（优先吃子）连续下：电脑每次都在约 1 秒内自动应着，轮到电脑时提示区显示“电脑正在思考…”、`turnDeadline=null`；共 19 个电脑着法，逐个按独立规则核对（走的是黑子；暗子按位置类型、明子按真实身份走；落点几何符合该棋子走法；不吃己子），0 个不符。对局以电脑将死玩家结束：`result={winner:black, reason:checkmate, scored:false}`，弹窗“你输了 / 你被将死。/ 和电脑的对局不计积分”。（AC19 中另有电脑在布置局面下找到一步杀 `b2→b0`。）
- 证据：`evidence/AC5/01-ai-start.png`、`02-ai-thinking.png`、`03-ai-game-final.png`、`final-state.json`、`steps-and-api.log`。

### AC12 德州扑克房间与牌局 —— 达标

- 预期：可建房、他人可加入；≥2 人房主可开始（不足 2 人、非房主不能）；每手：盲注 10/20、每人两张底牌、翻牌 3、转牌 1、河牌 1；按顺序行动；可弃牌、过牌、跟注、加注；两人时庄家下小盲、翻牌前先行动、翻牌后后行动；进行中加入从下一手参加（FR-050～FR-053、FR-056～FR-058）。
- 操作与结果：A 在大厅德州卡“创建房间”进入等待界面；1 人时开始 `409 NOT_ENOUGH_PLAYERS`“至少 2 人才能开始”；B 在大厅列表点“加入”入座；B 点开始 `403 NOT_OWNER`。A 点“开始”：第 1 手庄家 = 小盲 = A（10）、B 大盲（20），底池 30，A 先行动，各自只看到自己的两张底牌（对方 `holeCards:null`，界面为牌背）。B 抢先行动 `409 NOT_YOUR_TURN`。A 用滑块设 60，按钮变“加注到 60”并成功；B 面对加注时过牌被拒 `CANNOT_CHECK`、加到 80 被拒 `RAISE_TOO_SMALL（minRaiseTo 100）`、加到 1001 被拒 `RAISE_EXCEEDS_STACK`，点“跟注 40”成功；翻牌 3 张、B（非庄）先行动，过牌；A 下注 100、B 跟注；转牌第 4 张，过牌—过牌；河牌第 5 张，B 下注 200、A 点“跟注 200”，摊牌。第 2 手庄家移到 B（小盲且翻牌前先行动）；第 3 手 A 点“弃牌”。B 的 36 个推送帧中：A 的底牌只在第 1、2 手摊牌时出现，第 3 手（A 弃牌）从未出现；翻牌前 `board` 为空，未发的公共牌没有提前出现。进行中加入见 AC15（C 在第 2 手加入，`waitingForNextHand:true`，不参加本手、第 4 手起参加）。
- 证据：`evidence/AC12/01-owner-waiting-room.png`～`07-river-A-facing-bet.png`、`h1-preflop-state-A.json`、`h1-preflop-state-B.json`、`B-ws-frames.txt`、`steps-and-api.log`；`evidence/AC15/05-C-joined-mid-hand.png`。

### AC13 德州扑克结算 —— 达标

- 预期：比牌按牌型大小；只剩一人直接赢；平局平分；每人看到本手输赢与余额（FR-059、FR-060）。推算：第 1 手每人投入 60+100+0+200=360，底池 720，A（一对 A）胜 B（一对 K）：A +360 → 1360，B −360 → 640；第 2 手公共牌 T J Q K A 顺子，双方都打公共牌，底池 40 平分各 20，余额不变；第 3 手 A 小盲 10 后弃牌，B 赢底池 30：A −10 → 1350，B +10 → 650。
- 操作与结果（造数入口 4 指定牌序）：第 1 手 `winners=[A 720, one-pair, bestCards As Ah 7d 9s Jc]`，两家底牌对所有人亮出，`/api/me` 1360/640；A 结算面板“t_pakgpp7xiw 以一对赢得底池 720 / 你本手 +360，筹码余额 1,000 → 1,360 / 4 秒后自动开始下一手”，B 面板“你本手 −360，筹码余额 1,000 → 640”，组成牌型的牌高亮。第 2 手两名赢家各 20、`delta 0`，余额 1360/640。第 3 手 `showdown:false`、`revealed:[]`，B 得 30，`/api/me` 1350/650。全部与推算一致。
- 证据：`evidence/AC13/01-h1-showdown-A.png`、`02-h1-showdown-B.png`、`03-h2-split-A.png`、`04-h3-fold-win-B.png`、`h1-result-A.json`、`steps-and-api.log`（结算推算与比对）；`evidence/AC12/steps-and-api.log`（同一房间的完整请求记录）。

### AC14 负数筹码 —— 达标

- 预期：不论余额多少每手都以 1000 额度参加、本手下注不超 1000；本手输赢计入余额；余额可为负且继续扣，负数带负号、醒目显示；仍可参加下一手；换房间、重新登录后不变（FR-061～FR-063）。推算：A 余额 50，全下输 → −950；再全下输 → −1950；再全下赢 1000 → −950。
- 操作与结果：造数入口 6 把 A 余额设为 50。第 1 手 A 本手额度仍为 1000（`maxRaiseTo 1000`，加到 1001 被拒“这一手最多下注到 1000”）；A 全下、B 跟注，A 输：`balanceBefore 50 → balanceAfter -950`，结算面板“你本手 −1,000，筹码余额 50 → -950 / 余额为负也能照常参加下一手，下一手仍按 1,000 额度参加。”，顶栏“-950”（class `neg`，红色）。第 2 手 A 照常入局、额度 1000，再输：−950 → −1950。第 3 手 A 赢 1000：−1950 → −950。离开房间、重新登录后 `/api/me` 为 −950；新建另一个德州房（加电脑）座位显示“余额 -950”，开局后 A 入局、额度 1000；大厅顶栏同样红色 −950。
- 证据：`evidence/AC14/01-A-balance50-allowance1000.png`～`07-lobby-negative-topbar.png`、`steps-and-api.log`。

### AC15 德州扑克电脑玩家 —— 达标

- 预期：房主可在等待开始时加入/移除电脑；最多 9 人、至少 2 人；1 真人 + 1 电脑可开始；电脑自动做合法行动；电脑座位写“电脑玩家，不计余额”；非房主不能操作；牌局中不能加电脑（FR-050、FR-051、FR-055、A-05）。
- 操作与结果：房主在界面点空座位“+ 加入电脑玩家”8 次，得到“电脑 1”～“电脑 8”，页面“在座 9 / 9 人”，加电脑按钮消失；再加 `409 TABLE_FULL`；真人加入 `409 ROOM_FULL`，大厅不再列出。电脑座位显示“电脑玩家，不计余额”（`chipBalance:null`）。点 7 次“移除电脑玩家”剩 1 个电脑。B 入座后加/移电脑均 `403 NOT_OWNER`。1 真人 + 1 电脑点“开始”成功；牌局中加电脑 `409 NOT_WAITING`。连续 3 手电脑自动行动（大盲、小盲、过牌、跟注、下注 27 等，均在规则内，牌局正常推进到摊牌）。
- 证据：`evidence/AC15/01-waiting-empty-seats.png`、`02-full-9-seats.png`、`03-one-human-one-bot.png`、`04-bot-thinking-or-acted.png`、`05-C-joined-mid-hand.png`、`06-C-in-next-hand.png`、`log-entries.json`、`steps-and-api.log`。

### AC16 超时 —— 达标

- 预期：象棋每步 60 秒，轮到方未走判超时负（联机按负计分），每走一步重新计时，双方信息条显示剩余秒数；德州每次行动 30 秒，到时可过牌则自动过牌、否则自动弃牌，牌局继续，界面提示（FR-043、FR-064）。
- 操作与结果（时限两侧用造数入口 1 快进，计时本身先实测几秒）：象棋：开局 `turnDeadline` 约 59 秒，红方信息条从 0:59 实时走到 0:56，黑方页面同步显示；红走一步后黑方剩余重置为 60 秒。快进 57 秒后仍 `playing`、剩 3 秒（黑方信息条 0:02）；再快进 5 秒：`result={winner:red, reason:timeout}`，黑方弹窗“你输了 / 你在 60 秒内没有走棋，超时判负。/ 1,000 → 990（-10）”，红方“你赢了 … 1,000 → 1,010（+10）”。德州：小盲 A 面对大盲（不能过牌），界面“剩余 28 秒”；快进 25 秒仍轮到 A（剩约 2 秒）；再快进 5 秒：A `lastAction={fold, auto:timeout}`，本手结束 B 得底池 30，B 页面 A 的座位“超时自动弃牌”，牌局记录“… 超时，自动弃牌”。第 2 手 A 为大盲可过牌，快进 31 秒后 A `lastAction={check, auto:timeout}`，牌局进入翻牌继续。
- 证据：`evidence/AC16/01-xq-countdown.png`、`02-xq-black-few-seconds-left.png`、`03-xq-timeout-loser.png`、`04-xq-timeout-winner.png`、`05-pk-action-countdown.png`、`06-pk-timeout-autofold-B-view.png`、`07-pk-timeout-autocheck-continues.png`、`xq-steps-and-api.log`、`pk-steps-and-api.log`。

### AC18 断线重连 —— 达标

- 预期：对局中掉线，60 秒内重新登录可回到原对局，看到掉线期间最新局面并继续；对方看到掉线标记与倒计时；超时未回：象棋判负（联机计分、人机不计分），德州剩余行动按超时处理，这一手结束后离座（FR-016、FR-044、FR-045、FR-065）。
- 操作与结果：象棋：A（红）关闭浏览器，B 页面红方信息条显示“已掉线”，接口 `connected:false`、回连截止约 57 秒；B 趁机走 `a6→a5`。A 在新浏览器界面登录，大厅顶部横幅“你有一局盲棋还没下完…剩余 57 秒…回到对局”；点“回到对局”回到棋盘，看到 B 刚走的一步（横幅“已重新连接…对方最近走了一步：黑 暗子(卒位) a6→a5 → 翻开为 車…本步剩余 59 秒”），B 页面掉线标记消失；A 继续走棋成功。A 在对方回合掉线、B 走完后快进到回连截止（早于 A 本步截止）：`reason:disconnect`，A 990、B 1010。人机对局玩家掉线不回：`reason:disconnect`、`scored:false`，积分 55 不变。德州（A、B、电脑三人）：A 关闭浏览器，B 页面 A 座位“掉线 … 掉线，等待超时…”并有提示条“…60 秒内未回来，这一手结束后自动离座。剩余 57 秒”；A 重新登录后大厅横幅“你正在德州扑克牌桌上，这一手还没结束…回到对局”，回到牌桌看到自己的底牌与当前牌面，接着“跟注 20”成功。下一手 A 再次掉线并快进超过 60 秒：A 的行动被自动处理（`check, auto:timeout`），这一手结束后 A 离座（下一手座位上已无 A，`/api/me.currentRoom=null`）。
- 补录重跑说明：重跑象棋第 3 步时，A 掉线的时刻紧接在 B 走完之后，所以快进后回连截止和本步截止同时到期，结果为 `reason:timeout`、A 判负（990/1010）。这仍然符合“超过时限未回，按超时处理（象棋判负）”。界面上的 `disconnect` 结果见上面的截图记录。
- 证据：`evidence/AC18/01-xq-opponent-disconnected-countdown.png`～`05-xq-opponent-not-back.png`、`06-pk-B-sees-A-disconnected.png`～`10-pk-A-left-seat.png`、`xq-steps-and-api.log`、`pk-steps-and-api.log`。

### AC19 人机不计分 —— 达标

- 预期：和电脑的盲棋对局无论胜、负、和、认输、超时、掉线，积分都不变，结算框写明不计积分（FR-041、FR-038）。
- 操作与结果：造数入口 6 把积分设为 37，在同一人机房间里依次：布置一步杀后玩家在界面将死电脑（`checkmate, scored:false`，弹窗“你赢了 / 电脑被将死。/ 和电脑的对局不计积分 / 象棋积分仍为 37”）；认输（弹窗“你输了 / 你认输了。/ 和电脑的对局不计积分”）；快进 61 秒超时（`timeout`）；布置局面后电脑走出一步杀 `b2→b0`（`checkmate`，弹窗“你被将死。… 不计积分”）；只剩将帅和棋（`bare-kings`）；关页面后快进（结束，`scored:false`）。每次后 `/api/me` 都是 37，大厅顶栏 37。掉线未回的人机对局另在 AC18 中以 `reason:disconnect` 验证，积分 55 不变；AC5 的整局也是 1000 不变。
- 证据：`evidence/AC19/01-ai-game-start.png`～`05-lobby-score-unchanged.png`、`steps-and-api.log`；`evidence/AC18/xq-steps-and-api.log`（S5）。

### 观感检查点（对照原型第 3 轮）

方法：用 Playwright 打开原型页面（`evidence/LF/prototype/*.png`，右下角黄色状态面板与“已定 Rn”标记不算产品界面），与测试环境同类画面（`evidence/LF/app/*`，桌面 1440 与手机 390 各一张，`steps-and-measurements.log` 记录每页文档宽度与是否有控件超出视口）逐屏对照；各 AC 目录下的截图一并作为对照。桌面 1440 下所有页面文档宽度等于视口、没有控件超出视口。实现报告“与原型的不同之处”已申报：庄家标记用“庄”（原型“D”）、大厅分页用“上一页/下一页”、德州页多出“牌局记录”区，按已申报事项处理，不判不达标。

#### LF-001 深色游戏风格、醒目数字、负数醒目颜色 —— 达标
所有页面为深色背景、渐变按钮、霓虹卡片，与原型一致；顶栏积分与余额为大号金色数字；负余额（−2,340、−950、−1,950）为红色并带负号，顶栏数值带 class `neg`。证据：`evidence/LF/app/lobby-many-d.png`、`pk-waiting-owner-d.png`、`evidence/AC14/03-after-h2-negative.png`、`evidence/LF/prototype/lobby_html.png`。

#### LF-002 顶栏与返回入口 —— 达标
登录后大厅、象棋、德州页面顶栏都有 DeonGame、“象棋积分”、“德州筹码余额”、用户名、“退出登录”；象棋与德州页有“← 返回大厅”，象棋等待页与德州页有“离开房间”。证据：`evidence/LF/app/lobby-many-d.png`、`xq-waiting-d.png`、`xq-mid-red-d.png`、`pk-my-turn-d.png`。

#### LF-003 登录页、注册页卡片 —— 达标
居中单卡片；登录卡有用户名、密码、“登录”、去注册链接；注册卡有三项输入、每项格式提示（“3–16 个字符…”“6–32 位”）、新账号初始值说明、去登录链接；错误显示在对应输入项下方或卡片上方。证据：`evidence/LF/app/login-d.png`、`register-d.png`、`register-m.png`、`evidence/AC1/04-dup-same.png`、`evidence/AC2/03-wrong-password.png`、`evidence/LF/prototype/login_html.png`、`register_html_state_taken.png`。

#### LF-004 两张游戏卡 —— 达标
大厅上方并排两张卡：象棋卡为“帥”棋子造型图标、规则简介、“创建房间”“和电脑对战”；德州卡为绿色牌桌“♠”图标、规则简介、“创建房间”，与原型一致。证据：`evidence/LF/app/lobby-many-d.png`、`evidence/LF/prototype/lobby_html.png`。

#### LF-005 可加入的房间表格 —— 达标
页签“全部 / 中国象棋（盲棋）/ 德州扑克”；列为房间、游戏、房主（象棋附“积分 1,000”）、人数（德州“2 / 9（含电脑 1）”）、状态、“加入”；牌局进行中的德州房显示“牌局进行中 / 加入后从下一手开始”；空列表显示“暂时没有可加入的房间 / 创建一个房间等别人加入，或先和电脑下一盘盲棋。”；有未下完的对局时顶部“回到对局”横幅带秒数倒计时；12 个房间时分页（申报的“上一页/下一页”样式）。证据：`evidence/LF/app/lobby-many-d.png`、`lobby-page2-d.png`、`evidence/AC1/03-lobby-after-login.png`、`evidence/AC18/02-xq-lobby-return-banner.png`、`evidence/LF/prototype/lobby_html.png`、`lobby_html_state_reconnect.png`、`lobby_html_state_empty.png`。

#### LF-006 盲棋棋盘 —— 达标
木纹棋盘、河界“楚河”“汉界”；己方在下方（黑方视角翻转）；暗子为背面带“暗”字；明子红“帥仕相傌俥炮兵”、黑“將士象馬車砲卒”；选中棋子紫色圈、可走落点绿点（吃子红圈）、被将军的帅有红色脉冲圈。证据：`evidence/AC7/01-select-horse-b0.png`、`evidence/AC10/05-in-check-hint.png`、`evidence/LF/app/xq-mid-red-d.png`、`xq-mid-black-d.png`、`evidence/LF/prototype/xiangqi_html_state_mid.png`、`xiangqi_html_state_check.png`。

#### LF-007 信息条与侧栏 —— 达标
棋盘上下信息条：名字、“执红/执黑”、联机显示“积分 1,000”、人机显示“电脑”、本步剩余秒数、掉线显示“已掉线”，轮到方高亮绿色边框；侧栏有提示区、“被吃的棋子”（我方/对方分组，暗子被吃带“暗”标）、“着法记录”（最新在上）、“认输”。证据：`evidence/AC8/03-black-after-capture-hidden.png`、`evidence/AC18/01-xq-opponent-disconnected-countdown.png`、`evidence/AC19/01-ai-game-start.png`、`evidence/LF/app/xq-mid-red-d.png`。

#### LF-008 盲棋结算弹窗 —— 达标
大字“你赢了/你输了/和棋”与原因；联机“象棋积分 A → B（±N）”或“（不变）”，扣到 0 时注明“积分最低为 0，不会减成负数”；人机写“和电脑的对局不计积分”；按钮联机为“离开房间”“再来一局”，人机为“返回大厅”“再来一局”。证据：`evidence/AC11/01-loser-6-to-0-dialog.png`、`02-winner-dialog.png`、`04-draw-dialog.png`、`evidence/AC19/02-ai-win-unscored.png`、`evidence/LF/app/xq-result-loser-d.png`、`evidence/LF/prototype/xiangqi_html_state_mid_score_6_end_resign.png`。

#### LF-009 象棋等待对手 —— 达标
棋盘位置显示“等待对手加入…”、“房间已出现在大厅的房间列表中…”、“你是房主，执红先走”、“离开房间”“离开后房间关闭”，与原型一致。证据：`evidence/LF/app/xq-waiting-d.png`、`evidence/LF/prototype/xiangqi_html_state_waiting.png`。

#### LF-010 德州牌桌与标题 —— 达标
绿色椭圆牌桌，周围最多 9 个座位（9 人截图），自己固定在正下方；标题下“无限注 · 盲注 10/20 · 每手额度 1,000 · 每次行动 30 秒”。证据：`evidence/AC15/02-full-9-seats.png`、`evidence/LF/app/pk-my-turn-d.png`、`evidence/LF/prototype/poker_html.png`。

#### LF-011 座位与牌桌中央 —— 达标
座位显示名字、“小盲/大盲/庄/电脑/掉线/房主”标记、“本手剩余”、余额（电脑写“电脑玩家，不计余额”）、状态（过牌、跟注、思考中…、超时自动弃牌、掉线，等待超时…）；自己的底牌正面、别人牌背，摊牌时亮出；中央“第 N 手 · 翻牌/本手结束”、公共牌、底池。证据：`evidence/LF/app/pk-my-turn-d.png`、`pk-result-d.png`、`evidence/AC18/06-pk-B-sees-A-disconnected.png`、`evidence/AC16/06-pk-timeout-autofold-B-view.png`。

#### LF-012 操作栏 —— 达标
轮到自己时底部显示“本手额度 1,000 · 本手剩余 · 筹码余额”“你当前的牌：一对”“剩余 29 秒”、“弃牌”“过牌/跟注 X”、加注滑块、“½ 底池”“底池”“全下”、“下注 X/加注到 X”；剩余筹码不足以跟注时只剩“弃牌”“全下 1,000”（与原型同一写法）。证据：`evidence/LF/app/pk-my-turn-d.png`、`pk-facing-allin-d.png`、`pk-facing-allin.json`、`evidence/AC12/03-h1-preflop-A-to-act.png`。

#### LF-013 结算面板与等待开始 —— 达标
每手结束显示赢家、牌型、底池，摊牌高亮组成牌型的牌，“你本手 ±X，筹码余额 A → B”，负余额说明“下一手仍按 1,000 额度参加”，“N 秒后自动开始下一手”；等待开始时空座位“+ 加入电脑玩家”（房主可见）、电脑座位“✕”移除、“在座 N / 9 人”、“开始”。证据：`evidence/LF/app/pk-result-d.png`、`pk-waiting-owner-d.png`、`evidence/AC13/02-h1-showdown-B.png`、`evidence/AC14/03-after-h2-negative.png`、`evidence/LF/prototype/poker_html_state_win.png`、`poker_html_state_waiting.png`。

## 未申报的自定事项

本轮没有发现意图、规格都没写，实现报告“实现中自定的事项”也没列出、并且会影响结果的行为（功能、规则或数值）。看到的辅助显示，例如加入失败提示、“你已经在一个房间里”对话框（`evidence/LF/app/lobby-already-in-room-d.png`）、重连提示、牌局记录，都已在规格或实现报告（FR-072 惯例项、“与原型的不同之处”）中列出。

## 观察（不判达标与否）

1. **手机竖屏 390 宽**：意图假设“手机浏览器能打开但不专门适配”，规格把“手机浏览器专门适配”列为未纳入的建议，所以这里只记观察，不判不达标。实测：所有页面都能打开。登录、注册、象棋页在 390 宽没有横向滚动。**更正**：上一次写的“大厅文档不出现横向滚动”不准确。补录会话复测：在 390 宽的普通视口下，大厅的房间表格比视口宽，`document.scrollWidth` 为 597，页面可以被横向滚动 207 像素，右侧是空白。按手机模式（`isMobile`）打开时，页面布局宽度被撑到 598，可以向右平移出空白，见 `evidence/LF/app/lobby-mobile-after-scrollTo-right.png`、`lobby-mobile-hscroll-check.json`，以及 `steps-and-measurements.log` 中手机 `/lobby` 一行的 `FAIL`（该行按“scrollX=0”记录，只作观察）。这一现象只出现在大厅的房间表格，内容完整，“加入”可以点到，点后进入房间。按意图假设与规格，手机端不在本交付的适配范围，所以仍只记为观察；如果产品负责人认为手机竖屏应当没有横向滚动，需要另提要求（`evidence/LF/app/lobby-mobile-join-visible.png`、`xq-mobile-after-join.png`）。象棋棋盘缩放后仍然可读（`xq-mid-red-m.png`）。德州牌桌与操作栏等比缩得很小，座位文字和按钮文字约 4～5 像素，不放大就读不清，按钮也很小（`pk-my-turn-m.png`、`pk-waiting-owner-m.png`）。如果产品负责人希望手机上也能正常打德州，需要另提适配要求。
2. 每次重新打开房间页（换了浏览器上下文）都会提示“已重新连接，回到原牌桌/原对局。”，因为上一个页面关闭时已按掉线处理（FR-044/FR-065），这是预期行为。手机宽度下这个提示条会暂时盖住房间标题。
3. 9 人满座时，左右两侧电脑座位卡片略超出绿色桌面边缘，内容完整，可以操作（`evidence/AC15/02-full-9-seats.png`）。属于没有出处的观感问题。
4. 测试环境遗留数据：AC1 为了验证中文用户名，注册了一个非 `t_` 前缀的账号 `测试_279448`。造数入口只能删除 `t_` 账号，所以它留在了测试环境数据库里（无房间、无对局）。其余测试账号都已用造数入口 7 删除。
5. 注册时用户名被占用，输入项下的提示为“用户名“…”已被占用，请换一个。”，接口提示为“这个用户名已被占用”。两处意思相同，只记录原话。

## 冒烟的挑选与确认

- 候选（取自本次端到端用例 `functionalTests[0]`，覆盖本次主路径，单独运行用时短）：
  1. “ac04 象棋联机房间：注册登录、建房、加入、走一步”——`npm ci --no-audit --no-fund && npm run test:e2e -- ac04-xiangqi-online-room`
  2. “ac12 德州扑克：建房、加电脑、打一手”——`npm ci --no-audit --no-fund && npm run test:e2e -- ac12-poker-hand`
  - 用例文件名取自编码计划 §6.5 的用例清单。命令把文件名当作 Playwright 的过滤条件，追加在 `npm run test:e2e` 之后。
- 冒烟用例更新：实现报告写明“无（本次为首个交付，没有已有冒烟用例）”，仓库中也没有 `.ai-delivery/smoke/`，所以没有需要确认的更新，也没有要去掉的用例。

## 汇总

| 编号 | 结论 | 编号 | 结论 |
|---|---|---|---|
| AC1 | 达标 | LF-001 | 达标 |
| AC2 | 达标 | LF-002 | 达标 |
| AC3 | 达标 | LF-003 | 达标 |
| AC4 | 达标 | LF-004 | 达标 |
| AC5 | 达标 | LF-005 | 达标 |
| AC6 | 达标 | LF-006 | 达标 |
| AC7 | 达标 | LF-007 | 达标 |
| AC8 | 达标 | LF-008 | 达标 |
| AC9 | 达标 | LF-009 | 达标 |
| AC10 | 达标 | LF-010 | 达标 |
| AC11 | 达标 | LF-011 | 达标 |
| AC12 | 达标 | LF-012 | 达标 |
| AC13 | 达标 | LF-013 | 达标 |
| AC14 | 达标 | | |
| AC15 | 达标 | | |
| AC16 | 达标 | | |
| AC17 | 达标 | | |
| AC18 | 达标 | | |
| AC19 | 达标 | | |

共 32 条：达标 32，不达标 0，无法验证 0。时限类条目（AC16、AC18）在临界点两侧用可测性约定的造数入口 1（快进）验证，计时本身另在界面上实测了几秒倒数。所有条目都是在测试环境上亲手操作验证的，没有依赖开发者测试，也没有采用额外假设。
