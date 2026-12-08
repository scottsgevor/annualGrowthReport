# 学生会骨干学期回顾（annualGrowthReport）

## 1. 项目概览

手机端学期回顾：姓名 + 学号登录，查看本人学期回顾（第 1 页关键词开篇、第 2 页起为活动一览（当前五页，可增减）、随后志愿时长，后半段原叙事顺序，含 8 个统一衔接/收尾页），整屏上下翻页。页面数量/顺序/启用由「页面注册表」配置；支持成员独立背景图/音乐、全站主题（配色/字体/光效）与页面排版。使用说明见 `docs/使用说明.md`。

技术栈：Node 24.22.1-alpine + Express 5 + better-sqlite3 13 + express-session（自写 SQLite Store）+ bcryptjs（仅管理员）；前端原生 JS + Swiper 11.2.10 + Animate.css 4.1.1；SheetJS 0.20.3 仅导入，yazl/yauzl 仅归档 zip；Docker Compose 部署，nginx 静态托管 + `/api` 反代。

## 2. 数据模型与迁移

```sql
students(student_id PK, name, department, join_date, volunteer_hours, activity_count,
         activities, activity1_name, activity1_date, activity1_work,
         activity2_name, activity2_date, activity2_work,
         partner_count, keyword, partner, message, minister_signature,
         bg_dir, bg_music, hidden_pages TEXT JSON, theme)
themes(id PK, name, config TEXT JSON, is_default, created_at, updated_at)
pages(key PK, type, title, position, enabled, config TEXT JSON, created_at)
timeline_activities(id PK, title, date_label, photo, part, position)
settings(key PK, value)
sessions(sid PK, sess, expire, created_at)
admins(username PK, password_hash, created_at, password_changed_at, last_login_at)
```

- 成员端无密码（`password_hash` 启动迁移已删）；`theme`→`themes.id`，NULL=默认；`join_date` 存 `YYYY-MM-DD`（不展示天数）；`hidden_pages` 为隐藏页 key 的 JSON 数组，NULL/空=全显示（规则见 §8）。
- 背景图：`static/images/default/` 是默认套（原根目录共享图已迁入）；`students.bg_dir` 为空/非法时用 `default`（不再自动读学号目录）；个人页缺图回退 default，统一页缺图无背景（详见 §8）。
- `db.js` 启动迁移：补 `bg_dir/bg_music/join_date/theme/hidden_pages/minister_signature` 与活动/关键词列（`partner_count` INTEGER），旧 `join_days` 折算删列；seed 默认主题、16 页、`report_*`；旧 8 页经 `pages_story_v1`→`pages_revision_v1` 变修订 16 页；`timeline_activities_seeded_v1` seed 17 场活动；`layout_revision_v1` 仅替换旧默认 layout。
- `timeline_activities`：第 2—3 页全局数据（`part` 1|2，`position` 排序）；照片存 `static/images/activities/<id>.<ext>`（URL 带版本指纹）；进学期归档（类别 `timeline`）。
- `partner` 为旧「年度伙伴」字段，仅 UPSERT/撤销保留，不导入导出展示；人数用 `partner_count`（空按同部门人数回退）。
- `settings`：`login_preface` 登录页前言（≤500 字，`\n` 保留；默认用 `lib/login-copy.js`，空串=不显示）；`login_style` 登录页样式 JSON（颜色/字体/输入框/压暗/渐隐/背景图 `/images/decor/...`，不跟随成员主题）；`loader_style` 加载遮罩样式 JSON（标题/遮罩与卡片色及透明度/进度条起止色/文字色/高度/圆角/宽度/百分比与 MB 开关，全局统一，默认与 `static/style.css` 初始外观一致）；`default_join_date` 默认入会日期（老库从 `02-story-start` 折算；02 页缺省回退并替换正文旧日期；导入留空回填）。
- story 页 `pages.config`：`{kicker,title,date,paragraphs,footer}`，正文 ≤8 段/段 400 字/总 2000 字，支持 `{{reportTerm}}`/`{{reportYear}}`/`{{defaultJoinDate}}`。
- 主题 config：`{base:{text,accent,accent2,scrim,scrimColor,pillBg,pillBorder,pillText,exitBg,exitBorder,exitText,exitFont,bgFade}, fonts:{display,body}, motion:{notes,ambient,sparks,ring}, pages:{[key]:{}}, layout:{[key]:{elements:[]}}}`；页面 key 只校验形状 `/^[A-Za-z0-9_-]{1,40}$/`（`lib/themes.js`）。`base.text`→`--text/--text-rgb`（大数字渐变起点）；`pill*`→`--pill-*-rgb`（旧 `pill` 映射）；`exit*`→`--exit-btn-*`（`exitFont` 支持 display/body/字体 id）；`bgFade`(0–30) 控制背景层渐隐。

## 3. 成员端接口与行为（`server.js`）

| 接口 | 说明 |
|---|---|
| `GET /api/login-copy` | 公开登录页文案与样式 `{preface, style}` |
| `POST /api/login` | 姓名 + 学号；失败统一 `401 姓名或学号不正确`；成功后 `session.regenerate()` |
| `GET /api/report` | 需 Session；成员全部展示字段 + `pages`（启用顺序，按 `hidden_pages` 过滤）+ `hiddenPageKeys` + `backgrounds`（旧 key 回退）+ `timelineActivities` + `extras` + `music` + `theme`；完整字段见 `docs/开发参考.md` |
| `POST /api/logout` | 只销毁成员会话（管理员不受影响） |

- 防爆破：同学号 5 次失败锁 10 分钟，同 IP 30 次锁 10 分钟（校园网共用出口，故意放宽），命中 429；计数在内存（`rate-limit.js`），重启清空。
- 未知 `/api/*`、`OPTIONS`、方法不匹配统一 404；`/api` 响应 `Cache-Control: no-store`，错误 JSON `{error}`；主题缺失/损坏时 `/api/report` 回落默认主题，不报 500。

## 4. 前端实现（`static/`）

文件：`index.html` / `style.css` / `app.js`（登录页 + 动态报告页），`admin.html` / `admin.js` / `admin.css`（入口 `/admin.html`）。

- **动态页面**：`index.html` 只有空 `.swiper-wrapper`；`buildSlides(pages, data)` 按 `type/config` 生成模板（封面/数字/活动列表/回忆/伙伴/关键词/寄语/统一文案/活动一览）；重新登录先 `swiper.destroy(true,false)` 再建；结尾按钮是静态节点 `#endingActions`，移到最后 slide；`data-bg` 用页面 key。
- **关键词页**：复用 `01-cover`（保留封面照片/背景），type `keyword`；姓名/部门拼接 `filter(Boolean).join(' · ')`，部门空不留孤立圆点。
- **活动一览页**：type `timeline`，统一页，数量不限（生产当前 5 页，按住页面注册表 position 连续排列）；每页 `config.part`（1–99 整数）决定展示哪一组活动，成员端、管理端预览与归档都按数值 `part` 匹配，管理端「活动分页」下拉按现有活动一览页动态生成。390×844 舞台 + 标题/正文 + SVG 曲线/左右交替节点（日期+名称+照片，缺图占位），按 `part` 分页；有 layout 时默认舞台隐藏，改由 `type:'timeline'` 元素渲染（见 §9），新增页可直接复制前两页的排版（文本全是 story 占位符）。每个 timeline 页需要在背景套放同名背景图（新页复制 `02-timeline-1` 的图即可）。节点照片默认 72×72（排版里可调）。活动名称支持字面 `{{\n}}`（渲染时转成换行，时间轴节点仍两行截断）；成员回忆页 `activity1Name`/`activity2Name` 同样支持。
- **部长寄语**：主标题「部长寄语」+ 副标题「有些话想对你说」+ 正文；独立署名行已下线，落款写进寄语正文（`部长署名` 字段保留但报告不渲染）。
- **附加图片**：`extras[pageKey]` 按文件名排序；排版用 `extra` 槽位嵌入，未引用的底部兜底画廊（≤6 张），不生成单独照片页。
- **照片展示动画**：`playPage` → `playPhotoShowcase`：布局图片、兜底画廊与开启 `photoAnimate` 的时间轴照片框从中心放大到约 86% 屏宽、停 1.5 秒缩回；之后点击放大到画面中央（绘图层置顶）、再点缩回；时间轴照片框默认不参与展示动画但可点击放大（`photoZoom` 关时 `pointer-events:none`）；回缩结束前必须保留 `.timeline-node.is-photo-active`/`is-photo-layer-active`（否则 z-index 提前掉回），`releasePhotoLayer` 在无其他放大时释放；`prefers-reduced-motion` 跳过展示动画、保留点击放大。**照片随登录后全量预加载**：构建报告时直接设置 img.src（命中 HTTP 缓存），不做按页懒加载；`playPage` 播放展示动画前不再等待图片。
- **翻页与动画**：Swiper 垂直、`speed:800`、mousewheel、可点分页，`slideChangeTransitionStart` 触发动画；入场动画自实现：`data-animate` + `data-delay/data-duration`，重挂 `animate__animated` 并 `void offsetWidth` 重播；数字滚动 `data-count` 用 rAF（整数 0 位、REAL 1 位，空值破折号）；数据填充 `data-field` 用 `textContent`，寄语 `pre-wrap`。
- **背景图**：每页独立模糊底图 + 清晰层；清晰层/默认版式/主题排版按 390×844 缩放并整体缩小 4%，四周渐隐，有图自动加暗层；个人页查找 `static/images/<bgDir 或 default>/<key>` → `static/images/default/<key>`；统一页只用当前背景套的图，缺图不回退 default。格式 jpg→jpeg→png→webp；旧 key 经 `media.BACKGROUND_ALIASES` 回退；`images/`、`music/` 不入库。**登录后全量预加载**：登录成功/自动会话/管理员预览时，先在登录页显示按字节进度的 `#reportLoader`（百分比 + 已加载 MB/总 MB），并发 6 路 `fetch` 预加载全部报告资源（背景、活动照片、附加图、布局装饰图、字体、音乐）写入 HTTP 缓存；完成或 30 秒超时后进入报告，翻页全部命中缓存（已取消按页懒加载）。失败资源跳过并记录，报告构建时仍会正常补载并做一次后台重试。图片素材二轮压缩（2026-12-08）：首轮背景宽 780/照片最长边 1200/PNG 量化 q80；二轮只处理 >200KB（PNG q65、装饰图最长边 800），`static/images` 约 99MB；备份 `backups/images-before-optimize-20261208` 与 `backups/images-before-optimize-round2-20261208`。
- **背景音乐**：右上角圆形开关；登录后尝试自动播放，被拦等用户点；偏好存 `localStorage['report.bgm']`；查找 mp3→m4a→ogg→wav，留空找同学号文件。音乐已截半循环（2026-12-08）：取原曲前 2:08 编码 128kbps（约 2.0MB），`<audio loop>` 循环播放；完整 4:16 原文件备份 `backups/music-before-optimize-20261208`。
- **主题与字体**：`base`→`#reportScreen` 的 `--accent*`/`--scrim*`，`pages`→slide 内联变量，`motion` 切 `.decor-*-off`（旧 `ambient`→sparks+ring）；后端解析字体 URL 后 FontFace 注册 `ReportDisplay`/`ReportBody`，2 秒超时静默回退；`.huge`/`.number` 用 `--font-display`，`.line`/`.sub`/`.message` 用 `--font-body`。
- **光效**：`.decor-layer` SVG 音符 + 8 光点；`.entry-ring` 切页光圈（有附加图片的页不建）；`prefers-reduced-motion` 全隐藏。不要加持续动画的大面积光晕层（图层接缝出横向亮带）。
- **自由排版**：主题 `layout` 有该页时渲染 390×844 `.layout-canvas`（等比缩放，cover 铺底），隐藏默认文字、只留结尾按钮；细节见 §9。
- **登录页与预览**：登录页启动请求 `/api/login-copy`，`preface`→`#loginPreface`（空隐藏），`style`→`#loginScreen` 变量/背景图，失败保留默认。预览 `/index.html?preview=1&student=<学号>&themeId=`：先校验管理员会话；隐藏退出按钮、不写音乐偏好、**绝不调用 `/api/logout`**；非管理员回落登录页。登录页不套主题；未登录/过期停登录页。

## 5. 管理面板（`/admin.html`）

管理员用 CLI 创建，密码只存 bcrypt 哈希：

```bash
printf '你的密码\n' | docker compose exec -T app node scripts/set-admin.js admin
docker compose exec -T app node scripts/set-admin.js --list
docker compose exec -T app node scripts/set-admin.js admin --delete
```

用户名限字母/数字/下划线/点/短横线（1–32 位），密码 8–64 位；改密/删号立即注销该管理员会话。

**功能**：成员搜索/编辑/删除；行内设主题、逐人勾选隐藏页；批量操作（编辑字段、批量媒体、应用主题、页面显示、导出、删除），写操作先确认，删除/批量编辑带 10 秒撤销；新增；文本/Excel 导入导出（20 列）；媒体上传指派、按成员按页传附加图片；「外观」页签（基础样式 + 排版，Ctrl+Z/Ctrl+Y 快照 ≤50 步，保存或切主题清空）；「页面」页签（注册表、学期、改 key、登录页文案与样式）；「活动一览」页签（17 场活动增删改/分页/排序、单张与批量照片导入，行内 84px 缩略图 + `act-NN · 第 N 位`、点击看大图；批量按 `act-NN` 或纯序号（按 position）匹配，多格式 jpg→jpeg→png→webp 优选，默认跳过可覆盖）。

**批量媒体**：指派音乐（清空=同学号）、设背景图目录（留空=default 套）、同一张图写入每人实际背景套目录、删除某槽位专属图（回落 default 套）；逐人执行并显示进度。

**批量上传命名**：`01-cover.jpg`（默认套 `images/default/`）、`2021001-01-cover.jpg`/`2021001_01-cover.jpg`/目录 `2021001/`（成员目录，需把该成员 bg_dir 指向该目录才生效）、`2021001__<pageKey>__01.jpg`/目录（附加图）、`2021001.mp3`（音乐）；槽位名即页面 key（旧 `01-opening` 等经 `BACKGROUND_ALIASES` 识别）；无法识别归属/学号不存在/超限上传前拦下，同名默认跳过可覆盖；只放文件不改库。完整规则见 `docs/开发参考.md`。

**接口**（`/api/admin` 前缀；未登录 `401 {"error":"管理员未登录"}`；Origin 校验见 §8）：`/login` `/logout` `/session` `/meta`；`/pages` `/pages/:key(/move|/rename)` `/settings`；`/timeline/activities(/:id,/move,/photo)`；`/students` `/students/ids` `/students/batch` `/students/batch-delete` `/students/undo` `/students/:id(/report,/photos)`；`/themes` `/themes/:id(/default,/duplicate)` `/themes/fonts`；`/import/(text|xlsx)(/preview)` `/export/xlsx` `/export/template.xlsx`；`/media` `/media/upload` `/media/fonts(/:id)` `/media/purge`；`/archives` `/archives/:key` `/archives/upload(/:token)` `/archives/restore` `/archives/:key/(preview|download)`。方法与字段见 `docs/开发参考.md`。

**学期归档**（`lib/archives.js`，存宿主机 `./archives`，容器 `/app/archives`）：v2 zip 含 `manifest.json`、`roster/*`、`timeline/activities.json`、`config/themes|pages|settings.json`、`media/images/...`（全部非系统目录/extras/activities/default/decor）、`media/music/`、`media/fonts/`（字体库含 index.json）；除 admins 外全量归档，照片收 `images/` 根下全部非系统目录（含未指派背景套与已删成员的孤儿目录）。settings 打包全表，恢复只覆盖 7 个业务 key（`report_year/report_season/report_term/default_join_date/login_preface/login_style/loader_style`），不碰迁移标记。恢复类别：名单/照片/音乐/活动总览/主题/页面/设置/共享素材（default+decor+字体）；先解压 `static/.restore-*`、旧文件移 `static/.trash-*`，DB 事务顺序 themes→pages→settings→`ensureDefaultJoinDate`→roster→timeline，失败从 trash 与 DB 快照回滚。v1 包保留读取，只能恢复原有 4 类（新类别 400，前端置灰）。硬规则：`photos` 恢复只替换归档中存在的目录（同名旧版进 trash，归档外的新目录保留），`images` 根级散图存在时拒绝归档；`kind=image` 上传必须带 `dir`（背景套或成员目录）；`themes` 恢复后悬空 `students.theme` 自愈并进 warnings；`pages` 恢复后 `hidden_pages` 失效 key 自动忽略并进 warnings；音乐全量覆盖，恢复后 `bg_music` 缺失引用进 warnings（文件缺失仅静默无音乐）；`timeline` 0 张照片也清空活动照片目录；活动 `photo` 只接受纯文件名白名单，旧包（无 activities.json）禁用该类；上传 ≤2GB、解压 ≤6GB、单文件 ≤100MB、条目 ≤5 万；路径穿越/符号链接/zip bomb 校验；create/restore/purge 互斥；nginx `/api/admin/archives/` 放宽 2g 关缓冲；`.restore-*`/`.trash-*` 404。

**交互约定**：成功/信息用右下角轻提示（默认 4.5 秒、带撤销 10 秒，只能点小叉关闭）；错误/校验用页面内对话框；危险操作红色确认按钮；不用原生 `confirm/alert/prompt`。

## 6. Excel / 文本导入与学年维护

```bash
docker compose exec app node scripts/import-excel.js --template     # 生成模板
docker compose exec app node scripts/import-excel.js import/x.xlsx  # 导入
```

表头 20 列：`学号、姓名、部门、入会日期、志愿时长、活动次数、活动记录、活动一名称/日期/工作、活动二名称/日期/工作、伙伴人数、学期关键词、部长寄语、部长署名、背景图目录、背景音乐、隐藏页面`。入会日期认 `2024-09-01`/`2024/9/1`/`2024.9.1`/`2024年9月1日`/`20240901`/Excel 日期与序列号，留空用默认入会日期；活动一/二日期为自由文本（≤60 字，Excel 日期单元格仍存 `YYYY-MM-DD`）；「活动记录」留空由两条回忆名称生成；「隐藏页面」可填完整 key 或编号前缀（`05`/`5`=`05-activities`），任意非 key 字符分隔、大小写与全角自动归一，留空=全部显示；写错逐行报错跳过。按学号 upsert，无密码列（旧密码列忽略）；旧表头「年度关键词」归一为「学期关键词」，新旧列并存新列优先。

- **主题不受导入影响**：不进字段顺序（防破坏按列粘贴），未提供继承库值，导出再导入不清空。
- **缺列继承**：旧 11 列按旧映射，缺的新列（含隐藏页面/部长署名）沿用库值；20 列留空才清空（含「部长署名」）；旧 20 列表头缺「部长署名」时该列继承；旧 19 列文本不再兼容（会错位），无表头文本仅旧 11 列兼容，20 列需先加表头（含密码列的旧 20 列需删密码列）。
- **覆盖式导入**：文本带 `replace`、Excel `?replace=1`，先删全表再写；任何解析/校验错误拒绝提交；注销成员会话；名单部分可 10 秒撤销（`UndoBuffer.removeIds` 先删本次新增行）。
- 背景图/音乐留空=默认规则（default 套 / 同学号音频），文件放好即生效，无需重启。
- 测试账号：2021001 张三、2021002 李四、2021003 王五，投放前删除。

## 7. 部署与运维

**Compose**：`report-app`（容器 3000，不映射）+ `report-nginx`（`${HTTP_PORT:-80}`/`${HTTPS_PORT:-443}`）+ 一次性 `acme`（`profiles:["acme"]`，`acme-sh:local`，按需 `--profile acme run`）。挂载：`app` 挂 `sqlite_data:/app/data`、`./import`、`./static`（读写）、`${ARCHIVE_HOST_DIR:-./archives}:/app/archives`、`./backups:/app/backups`（备份/归档不在数据库卷内）；`nginx` 挂 `./nginx`、`./static`（只读）、`./certbot/conf`（ro）、`./certbot/www`（ro）；`acme` 挂 `./certbot/conf`。acme.sh `AUTO_UPGRADE=0`（compose 与 `account.conf`，网络连不上 GitHub）。上传文件属主 root，宿主机覆盖会 EACCES（先删/`mv`/`chown`）。`app.build.network: host`（bridge 无 IPv6 路由）。

**镜像**：`node:24.22.1-alpine` 多阶段，`npm ci --omit=dev --ignore-scripts`；Docker Hub 不可达，用 `docker.m.daocloud.io` 拉取 retag，npm 走 `registry.npmmirror.com`；better-sqlite3 自带 musl 预编译；SheetJS 用 `vendor/xlsx-0.20.3.tgz` 的 `file:` 依赖。

**nginx**（`nginx/default.conf` + `snippets/security-headers.conf`）：

- 静态托管 + `/api` 反代（`proxy_read_timeout 300s`）；**无 SPA 回退**（`try_files ... =404`，避免漏文件伪装 200 HTML）；入口 `/`、`app.js`、`style.css` 与面板三文件 `no-cache`。
- `/admin`、`/admin/` → 301 `/admin.html`；`/images/`、`/music/`、`/fonts/` 30 天缓存（woff 类型内建）；location 写了 `add_header` 须 include 安全头片段（不继承上层）。
- **HTTPS**：80 只做 301 到 `https://clab.foliagepeer.cn$request_uri`（`/.well-known/acme-challenge/` 逃生口必须放 location，server 级 return 会抢先）；443 承载其余，`listen 443 ssl; http2 on;` TLSv1.2/1.3；LE 已停 OCSP，不启用 stapling；证书在 `./certbot/conf/live/clab.foliagepeer.cn/`（DNS-01，私钥 600 root）。
- 安全头：nosniff、X-Frame-Options、Referrer-Policy、CSP（`default-src 'self'`、`script-src 'self'`、内联样式允许）；`keepalive_timeout 300s`；`client_max_body_size 12m` + JSON 413（音乐 10MB 余量）；gzip 仅文本，`/api` 与图片关闭；HSTS `max-age=15552000`（不加 includeSubDomains/preload，仅 443，HTTP 不带）。

**常用命令**：部署 `docker compose up -d --build`；日志 `docker compose logs -f app`；nginx `docker compose exec nginx nginx -s reload`；前端静态文件直接刷新；停止 `docker compose down`；全员报告巡检 `docker compose exec -T app node scripts/check-reports.js`（只读；`--strict` 告警也失败、`--student <学号>` 单人、`--json` 机器可读）；备份 `docker compose exec -T app node scripts/backup-db.js`（在线 backup API，写 `/app/backups` 留 14 份；systemd timer `annual-report-db-backup.timer` 每天 04:07 跑 `scripts/backup-db.sh`，root 安装）；续期 `docker compose --profile acme run --rm -T acme --cron`（timer `annual-report-cert-renew.timer` 每天 03:17 跑 `scripts/renew-cert.sh`，`deploy/` 有 unit）；`./certbot/conf` 含账户私钥随备份；`./archives`、`./backups` 分别轮转。

**目录**：`server.js`（入口）/ `db.js`（建库迁移）/ `session-store.js` / `rate-limit.js` / `lib/student-records.js`（成员规则）/ `lib/media.js`（资源解析写入）/ `lib/themes.js` / `lib/undo-buffer.js` / `routes/admin.js` / `scripts/*`；`static/`：页面、`vendor/`、`images/`（不入库）、`music/`（不入库）、`fonts/presets/`（入库）、`fonts/custom/`（不入库）。

**当前环境**：Debian 13，内网 `10.129.246.40`，站点 `https://clab.foliagepeer.cn/`（80→443，Let's Encrypt DNS-01，续期 timer 需 root 安装）；frpc 隧道不通，暂无公网入口。IPv6 对外不可用（无 AAAA、A 为内网、nginx 未监听 v6），不是当前性能瓶颈。

**待实施（性能）**：nginx 传输层优化（已验证日志：压测流量主因是 no-cache 入口 JS/CSS 重复下载与单 IP 压测）——图片/字体/音乐 URL 带指纹可改 365d + `immutable` 并合并重复 Cache-Control；`open_file_cache`、`tcp_nopush on`、`sendfile_max_chunk`；`/robots.txt` 返回 204（日志中 118 万次 404）；`/api/health` 访问日志关闭。本次未实施。

## 8. 关键实现约束（改动时勿破坏）

- **成员规则单一入口**：`lib/student-records.js` 被 CLI、导入、面板共用，勿另写校验。
- **主题三处同步**：`UPSERT_SQL` 列与 `DO UPDATE SET`、`planRecords`「未提供则继承」；漏一处会清空/丢主题；悬空引用下次编辑自愈为 null。
- **主题不进** `records.HEADERS`/导出列；批量赋主题走 `batch.set.theme`（空串=默认），可撤销；主题配置修改即时生效、不在撤销快照内。
- **路由顺序**：`GET /themes/fonts` 先于 `/themes/:id`；管理路由挂在全局 `express.json()` 之前（自带 2MB 上限）。
- **上传安全**：扩展名+文件名白名单、`path.resolve` 前缀断言、临时文件 rename；同名默认 409，`overwrite=1` 覆盖；同基名高优先级格式遮蔽并在响应 `shadows` 指出；资源 URL 带 `?v=<mtime>-<size>`。
- **字体**：预设 5 款 OFL 子集字 + 字体库（`static/fonts/custom/` + `index.json`，8MB/个，独立条目可分别选用，删除只影响引用主题）；`fonts/custom/` 不入库；旧 `'custom'` 两槽位仅读兼容；细节见 `docs/开发参考.md`。
- **会话**：管理员/成员独立 cookie（`report.admin.sid`/`report.sid`），登录退出互不影响；预览规则见 §4。
- **部长署名字段**：中文表头「部长署名」须同步 `HEADERS`/`FIELD_LABELS`/`RECORD_FIELDS`/`UPSERT_SQL`/`DB_COLUMN_HEADERS`/`db.js` 补列/管理端 DTO 与表单；导入按列存在与否判断 provided（旧 20 列继承、20 列空值清空）；字段保留但报告不再单独渲染，`{{ministerSignature}}` 已从排版占位符移除，落款写进「部长寄语」正文；`layout_message_signature_v1` 清理旧主题的独立署名元素。
- **关键词依据已移除**：`students.keyword_reason` 列保留但不再读写（`HEADERS` 20 列，UPSERT/导入导出/DTO/排版均无该字段）；`layout_keyword_reason_v1` 已清理主题排版中的 `{{keywordReason}}` 元素，不要重新引入。
- **TLS/证书**：443 依赖 `certbot/conf/live/clab.foliagepeer.cn/`，缺证书 nginx 起不来，换机先签发；两套 cookie `secure` 默认 true（依赖 `trust proxy` + `X-Forwarded-Proto`），纯 HTTP 调试用 `COOKIE_SECURE=false`；`clearCookie` 带同样属性。
- **撤销**：`lib/undo-buffer.js` 内存快照，15 分钟/20 条，重启清空；媒体文件删除不可撤销。
- **页面注册表**：`pages` 表唯一来源（`lib/pages.js`）；基础 16 页 = 关键词开篇（`01-cover`，keyword）+ 活动一览页（默认两页，可继续新增，按 `config.part` 1–99 分页）+ 志愿时长 + 8 story + memory/partners/message；story/timeline 为统一页，背景用当前背景套（bg_dir 或 default）的图，不收附加图；timeline 支持排版。`/meta`/`/media`/`/api/report`/排版下拉都从注册表取；key 即背景槽位名；`rename` 搬迁素材/主题 key 并改写 `hidden_pages`；`DELETE` 清理隐藏引用；旧 key 经 `BACKGROUND_ALIASES` 回退（成员旧 key 优先，成员有新 key 以新 key 为准）；story 可进 layout，`extra` 忽略。
- **13 页默认排版（`layout_mock_v1`）**：story 页统一 `x:40/w:310/align:left`（大标题 24、副标题 14、正文 14/1.9、页脚 12）；`03-hours`/`11-partners` 单位独立成行（`t-unit`，数字 `unit` 为空）；memory 两照片槽位 150×122；`15-message` 无副标题、无独立署名行（落款写进寄语正文）。迁移只覆盖这 13 页，`01-cover` 与两页 timeline 不动。
- **成员隐藏页面**：`parseHiddenPages` 唯一解析入口（只保留注册表存在的 key）；短编号仅在唯一匹配时可用，`02`/`03` 有同号页时导入直接报错（已存短编号读取时按同号页展开）；`UPSERT_SQL`/`RECORD_FIELDS`/`DB_COLUMN_HEADERS` 三处同步，否则编辑/撤销/归档恢复丢设置；`buildReport` 过滤为空回退全部启用页；管理端 strict 校验至少留一页可见。
- **照片即背景**：关键词照片、回忆照片、伙伴/寄语合照都走当前背景套目录（`<bg_dir 或 default>/<key>.jpg`），非 DB 字段；排版 image 元素只用于 `/images/decor/`。
- **附加图片**：存 `static/images/extras/<学号>/<pageKey>/`，不写库；按启用 key 扫描；排版 `extra` + `slot`（1 起）；未引用走底部画廊；统一页忽略；文件名即顺序；删页面/成员不清理磁盘。
- **背景套**：`static/images/<套名>/<页面key>.<ext>` 为一套全量背景（可含全部 16 页），`students.bg_dir = <套名>` 即指派；`bg_dir` 为空/非法用 `default` 套（**不再回退学号目录**）。套名禁止与学号及 `extras`/`activities`/`decor` 同名（上传带 `set=1` 时后端校验）；个人页缺图回退 `default`，统一页缺图不显示背景；`default` 套不可删除，`listMemberMedia(db)` 不把它当成员目录，未指派背景套不进清空；归档收全部非系统目录（含未指派套/孤儿目录），恢复只替换归档中存在的目录。
- **性能**：约 400 rps；并发 25 以上延迟上升不报错；扩容用多实例 + nginx。
- **SQLite/备份**：启动即 `journal_mode=WAL`、`busy_timeout=5000`、`synchronous=NORMAL`；备份只走 `scripts/backup-db.js` 在线 backup API（禁热拷 `.db`）落 `./backups`；归档恢复前 `archives/tmp/` 留 DB 快照（`rollbackDb`），替换文件进 `static/.trash-*`，`cleanupStale` 24h 回收；恢复前按类别解压体积 ×2 预检磁盘。`server.requestTimeout` 全局 1 小时：归档可达 GB 级、Node 无法按路由覆盖，靠 nginx `client_body_timeout 3600s` + 限流兜底。
- **媒体鉴权**：nginx `auth_request /api/media-auth`（internal，带 `X-Original-URI` 与 Cookie）保护 `/images/`（decor 除外）与 `/music/`；应用自校验两套 cookie 签名。decor、`/fonts/` 公开；管理员放行全部；成员放行 `images/<学号或 bg_dir>/`、`images/default/`、`images/extras/<学号或 bg_dir>/`、`music/<学号或 bg_dir 或 bg_music>`；`images/activities/` 对已登录成员开放；其余 403、未登录 401；媒体 `Cache-Control: private`，鉴权端点 `no-store`。
- **会话绝对过期**：`sessions.created_at` + `idx_sessions_expire`；管理员 12h、成员 7d 绝对上限，`touch` 取 `MIN(now+maxAge, created_at+absolute)`；老会话 NULL 首次访问回填；滚动续期不能突破绝对上限。
- **进程异常**：`unhandledRejection`/`uncaughtException` 记录后 `exit(1)`（`restart: unless-stopped` 拉起）；归档上传必须同时监听 `req 'error'` 与 `aborted` 且用 `Content-Length` 预检 413，缺一即打崩进程；`/api/health` 只返回 `{ok,time}`。
- **管理端 Origin**：所有非 GET/HEAD/OPTIONS 校验 `Origin`（缺失回退 `Referer`）须等于 `ALLOWED_ORIGIN` 或 `req.protocol://req.get('host')`，否则 403；脚本调用需显式带头。

## 9. 页面排版

主题 `layout: {[pageKey]: {elements: []}}`；坐标/字号按 **390×844 设计稿像素**，渲染按视口等比缩放，背景由页面 cover 铺满。元素：`text`（占位符如 `{{name}}`/`{{reportTerm}}`/`{{story...}}`，完整列表见 `docs/开发参考.md`）、`image`（仅 `/images/decor/`，`zoom` 默认 true）、`extra`（`slot` 1–12 取附加图，`zoom` 默认 true）、`timeline`（活动页曲线/节点/照片，仅活动一览页默认模板包含）。`text/image/extra` 的 `animate` 可选 `fadeIn`/`fadeInUp`/`zoomIn`/`fadeOut`；`zoom:false` 只关点击放大，自动展示保留；图片选 `animate` 后用入场动画替代自动展示，`fadeOut` 结束保持透明。

- **渲染**：有 layout 的页隐藏 `.page-inner` 默认文字、只留结尾按钮，`renderLayout` 生成 `.layout-canvas` 并解析 `extra`；无 layout 走原版式，未引用附加图走底部兜底画廊；`playPage` 重播入场动画；`prefers-reduced-motion` 关闭。
- **编辑**：外观页「页面排版」可视化编辑（拖动/缩放/属性/补齐图片槽位/恢复默认），timeline 在画布真实渲染；字段、默认样式与校验见 `docs/开发参考.md`。
- **约束**：排版属于主题随「应用主题」分配；修改即时生效且不可撤销；结尾页按钮固定底部；不同手机比例按设计稿缩放，上下/左右可能留白。

## 10. 验证清单

详见 `docs/验证清单.md`。
