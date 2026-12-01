# DeonGame V1 独立测试报告（第 9 步，第 2 轮，全量）

- 测试环境：`AIDH_SERVICE_WEB_URL`（https://cand-a9960465e059.eastus2.cloudapp.azure.com），候选提交 `25e73b746d5bbe706f3a14d3507c560703e0509d`，镜像 `web@sha256:241b558f…`，`/healthz` 返回 `{"status":"ok"}`。
- 本轮范围：提示给出 `recheck.round=2`、`items=null`、`verificationScope=full`，候选提交与第 1 轮（`2917940e…`）不同。所以本轮在新候选上把 AC1～AC19 与 LF-001～LF-013 全部重新验证，不沿用第 1 轮的结论。本轮唯一的代码改动是 ai-review 阻断项修复：结算写库失败后重试（见实现报告“修复记录”）。它涉及象棋对局结束与计分、德州每手结算、中途离开结算，所以 AC10、AC11、AC13、AC14、AC16～AC19 与德州中途离开按高风险重点重测。
- 依据：意图第 3 版 AC1～AC19；规格 FR-001～FR-072、观感检查点 LF-001～LF-013；原型第 3 轮（`prototype/`）；编码计划 §4 接口契约、§6 可测性约定。造数入口只用在需要它的条目上，只作用于本轮自建的 `t_` 测试账号；令牌只放在请求头里，不写入任何证据。
- 方法：用仓库外的临时脚本（`/tmp/vt4`，用完即弃）驱动 Playwright 1.65.1 与 Chromium，桌面 1440×900、手机竖屏 390×844。每个真人用户使用独立的浏览器上下文，账号都是新建的。接口调用走同一个上下文的 Cookie。每份 `steps-and-api.txt` 逐条记录请求与响应，口令、Cookie 与令牌都已省略；每个判定点写一行 `CHECK [PASS/FAIL]`，末行是合计。
- 证据目录：本轮证据都在 `evidence/round2/`，按条目分子目录。`evidence/AC*`、`evidence/LF` 是第 1 轮在旧候选上的证据，本轮不引用。

## 要判定的条目与预期

| 编号 | 考什么 | 风险 | 预期结果（出处） |
|---|---|---|---|
| AC1 | 注册 | 中 | 新用户名注册成功，回到登录页提示，可以登录，积分与余额都是 1000（FR-004）；已占用的用户名（含只差大小写）被拒，提示“已被占用”（FR-003）；格式不符被拒，并在对应输入项旁说明（FR-002，3～16 位、6～32 位两侧） |
| AC2 | 登录与退出 | 高 | 凭据正确时进入大厅；密码错或用户不存在统一提示“用户名或密码错误”；没填时提示两项都要填；退出要确认，退出后回登录页并提示；未登录访问大厅或房间被带到登录页，提示“请先登录”，接口返回 401（FR-005～FR-007） |
| AC3 | 大厅 | 中 | 有两张游戏卡和可加入的房间列表，可以筛选；象棋只列等待对手的联机房，德州列未满 9 人的房，人机对局不列；列表变化不用刷新（FR-010～FR-013） |
| AC4 | 象棋联机房间 | 高 | A 建房后 B 的列表能看到；B 加入后自动开局，双方是同一盘棋；A 走一步 B 立即看到；第三人加入被拒，提示“房间已满，无法加入”（FR-034、FR-015） |
| AC5 | 人机对战 | 中 | 点“和电脑对战”直接开局，玩家执红；电脑自动走合法的棋，界面显示正在思考；对局能下到结束（FR-036） |
| AC6 | 开局布局 | 高 | 将帅明摆在 e0/e9；每方 15 枚暗子在本方原始位置；任何接口、页面、推送都查不到暗子身份；多局排列不同（FR-020～FR-023） |
| AC7 | 暗子走法 | 高 | 暗子第一步只能按位置类型走，不符合的被拒，棋子留在原处并提示（FR-024、FR-031） |
| AC8 | 翻开 | 高 | 走完立即翻开，双方都看到；之后按真实身份走；暗子被吃时对双方亮出身份并标“暗”（FR-025、FR-027、FR-028） |
| AC9 | 过河 | 高 | 翻开的士、象可以在对岸、可以过河、可以离开九宫，不被拒；塞象眼仍然有效（FR-026） |
| AC10 | 胜负 | 高 | 被将死或困毙的一方判负，双方都看到结果；走后自己被将军或将帅照面的走法被拒；被将军时提示（FR-029～FR-032、FR-038） |
| AC11 | 积分 | 高 | 联机胜 +10、负 −10（不足 10 时减到 0）、和棋不变；顶栏与结算框显示变化；重新登录后不变；每局只结算一次（FR-040～FR-042） |
| AC12 | 德州房间与牌局 | 高 | 能建房、他人能加入；至少 2 人时房主可以开始；盲注 10/20、两张底牌、翻牌 3 张、转牌 1 张、河牌 1 张；按顺序行动，可以弃牌、过牌、跟注、加注（FR-050～FR-058） |
| AC13 | 德州结算 | 高 | 按牌型比牌；只剩一人时直接赢；平局平分；每人看到本手输赢和余额（FR-059、FR-060） |
| AC14 | 负数筹码 | 高 | 每手额度 1000，下注不超过 1000；输赢计入余额；负数带负号、醒目显示；仍可参加下一手并继续扣；换房间、重新登录后不变（FR-061～FR-063）；中途离开按弃牌结算（FR-054） |
| AC15 | 德州电脑玩家 | 中 | 房主可以加入、移除电脑；最多 9 人、至少 2 人；1 真人加电脑可以开始；电脑自动做合法行动（FR-050、FR-051、FR-055） |
| AC16 | 超时 | 高 | 象棋 60 秒没走判负，联机计分；德州 30 秒没行动，能过牌就过牌，否则弃牌，牌局继续（FR-043、FR-064） |
| AC17 | 认输 | 高 | 要再确认；确认后立即结束并判负，双方都看到结果；联机按负计分（FR-037、FR-040） |
| AC18 | 断线重连 | 高 | 60 秒内回来能回到原对局，看到最新局面并继续；超时没回来按超时处理，象棋判负，德州自动过牌或弃牌后离座（FR-016、FR-044、FR-045、FR-065） |
| AC19 | 人机不计分 | 高 | 人机对局不论胜、负、和、认输、超时还是掉线，积分都不变，结算框写明不计积分（FR-041） |
| LF-001～LF-013 | 观感检查点 | 中 | 按规格“观感检查点”与原型第 3 轮逐屏对照，桌面 1440 与手机 390 各看一次 |

## 进度

- 已验：AC1～AC19、LF-001～LF-013（全部）。
- 剩余：无。
- 下一步：提交结果信封。

## 逐条结论

### AC1 注册 —— 达标

- 预期：同上表。
- 操作与结果：在界面注册新账号，跳到 `/login`，提示“注册成功”。登录后进入大厅，顶栏积分 1,000、余额 1,000。用同名、全大写同名注册，都停在注册页，输入项下提示“已被占用”，接口返回 `409 USERNAME_TAKEN`“这个用户名已被占用”。在界面输入用户名 `ab`、5 位密码、两次密码不一致，三项下各自显示原因。经接口逐项提交：用户名 2 位、17 位、含 `-!`，密码 5 位、33 位，两次不一致，都返回 `400 VALIDATION_FAILED` 并带对应字段的提示。用户名 16 位 + 密码 32 位、用户名 3 位 + 密码 6 位（两个边界）都返回 `201`。共 15 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC1/01-register-empty.png`～`06-format-errors.png`、`steps-and-api.txt`。

### AC2 登录与退出 —— 达标

- 操作与结果：未登录时访问 `/lobby`、`/xiangqi/abc`、`/poker/abc`，都跳到 `/login?notice=auth-required`，页面显示“请先登录”；`/api/me`、`/api/rooms` 返回 `401`。空提交时提示“请填写用户名和密码”。密码错误和用户不存在时提示相同，都是“用户名或密码错误”，停在登录页；接口返回 `401 INVALID_CREDENTIALS`。密码框是 `type=password`。用正确凭据登录进入 `/lobby`。点“退出登录”弹出确认框：点“取消”仍在大厅；点“确定”后到 `/login?notice=logged-out`，提示已退出。之后访问 `/lobby` 被带回登录页，`/api/me` 返回 `401`。把退出前的会话 Cookie 放进新的上下文调用 `/api/me`，也返回 `401`。共 16 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC2/01-unauth-lobby-redirect.png`～`08-lobby-after-logout-redirect.png`、`steps-and-api.txt`。

### AC3 大厅 —— 达标

- 操作与结果：B 先打开大厅，能看到两张游戏卡。随后 A 在界面创建象棋房，D 经接口创建德州房，C 开一局人机对局。B 没有刷新页面，424 ms 内列表出现“…的房间 德州扑克 1 / 9 等待开始”和“…的房间 中国象棋（盲棋）房主 积分 1,000 1 / 2 等待对手”，每行有“加入”按钮。人机对局不在列表里，接口的 `items` 里也没有。“中国象棋（盲棋）”“德州扑克”两个页签只显示对应游戏的房间。E 加入象棋房后，这个房间从 B 的列表中自动消失。共 8 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC3/01-lobby-B-before.png`～`05-xq-full-gone.png`、`steps-and-api.txt`。

### AC4 象棋联机房间 —— 达标

- 操作与结果：A 在大厅点象棋卡“创建房间”，在确认框点“创建”，进入等待界面。B 的大厅列表没有刷新就出现了这个房间，B 点该行的“加入”。双方页面都开局：接口 `status=playing`，A `side=red`，B `side=black`，双方 `board` 逐子比较完全一致（32 子）。A 点 `a3` 暗子，提示“这枚暗子在兵位，第一步按兵的走法走…”，只标出 `a4`。A 点 `a4` 后，B 的界面立即显示红方子到了 `a4` 并翻开为“兵”，着法记录写“1. 红 暗子(兵位) a3→a4 → 翻开为 兵”，轮到 B，B 的计时从 1:00 开始。A 在 B 的回合走棋返回 `409 NOT_YOUR_TURN`“还没轮到你”；B 走红子返回 `422 NOT_OWN_PIECE`。第三人 E 加入返回 `409 ROOM_FULL`“房间已满，无法加入”；E 直接打开房间地址被带回大厅；E 读房间状态返回 `403 NOT_IN_ROOM`。共 11 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC4/01-A-create-confirm.png`～`08-third-player-direct-url.png`、`state-A-start.json`、`state-B-start.json`、`steps-and-api.txt`。

### AC6 开局布局 —— 达标

- 操作与结果：A 建房、B 加入，连续 5 局（每局 A 认输后双方点“再来一局”）。每局红黑两方的 `GET state` 都是 32 子：红帅 `e0`、黑将 `e9` 是明子；30 个暗子 `hidden:true`、`type:null`，都在本方的原始位置。用造数入口 3 读出真实身份做对照：每方都是 2 车 2 马 2 相 2 仕 2 炮 5 兵，都在本方原始位置；5 局得到 5 种不同的排列。页面上 30 个暗子的无障碍名称只写位置类型（如“红方暗子（马位）”）。B 页面收到的 15 个 `room:state` 推送帧中，暗子带非空 `type` 的次数为 0。共 18 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC6/01-red-view-start.png`、`02-black-view-start.png`、`03-view-game5.png`、`state-red-game1.json`、`state-black-game1.json`、`hidden-truth-5-games.txt`、`ws-frames-sample.txt`、`page-black.html`、`steps-and-api.txt`。

### AC7 暗子走法 —— 达标

- 操作与结果：开局时红方 `legalMoves` 与位置类型一致（`a3:[a4]`、`b0:[a2,c2]`、`c0:[a2,e2]`、`d0:[e1]`）。在界面点 `b0`，提示“这枚暗子在马位…”，只标出 `a2`、`c2`；再点不合规的 `b1`，棋子留在 `b0`，提示“暗子在马位，第一步只能按马走”。点 `b2` 提示炮位，可走点包括隔子吃的 `b9`，不包括 `b7`。经接口逐类提交 13 种不符合位置类型的走法：马腿被挡、马位直走、炮不隔子吃、炮位斜走、车位斜走、相位直走、相位斜一格、仕位直走、仕位出九宫、兵位横走、兵位走两格、兵位后退、兵位斜走。全部返回 `422 HIDDEN_PATTERN`，提示“暗子在 X 位，第一步只能按 X 走”。走到己子返回 `OWN_PIECE_AT_TARGET`；之后 `moveNumber` 仍为 0。每次把局面重置为同一个原始暗子布局，6 种合法第一步（马位 `b0→c2`、炮位隔子吃 `b2→b9`、相位 `c0→e2`、仕位 `d0→e1`、车位 `a0→a2`、兵位 `g3→g4`）都返回 `200`，`movedAs` 等于位置类型，翻开身份与造数入口 3 的真实身份一致。例如马位暗子真身是兵，仍按马走。共 25 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC7/01-select-horse-b0.png`、`02-select-cannon-b2.png`、`03-invalid-target-click.png`、`04-after-legal-first-move.png`、`legalMoves-red-move0.json`、`state-after.json`、`steps-and-api.txt`。

### AC8 翻开 —— 达标

- 操作与结果：用造数入口 2 布置局面：红 `b0` 暗子真身为车，`h2` 暗子真身为兵；黑 `h9` 暗子真身为车，`a9` 真身为马，`h7` 暗子作炮架。布置后黑方接口里 `b0`、`h2` 只有 `positionType`，`type:null`。红 `h2→h9`（按炮隔 `h7` 吃）：`revealed:"pawn"`、`captured:{side:black,type:rook,wasHidden:true}`。黑方界面 `h9` 立即显示“红方兵”，浮层提示“被吃的暗子亮出身份：車（车）”；黑方“对方吃掉的我方棋子”和红方“我方吃掉的对方棋子”都显示带“暗”标的“車”；着法记录“1. 红 暗子(炮位) h2→h9 吃 暗子（亮出：車） → 翻开为 兵”。黑 `a9→a8`（按车走）翻开为马；这枚马直走 `a8→a7` 被拒“马走日，且不能蹩马腿”，按马走 `a8→b6` 成功。红 `b0→c2`（按马走）翻开为車，黑方界面 `c2` 显示“红方俥”；之后按马形 `c2→d4` 被拒“车只能直走…”，直走 `c2→c8` 成功。翻开的兵在对方底线后退 `h9→h8` 被拒，横走 `h9→g9` 成功。共 15 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC8/01-red-position.png`～`05-black-final.png`、`state-red-final.json`、`state-black-final.json`、`steps-and-api.txt`。

### AC9 过河 —— 达标

- 操作与结果：布置翻开的红相 `c4`、红仕 `d1` 与 `g7`（`g7` 已在对岸）、黑象 `g5`、黑士 `d5`、黑卒 `d7`。界面点红相 `c4`，提示“相（已翻开）按相的正常走法走。翻开后的相可以离开九宫、过河。”，可走点是 `a2`、`e2` 和过河的 `a6`。`e6` 没有标出，因为 `d5` 有黑士塞住象眼，这是正确的。点 `a6`，相过河成功。随后经接口：黑象过河 `g5→i3`、红相在对岸 `a6→c8`、黑士过河并离开九宫 `d5→e4`、红仕离开九宫 `d1→c2`、黑士在对岸 `e4→f3`、红仕在对岸 `g7→h8`、黑象深入红方底线 `i3→g1`，全部返回 `200`。塞象眼的 `c8→e6`（`d7` 有子）被拒“相走田字，且不能塞相眼”；`c8→a6` 成功；士直走 `f3→e3` 被拒“士只能斜走一格”。共 12 个判定点，`FAIL 0`。（第一次运行时，脚本误把 `e6` 当成应标出的落点，记了 1 个 `FAIL`。产品不标 `e6` 是对的。修正预期后整条重跑，`steps-and-api.txt` 是重跑的记录。）
- 证据：`evidence/round2/AC9/01-red-elephant-c4-targets.png`～`04-black-final.png`、`state-final.json`、`steps-and-api.txt`。

### AC10 胜负 —— 达标

- 操作与结果：①布置一步杀，红方在界面点 `b0` 再点 `b9`：`status=ended`、`result={winner:red, reason:checkmate, scored:true}`。红方弹窗“你赢了 / …被将死。/ 象棋积分 1,000 → 1,010（+10）”，黑方弹窗“你输了 / 你被将死。/ 象棋积分 1,000 → 990（-10）”。结束后再走棋返回 `409 GAME_NOT_ACTIVE`。②“再来一局”后布置困毙局面（黑方只剩将，红 `a7→a8` 后黑方没有合法着，也没有被将军）：`reason:stalemate`、`inCheck:null`，红胜；黑方弹窗“你输了 / 你无子可走（困毙）。”。③被牵制的马 `e4→c5` 被拒 `SELF_CHECK`“这样走后你的帅会被将军”；炮离开将帅之间 `e4→a4` 被拒 `FLYING_GENERAL`“这样走后将帅会照面”；有暗子挡在将帅之间时，帅 `d0→e0` 移到同一列被允许。④红方被车将军：`inCheck=red`，提示区“你被将军了！必须应将…”；不应将的 `a1→a2` 和暗兵 `c3→c4` 被拒 `SELF_CHECK`；界面点 `a1` 只标出 `e1`，点 `a2` 提示“这样走后你的帅会被将军”；垫车 `a1→e1` 成功。共 15 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC10/01-mate-in-one-before.png`～`06-in-check-illegal-click.png`、`state-checkmate.json`、`state-stalemate.json`、`steps-and-api.txt`。

### AC11 积分 —— 达标

- 推算（FR-040）：胜/负起始 1000/1000 → 1010/990；1000/6 → 1010/0；50/10 → 60/0；0/0 → 10/0；0/11 → 10/1；和棋 500/7 → 500/7。
- 操作与结果：每组用一对新账号，用造数入口 6 设好起始积分，再用入口 2 布置一步杀，由红方走杀。`/api/me` 实测 5 组全部与推算一致；每组双方筹码余额仍为 1000（象棋不影响筹码）。第 2 组负方结算框“你输了 / 你被将死。/ 象棋积分 6 → 0（-6）/ 积分最低为 0，不会减成负数”，顶栏 0；胜方“象棋积分 1,000 → 1,010（+10）”，顶栏 1,010。结束后负方再认输返回 `409 GAME_NOT_ACTIVE`，积分不再变。负方在界面重新登录后，顶栏和接口都是 0；胜方重新登录后仍是 1010。只剩将帅的和棋：`reason:bare-kings`、`winner:null`，500/7 不变，结算框“和棋 / 双方都只剩将帅，判和。/ 象棋积分 500 → 500（不变）”。另外 AC10 与 AC17 中的联机对局结束后，积分也都按 ±10 结算。共 19 个判定点，`FAIL 0`。（第一次运行时，脚本的正则没有考虑“0”与“（-6）”之间的空格，结算框的两项文字检查记了 `FAIL`。修正后整条重跑，记录是重跑的。）
- 证据：`evidence/round2/AC11/01-loser-6-to-0-dialog.png`、`02-winner-dialog.png`、`03-loser-relogin-lobby.png`、`04-draw-dialog.png`、`steps-and-api.txt`。

### AC17 认输 —— 达标

- 操作与结果：联机对局中黑方点“认输”，弹出确认框“确定认输吗？认输后对局立即结束，判你负，象棋积分 -10（最低为 0）。”。点“继续下棋”后对局仍是 `playing`。再点“认输”→“认输”：`result={winner:red, reason:resign}`。黑方弹窗“你输了 / 你认输了。/ 象棋积分 1,000 → 990（-10）”，红方弹窗“你赢了 / …认输了。/ 1,000 → 1,010（+10）”，`/api/me` 为 1010/990。“再来一局”后红黑互换，不在自己回合的一方（黑方 A）认输同样立即生效，并按负计分：A 1010→1000，B 990→1000。共 6 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC17/01-resign-confirm.png`、`02-resigner-dialog.png`、`03-opponent-dialog.png`、`steps-and-api.txt`。

### AC5 人机对战 —— 达标

- 操作与结果：在大厅点象棋卡“和电脑对战”，直接进入 `/xiangqi/…`：`mode=ai`，玩家 `side=red` 先走，对手是“电脑”（`isBot:true`）。玩家每步从 `legalMoves` 中随机选一着（优先吃子），连续下棋。电脑每次约 1 秒内自动应着；轮到电脑时，提示区显示“电脑正在思考…”，`turnDeadline=null`。电脑一共走了 17 步，脚本按规则独立核对每一步：走的是黑子；暗子按位置类型走，明子按真实身份走；落点几何符合走法，包括马腿、象眼、炮架与路径阻挡，暗相不过河、暗仕不出九宫；不吃己子。不符的步数为 0。第 34 步电脑将死玩家，对局结束：`result={winner:black, reason:checkmate, scored:false}`，弹窗“你输了 / 你被将死。/ 和电脑的对局不计积分 / 象棋积分仍为 1,000”。共 7 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC5/01-ai-start.png`、`02-ai-thinking.png`、`03-ai-game-final.png`、`final-state.json`、`steps-and-api.txt`（逐步记录每个电脑着法与核对结果）。

### AC19 人机不计分 —— 达标

- 操作与结果：用造数入口 6 把积分设为 37，在同一个人机房间里依次做了 6 局（每局之后点“再来一局”）：①布置一步杀，玩家在界面将死电脑：`checkmate, scored:false`，弹窗“你赢了 / 电脑被将死。/ 和电脑的对局不计积分 / 象棋积分仍为 37”；②在界面认输：`resign`；③快进 61 秒：`timeout`，玩家负；④布置局面后，电脑自己走出一步杀 `b2→b0`：`checkmate`，玩家负；⑤只剩将帅：`bare-kings` 和棋；⑥关闭页面后快进 61 秒：对局结束，玩家负，`scored:false`。本次回连截止与本步截止同时到期，结果记为 `timeout`。两种原因都符合 FR-044“掉线超过 60 秒判负、人机不计分”。每局之后 `/api/me` 都是 37，大厅顶栏也是 37。AC5 的整局结束后积分也仍为 1000。共 13 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC19/01-ai-game-start.png`～`05-lobby-score-unchanged.png`、`steps-and-api.txt`。

### AC12 德州扑克房间与牌局 —— 达标

- 操作与结果：A 在大厅德州卡点“创建房间”，在确认框点“创建”，进入等待界面。只有 1 人时开始返回 `409 NOT_ENOUGH_PLAYERS`“至少 2 人才能开始”。B 在大厅列表点“加入”入座；B 点开始返回 `403 NOT_OWNER`。A 用造数入口 4 指定牌序后在界面点“开始”。第 1 手：庄家 = 小盲 = A（10），B 大盲（20），底池 30，A 先行动，翻牌前没有公共牌；每人两张底牌，只看得到自己的，对方 `holeCards:null`，界面显示牌背。B 抢先行动返回 `409 NOT_YOUR_TURN`。A 把“加注金额”滑块设到 60，按钮变成“加注到 60”，点击成功。B 面对加注：过牌被拒 `CANNOT_CHECK`；加到 80 被拒 `RAISE_TOO_SMALL`（`minRaiseTo 100`）；加到 1001 被拒 `RAISE_EXCEEDS_STACK`；在界面点“跟注 40”成功。翻牌 3 张，非庄家 B 先行动，B 点“过牌”；A 下注 100，B 跟注；转牌第 4 张，过牌—过牌；河牌第 5 张，B 下注 200，A 在界面点“跟注 200”，摊牌。第 2 手庄家移到 B，B 是小盲并在翻牌前先行动。第 3 手 A 在界面点“弃牌”。B 页面收到 27 个推送帧，A 的底牌只在第 1、2 手摊牌后出现过，第 3 手（A 弃牌）从未出现；翻牌前 `board` 都是空的。共 20 个判定点，`FAIL 0`。牌局进行中有人加入、从下一手开始参加，见 AC15。
- 证据：`evidence/round2/AC12/01-owner-waiting-room.png`～`07-river-A-facing-bet.png`、`h1-preflop-state-A.json`、`h1-preflop-state-B.json`、`B-ws-frames.txt`、`steps-and-api.txt`。

### AC13 德州扑克结算 —— 达标

- 推算：第 1 手每人投入 60+100+0+200=360，底池 720。A（一对 A）胜 B（一对 K）：A +360 → 1360，B −360 → 640。第 2 手公共牌 T J Q K A 是顺子，双方都用公共牌，底池 40 平分，各 20，余额不变。第 3 手 A 下小盲 10 后弃牌，B 赢底池 30：A 1350，B 650。
- 操作与结果（同 AC12 的房间，造数入口 4 指定牌序）：第 1 手 `pot 720`，`winners=[A 720, one-pair]`，两家底牌对所有人亮出，`/api/me` 为 1360/640。A 的结算面板“…以一对赢得底池 720 / 你本手 +360，筹码余额 1,000 → 1,360 / 5 秒后自动开始下一手”，B 的面板“你本手 −360，筹码余额 1,000 → 640”，组成牌型的牌高亮。第 2 手两名赢家各 20，牌型都是 `straight`，`delta 0`，余额仍为 1360/640。第 3 手 `showdown:false`、`revealed:[]`，B 得 30，本手 +10，`/api/me` 为 1350/650。全部与推算一致。共 9 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC13/01-h1-showdown-A.png`、`02-h1-showdown-B.png`、`03-h2-split-A.png`、`04-h3-fold-win-B.png`、`h1-result-A.json`、`steps-and-api.txt`；完整请求记录见 `evidence/round2/AC12/steps-and-api.txt`。

### AC14 负数筹码 —— 达标

- 推算：A 余额 50，全下输 → −950；再全下输 → −1950；再全下赢 1000 → −950。中途离开：Q 本手已下注 100，离开即结算 1000−100=900；P 赢底池 300，本手 +200 → 1200；一手结束后 Q 不再重复结算。
- 操作与结果：用造数入口 6 把 A 的余额设为 50。第 1 手 A 照常入局，本手额度 1000（下小盲后剩 990，`maxRaiseTo 1000`），加到 1001 被拒“这一手最多下注到 1000”。A 全下、B 跟注，A 输：`balanceBefore 50 → balanceAfter -950`。结算面板“你本手 −1,000，筹码余额 50 → -950 / 余额为负也能照常参加下一手，下一手仍按 1,000 额度参加。”，顶栏“-950”，红色，class `neg`。第 2 手 A 照常入局，再输：−950 → −1950。第 3 手 A 赢 1000：−1950 → −950。离开房间后 `/api/me` 为 −950；在界面重新登录后，大厅顶栏红色 −950。新建另一个德州房并加入电脑，A 的座位显示“余额 -950”，开局后 A 入局，额度 1000。另外，A 在这一手中途离开新房间，余额 −950 → −960，即扣掉已下的小盲 10。
- 中途离开结算（FR-054，本轮改动涉及的路径）：P、Q 与一个电脑（`check-call`）同桌。翻牌前 P 加注到 100，Q 跟注；翻牌轮到 Q 时，Q 在界面点“离开房间”，确认框写明“本手牌还没结束，现在离开按弃牌处理，本手已下注的筹码不退回。”，点“离开”。Q 回到大厅后立即查 `/api/me`：余额 900，`currentRoom=null`。P 与电脑过牌到摊牌，P 赢底池 300（包括 Q 留下的 100），本手 +200 → 1200。一手结束后，以及下一手开始后，Q 都仍是 900，没有重复结算。共 13+5 个判定点，`FAIL 0`。
- 补充：第一次运行到“重新登录”一步时，Playwright 打开 `/login` 等待页面加载超时，脚本中止。之前的判定点都通过，产品没有报错，也没有错误页面。随后整条重跑，全部通过，证据都是重跑的。
- 证据：`evidence/round2/AC14/01-A-balance50-allowance1000.png`～`07-lobby-negative-topbar.png`、`steps-and-api.txt`、`leave-01-confirm.png`、`leave-02-P-result.png`、`leave-mid-hand-steps-and-api.txt`。

### AC15 德州扑克电脑玩家 —— 达标

- 操作与结果：房主在界面空座位上点“+ 加入电脑玩家”8 次，得到“电脑 1”～“电脑 8”，页面显示“在座 9 / 9 人”，加电脑按钮消失。电脑座位显示“电脑玩家，不计余额”（`chipBalance:null`）。满座后再加电脑返回 `409 TABLE_FULL`；真人加入返回 `409 ROOM_FULL`，大厅列表也不再列出这个房间。在界面点“移除电脑玩家”7 次，剩 1 个电脑。H 入座后，加电脑和移除电脑都返回 `403 NOT_OWNER`。H 离开后，1 真人 + 1 电脑，在界面点“开始”成功。牌局中加电脑返回 `409 NOT_WAITING`。C 在第 1 手中加入：`waitingForNextHand=true`，不参加这一手，界面显示“…从下一手开始参加”；从下一手起 C 参加（`inHand=true`）。在默认电脑策略下连打 3 手，电脑一共自动行动 12 次：过牌、跟注 10/20、下注 27/63/147 等。每次都按行动前的局面核对：有人下注时不过牌，没人下注时不跟注，下注额不低于大盲、不超过本手剩余。不符次数为 0。共 17 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC15/01-waiting-empty-seats.png`～`06-C-in-next-hand.png`、`log-entries.json`、`steps-and-api.txt`。

### AC16 超时 —— 达标

- 预期：象棋每步 60 秒，轮到的一方没走就判超时负，联机计分；每走一步重新计时；双方信息条都显示剩余秒数。德州每次行动 30 秒，到时能过牌就自动过牌，否则自动弃牌，牌局继续，界面有提示（FR-043、FR-064）。时限两侧用造数入口 1 快进验证，计时本身先在界面上实测了几秒。
- 象棋：开局红方本步剩余 58.4 秒；红方信息条从 0:59 实时走到 0:56，黑方页面同步显示 0:56。红走一步后，黑方剩余重置为 60.0 秒。快进 57 秒后仍是 `playing`，黑方还剩 2.4 秒；再快进 5 秒：`result={winner:red, reason:timeout, scored:true}`。黑方弹窗“你输了 / 你在 60 秒内没有走棋，超时判负。/ 1,000 → 990（-10）”，红方弹窗“你赢了 … 1,000 → 1,010（+10）”，`/api/me` 为 1010/990。共 7 个判定点，`FAIL 0`。
- 德州：小盲 A 面对大盲，不能过牌，行动剩余 28.5 秒；操作栏的秒数从 29 走到 27。快进 25 秒后仍轮到 A，剩 0.3 秒；再快进 5 秒：A `lastAction={fold, auto:timeout}`，这一手结束，B 赢底池 30。B 页面上 A 的座位显示“超时自动弃牌”，牌局记录“…超时，自动弃牌”。余额 A 990、B 1010，与推算一致。第 2 手牌局继续：B 小盲跟注后，大盲 A 可以过牌；快进 31 秒后，A `lastAction={check, auto:timeout}`，记录“…超时，自动过牌”，牌局进入翻牌继续。共 9 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC16/01-xq-countdown.png`、`02-xq-black-few-seconds-left.png`、`03-xq-timeout-loser.png`、`04-xq-timeout-winner.png`、`xq-steps-and-api.txt`、`05-pk-action-countdown.png`、`06-pk-timeout-autofold-B-view.png`、`07-pk-timeout-autocheck-continues.png`、`pk-after-autocheck.json`、`pk-steps-and-api.txt`。

### AC18 断线重连 —— 达标

- 预期：对局中掉线，60 秒内重新登录可以回到原对局，看到掉线期间的最新局面并继续；对方看到掉线标记与倒计时；超时没回来：象棋判负（联机计分，人机不计分），德州剩下的行动按超时处理，这一手结束后离座（FR-016、FR-044、FR-045、FR-065）。
- 象棋：A（红）走一步后关闭页面。B 的接口里红方 `connected:false`，带回连截止；B 页面红方信息条显示“已掉线”。B 趁机走 `a6→a5`。A 在新的浏览器上下文里从界面登录，大厅顶部横幅“你有一局盲棋还没下完…剩余 58 秒…回到对局”。点“回到对局”回到棋盘，横幅“已重新连接，回到原对局。对方最近走了一步：黑 暗子(卒位) a6→a5 → 翻开为 馬…轮到你，本步剩余 59 秒。”。A 的接口 `connected:true`，B 页面的掉线标记消失；A 继续走棋成功。第二次：A 在 B 的回合关闭页面，4 秒后 B 走棋。这时回连截止还剩 56 秒，A 的本步截止还剩 60 秒；快进 57 秒，只越过回连截止：`reason:disconnect`，A 判负，积分 A 990、B 1010；B 弹窗“你赢了 / …掉线后 60 秒内没有回来，判负。”。人机对局掉线不回的情况见 AC19，不计分。共 10 个判定点，`FAIL 0`。
- 德州（A、B 与一个电脑）：A 关闭页面后，B 的接口里 A `connected:false`；B 页面 A 的座位显示“掉线 … 掉线，等待超时…”，顶部提示条“…60 秒内未回来，这一手结束后自动离座。剩余 59 秒”。A 重新登录后，大厅横幅“你正在德州扑克牌桌上，这一手还没结束…剩余 58 秒…回到对局”。点击后回到原牌桌，看到自己的两张底牌（与掉线前相同）和当前牌面，接着在界面点“跟注 20”成功。第 2 手 A 再次关闭页面，快进 61 秒：A 剩下的每次行动都被自动处理（`check, auto:timeout`，记录 3 次“超时，自动过牌”）。这一手结束后 A 离座：第 3 手的座位上没有 A，`/api/me.currentRoom=null`。共 9 个判定点，`FAIL 0`。
- 证据：`evidence/round2/AC18/01-xq-opponent-disconnected-countdown.png`～`05-xq-opponent-not-back.png`、`xq-steps-and-api.txt`、`06-pk-B-sees-A-disconnected.png`～`10-pk-A-left-seat.png`、`pk-steps-and-api.txt`。

### 观感检查点（对照原型第 3 轮）

方法：用 Chromium 打开原型页面并截图（`evidence/round2/LF/prototype/*.png`，右下角黄色“原型：切换状态”面板与“已定 Rn”标记不属于产品界面），与测试环境上同类画面（`evidence/round2/LF/app/*`）逐屏对照；各 AC 目录下的截图也一并用于对照。每页的测量记录在 `evidence/round2/LF/steps-and-measurements.txt`：桌面 1440 下所有页面 `scrollWidth=1440`，没有控件超出视口。实现报告“与原型的不同之处”已经申报三处：庄家标记用“庄”（原型是“D”），大厅分页用“上一页/下一页”，德州页多出“牌局记录”区。这三处按已申报事项处理，不判不达标。

#### LF-001 深色游戏风格、醒目数字、负数醒目颜色 —— 达标
所有页面都是深色背景、渐变按钮、带光晕的卡片，与原型一致。顶栏积分与余额是金色加粗数字（`rgb(255,201,74)`）。负余额（−2,340、−950、−1,950、−2,360）为红色（`rgb(255,107,129)`），带负号，顶栏元素带 class `neg`。证据：`evidence/round2/LF/app/lobby-many-d.png`、`pk-my-turn-d.png`、`evidence/round2/AC14/02-after-h1-negative.png`、`evidence/round2/LF/prototype/poker_html.png`、`evidence/round2/LF/steps-and-measurements.txt`。

#### LF-002 顶栏与返回入口 —— 达标
登录后的大厅、象棋页、德州页顶栏都有 DeonGame、“象棋积分”、“德州筹码余额”、用户名和“退出登录”。象棋页与德州页有“← 返回大厅”；象棋等待页和德州页有“离开房间”。证据：`evidence/round2/LF/app/lobby-many-d.png`、`xq-waiting-d.png`、`xq-mid-red-d.png`、`pk-my-turn-d.png`。

#### LF-003 登录页、注册页卡片 —— 达标
页面中央是单张卡片。登录卡有用户名、密码、“登录”按钮和去注册的链接。注册卡有三个输入项，每项都有格式提示（“3–16 个字符…”“6–32 位”），有新账号初始值说明和“去登录”链接。出错信息显示在对应输入项下方。证据：`evidence/round2/LF/app/login-d.png`、`register-d.png`、`evidence/round2/AC1/06-format-errors.png`、`evidence/round2/AC2/03-wrong-password.png`、`evidence/round2/LF/prototype/login_html.png`、`register_html_state_taken.png`。

#### LF-004 两张游戏卡 —— 达标
大厅上方并排两张卡：象棋卡是“帥”字棋子图标、规则简介、“创建房间”“和电脑对战”；德州卡是绿色牌桌“♠”图标、规则简介、“创建房间”。与原型一致。证据：`evidence/round2/LF/app/lobby-many-d.png`、`evidence/round2/LF/prototype/lobby_html.png`。

#### LF-005 可加入的房间表格 —— 达标
有页签“全部 / 中国象棋（盲棋）/ 德州扑克”。列为房间、游戏、房主（象棋房附“积分 1,000”）、人数、状态和“加入”。列表为空时显示“暂时没有可加入的房间 / 创建一个房间等别人加入，或先和电脑下一盘盲棋。”。有没下完的对局时，顶部“回到对局”横幅带秒数倒计时。11 个房间时分 2 页，显示“共 11 个房间 · 第 1 / 2 页”（翻页样式已申报）。牌局进行中的德州房“加入后从下一手开始”的说明见 AC15。证据：`evidence/round2/LF/app/lobby-many-d.png`、`lobby-page2-d.png`、`evidence/round2/AC18/02-xq-lobby-return-banner.png`、`evidence/round2/AC3/02-lobby-B-realtime-list.png`、`evidence/round2/LF/prototype/lobby_html_state_many.png`、`lobby_html_state_reconnect.png`、`lobby_html_state_empty.png`。

#### LF-006 盲棋棋盘 —— 达标
木纹棋盘，河界写着“楚河”“汉界”。己方在下方，黑方视角会翻转。暗子是带“暗”字的背面棋子；明子红方用“帥仕相傌俥炮兵”，黑方用“將士象馬車砲卒”。选中的棋子有紫色圈，可走落点是绿点，可吃的子有红圈。被将军的帅有红色脉冲圈：元素 class 为 `checked`，`animation=pulse`。证据：`evidence/round2/LF/app/xq-mid-red-d.png`、`xq-mid-black-d.png`、`xq-check-d.png`、`xq-check-king-zoom.png`、`evidence/round2/AC7/01-select-horse-b0.png`、`evidence/round2/LF/prototype/xiangqi_html_state_mid.png`、`xiangqi_html_state_check.png`。

#### LF-007 信息条与侧栏 —— 达标
棋盘上下各有信息条：名字、“执红/执黑”、联机显示“积分 1,000”、人机显示“电脑”、本步剩余秒数，掉线时显示“已掉线”；轮到的一方有绿色边框。侧栏有提示区、“被吃的棋子”（我方/对方分组，暗子被吃时带“暗”标）、“着法记录”（最新在上）和“认输”。证据：`evidence/round2/AC8/03-black-after-capture-hidden.png`、`evidence/round2/AC18/01-xq-opponent-disconnected-countdown.png`、`evidence/round2/AC5/02-ai-thinking.png`、`evidence/round2/LF/app/xq-mid-red-d.png`。

#### LF-008 盲棋结算弹窗 —— 达标
弹窗里大字“你赢了/你输了/和棋”，下面是原因。联机写“象棋积分 A → B（±N）”或“（不变）”，扣到 0 时注明“积分最低为 0，不会减成负数”；人机写“和电脑的对局不计积分”。按钮：联机是“离开房间”“再来一局”，人机是“返回大厅”“再来一局”。证据：`evidence/round2/AC11/01-loser-6-to-0-dialog.png`、`02-winner-dialog.png`、`04-draw-dialog.png`、`evidence/round2/AC19/02-ai-win-unscored.png`、`evidence/round2/LF/app/xq-result-loser-d.png`、`evidence/round2/LF/prototype/xiangqi_html_state_mid_score_6_end_resign.png`。

#### LF-009 象棋等待对手 —— 达标
棋盘位置显示“等待对手加入…”，下面依次是“房间已出现在大厅的房间列表中，其他玩家加入后自动开局。”、“你是房主，执红先走”、“离开房间”和“离开后房间关闭”。证据：`evidence/round2/LF/app/xq-waiting-d.png`、`evidence/round2/LF/prototype/xiangqi_html_state_waiting.png`。

#### LF-010 德州牌桌与标题 —— 达标
绿色椭圆牌桌，周围最多 9 个座位（9 人截图），自己固定在正下方。标题下写着“无限注 · 盲注 10/20 · 每手额度 1,000 · 每次行动 30 秒”。证据：`evidence/round2/AC15/02-full-9-seats.png`、`evidence/round2/LF/app/pk-my-turn-d.png`、`evidence/round2/LF/prototype/poker_html.png`。

#### LF-011 座位与牌桌中央 —— 达标
每个座位显示名字，“小盲/大盲/庄/电脑/掉线/房主”标记，“本手剩余”，余额（电脑写“电脑玩家，不计余额”），以及状态（小盲 10、大盲 20、轮到你、超时自动弃牌、掉线，等待超时…、赢得 60 · 三条）。自己的底牌是正面，别人的是牌背，摊牌时亮出。牌桌中央显示“第 N 手 · 翻牌前/本手结束”、公共牌和底池。证据：`evidence/round2/LF/app/pk-my-turn-d.png`、`pk-result-d.png`、`evidence/round2/AC18/06-pk-B-sees-A-disconnected.png`、`evidence/round2/AC16/06-pk-timeout-autofold-B-view.png`。

#### LF-012 操作栏 —— 达标
轮到自己时，底部操作栏显示“本手额度 1,000 · 本手剩余 1,000 · 筹码余额 -2,340”“你当前的牌：一对”“剩余 29 秒”，以及“弃牌”“跟注 20”、加注滑块、“½ 底池”“底池”“全下”“加注到 40”。剩余筹码不够跟注时，只显示“弃牌”和“全下 1,000”（`yourOptions` 见 json），与原型的写法相同。证据：`evidence/round2/LF/app/pk-my-turn-d.png`、`pk-facing-allin-d.png`、`pk-facing-allin.json`、`evidence/round2/LF/prototype/poker_html_state_allin.png`、`evidence/round2/AC12/05-B-facing-raise.png`。

#### LF-013 结算面板与等待开始 —— 达标
每手结束时显示赢家、牌型和底池，摊牌时高亮组成牌型的牌；显示“你本手 ±X，筹码余额 A → B”；余额为负时说明“下一手仍按 1,000 额度参加”；有“5 秒后自动开始下一手”。等待开始时：空座位上有“+ 加入电脑玩家”（房主可见），电脑座位右上角有“✕”移除，显示“在座 N / 9 人”，有“开始”按钮。证据：`evidence/round2/LF/app/pk-result-d.png`、`pk-waiting-owner-d.png`、`evidence/round2/AC13/01-h1-showdown-A.png`、`evidence/round2/AC14/02-after-h1-negative.png`、`evidence/round2/AC15/02-full-9-seats.png`、`evidence/round2/LF/prototype/poker_html_state_win.png`、`poker_html_state_waiting.png`。

## 未申报的自定事项

本轮没有发现意图与规格都没写、实现报告“实现中自定的事项”也没列出、并且会影响结果的行为（功能、规则或数值）。本轮代码改动新增的“结算中”状态和重试节奏，实现报告已经申报。正常情况下，测试中所有对局与牌局都立即结算，没有出现“结算中”。

## 观察（不判达标与否）

1. **数据库故障时的结算重试（本轮改动）无法从公开入口观察**：要触发“结算中”与重试，需要让数据库写入失败。可测性约定没有提供这样的入口，测试环境的数据库也不应由核验方破坏。这项改动不对应任何一条验收标准，所以不作为任何条目的结论，只记在这里：在正常数据库下，本轮重测了所有会触发结算的路径，都立即结算且只结算一次，包括象棋将死、困毙、认输、超时、掉线、和棋（AC10、AC11、AC16～AC19），德州摊牌、弃牌、平分、中途离开（AC13、AC14）。故障下的行为只能由开发者的集成测试（`settlement-retry.test.ts`）证明。
2. **手机竖屏 390 宽**：意图假设写明“手机浏览器能打开但不专门适配”，规格也把手机专门适配列为未纳入的建议，所以这里只记观察，与第 1 轮一致。实测：登录页、注册页、象棋页、德州页在 390 宽下没有横向滚动。大厅的房间表格比屏幕宽，手机模式下页面布局宽度被撑到 599，“加入”按钮在 390 的可见区域之外，要横向滑动才能点到（`MEASURE lobby-many-m` 一行；`evidence/round2/LF/app/lobby-many-m.png`）。德州牌桌在 390 宽下整体缩得很小，座位文字和按钮文字很小，有 5 个按钮高度不足 20 像素（`pk-my-turn-m.png`、`pk-waiting-owner-m.png`）。象棋棋盘缩小后仍然可读（`xq-mid-red-m.png`）。如果产品负责人希望手机上也能正常使用，需要另提适配要求。
3. 用造数入口在页面已打开、并且已选中一枚棋子时替换局面，提示区仍保留上一次选中时的提示（`evidence/round2/LF/app/xq-check-d.png` 中帅被将军，但提示区显示“相（已翻开）…”）。这只在造数时出现。正常走棋被将军时，提示区显示“你被将军了！…”（`evidence/round2/AC10/05-in-check-hint.png`）。
4. 9 人满座时，左右两侧电脑座位的卡片略超出绿色桌面边缘，内容完整，可以操作（`evidence/round2/AC15/02-full-9-seats.png`）。这属于没有出处的观感问题。
5. AC14 第一次运行时，Playwright 打开 `/login` 等待页面加载超时一次，整条重跑后正常。其余页面加载都正常，没有看到产品报错。
6. 测试账号都是 `t_` 前缀，测完已用造数入口 7 删除。

## 冒烟的挑选与确认

- 候选（取自本次端到端用例 `functionalTests[0]`，覆盖本次主路径，单独运行用时短；用例文件名见编码计划 §6.5，命令把文件名作为 Playwright 的过滤条件）：
  1. “ac04 象棋联机房间：注册登录、建房、加入、走一步”——`npm ci --no-audit --no-fund && npm run test:e2e -- ac04-xiangqi-online-room`
  2. “ac12 德州扑克：建房、加电脑、打一手”——`npm ci --no-audit --no-fund && npm run test:e2e -- ac12-poker-hand`
- 冒烟用例更新：实现报告写的是“无（本次为首个交付，没有已有冒烟用例）”，仓库里也没有 `.ai-delivery/smoke/`。所以没有需要确认的更新，也没有要去掉的用例。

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

第 2 轮共 32 条：达标 32，不达标 0，无法验证 0。所有条目都在新候选 `25e73b7` 上重新亲手验证，没有沿用第 1 轮的结论，也没有采用额外假设。
