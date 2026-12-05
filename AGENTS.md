# 学生会骨干学期回顾（annualGrowthReport）

## 1. 项目概览

手机端「学生会骨干学期回顾」：姓名 + 学号登录，查看本人 16 页学期回顾（第 1 页学期关键词开篇、第 2—3 页全体活动一览、第 4 页志愿时长，后半段为原叙事顺序，含 8 个统一衔接/收尾页），整屏上下翻页；页面数量/顺序/启用由「页面注册表」配置；支持每位成员独立背景图/音乐、全站主题（配色/字体/光效）与页面排版。使用说明见 `docs/使用说明.md`。

技术栈：Node 24.22.1-alpine + Express 5 + better-sqlite3 13 + express-session（自写 SQLite Store）+ bcryptjs（仅管理员密码）；前端原生 JS + Swiper 11.2.10 + Animate.css 4.1.1（本地化，不走 CDN）；SheetJS 0.20.3 仅用于导入，yazl/yauzl 仅用于学期归档 zip；Docker Compose 部署，nginx 负责静态托管与 `/api` 反代。

## 2. 数据模型与迁移

```sql
students(student_id PK, name, department, join_date, volunteer_hours, activity_count,
         activities, activity1_name, activity1_date, activity1_work,
         activity2_name, activity2_date, activity2_work,
         partner_count, keyword, keyword_reason, partner, message, minister_signature,
         bg_dir, bg_music, hidden_pages TEXT JSON, theme)
themes(id PK, name, config TEXT JSON, is_default, created_at, updated_at)
pages(key PK, type, title, position, enabled, config TEXT JSON, created_at)
timeline_activities(id PK, title, date_label, photo, part, position)
settings(key PK, value)
sessions(sid PK, sess, expire, created_at)
admins(username PK, password_hash, created_at, password_changed_at, last_login_at)
```

- 成员端不再保存/校验密码；`students.password_hash` 已在启动迁移中删除。
- `students.theme` 指向 `themes.id`，NULL = 使用默认主题；`join_date` 存 `YYYY-MM-DD`（16 页学期回顾不展示加入天数，但数据保留）。
- `students.hidden_pages` 存成员级隐藏页面 key 的 JSON 数组（如 `["05-activities"]`），NULL/空 = 全部显示；解析统一走 `lib/student-records.js`，只保留当前注册表存在的 key，失效 key 自动忽略。报告按它过滤页面；至少保留一个启用页，历史数据全隐藏时回退全部启用页。
- `db.js` 启动时自动补 `bg_dir/bg_music/join_date/theme/hidden_pages/minister_signature` 与活动/关键词等列（`partner_count` 为 INTEGER）；旧 `join_days` 折算后删列；没有默认主题时 seed `default`；没有页面时 seed 旧 16 页、`report_year`、`report_season` 与 `report_term`；旧默认 8 页会一次性迁移为 16 页（`pages_story_v1`），随后修订迁移 `pages_revision_v1` 把 16 页调整为「关键词开篇 + 活动一览两页」并更新文案；`timeline_activities_seeded_v1` 独立 seed 17 场 9—11 月活动（页面迁移跳过也会执行）；主题默认排版迁移 `layout_revision_v1` 只替换与旧默认完全一致的 layout。
- `timeline_activities` 是第 2—3 页全体活动一览的全局数据：`id/title/date_label/photo/part(1|2)/position`；照片存 `static/images/activities/<id>.<ext>`，URL 带版本指纹；不进成员目录；学期归档会包含全表与照片（类别 `timeline`）。
- `partner` 是旧版「年度伙伴」字段，保留在 UPSERT/撤销里，但不导入/导出/展示；新人数用 `partner_count`（留空按同部门成员数回退）。
- `settings.login_preface` 存登录页前言（纯文本，最多 500 字，`\n` 保留换行）；未设置时用 `lib/login-copy.js` 的默认文案，存空串表示登录页不显示前言。
- `settings.login_style` 存登录页样式 JSON（背景渐变起止色、主色、按钮起始色、文字色、登录页字体（留空跟随输入框字体）、输入框背景/边框/提示文字色/字体、压暗色/强度、背景图边缘渐隐、可选背景图 `/images/decor/...`）；登录页不跟随成员主题，公开接口与登录页直接使用这套配置。
- `settings.default_join_date` 存默认入会日期（`YYYY-MM-DD`，空串=未设置）；老库启动时从 `02-story-start` 原日期自动折算初始化。02 页显示每位成员的 `join_date`（实际入会日期），成员未填时回退到该默认日期并替换正文旧日期；Excel/文本导入入会日期留空时用它回填。
- 统一文案页（story）的 `pages.config` 形状：`{kicker, title, date, paragraphs:[], footer}`；正文最多 8 段、单段 400 字、总长 2000 字；占位符支持 `{{reportTerm}}`/`{{reportYear}}`/`{{defaultJoinDate}}`。
- 主题配置形状：`{ base:{text,accent,accent2,scrim,scrimColor,pillBg,pillBorder,pillText,exitBg,exitBorder,exitText,exitFont,bgFade}, fonts:{display,body}, motion:{notes,ambient,sparks,ring}, pages:{[pageKey]:{...}}, layout:{[pageKey]:{elements:[...]}} }`；页面 key 不再硬编码，校验只检查形状（`/^[A-Za-z0-9_-]{1,40}$/`），由 `lib/themes.js` 负责。`base.text` 写入 `--text/--text-rgb` 并派生 dim/faint，同时作为大数字渐变起点；`base.pillBg`/`pillBorder`/`pillText` 分别写入 `--pill-bg-rgb`/`--pill-border-rgb`/`--pill-text-rgb`，控制活动胶囊的背景/描边/文字（旧单色 `pill` 会兼容映射为三者）；`base.exitBg`/`exitBorder`/`exitText` 写入 `--exit-btn-*`，控制最后一页退出登录按钮；`base.exitFont` 可选 `display`/`body`/预置或上传字体 id，写入 `--exit-btn-font`；`base.bgFade`（0–30）控制清晰背景层边缘渐隐宽度；排版里颜色仍为默认 `#f4f7ff` 的文字跟随 `base.text`。

## 3. 成员端接口与行为（`server.js`）

| 接口 | 说明 |
|---|---|
| `GET /api/login-copy` | 公开文案与样式，返回 `{preface, style}`；登录页填充前言并应用背景/颜色 |
| `POST /api/login` | 姓名 + 学号；失败统一 `401 姓名或学号不正确`；成功后 `session.regenerate()` |
| `GET /api/report` | 需 Session；返回 `name/department/joinDate/joinDays/volunteerHours/activityCount`、活动列表/两条活动回忆/`partnerCount`/`partnerLine`/`partnerCaption`/`keyword`/`keywordReason`/`message`/`ministerSignature`、`reportYear`、`defaultJoinDate`/`defaultJoinDateText`/`joinDateText`、`pages`（启用顺序的 key/type/title/config，已按成员 `hidden_pages` 过滤；02-story-start 的日期用成员实际入会日期、缺省用默认日期覆盖）、`hiddenPageKeys`、`backgrounds`（含新 key 的旧图回退）、`timelineActivities`（17 场活动的 id/title/date/photoUrl/part/position）、`extras`（按可见页面分组的附加图片）+ `music` + `theme` |
| `POST /api/logout` | 销毁成员会话（管理员会话独立，不受影响） |

- 防暴力破解：同学号 5 次失败锁 10 分钟，同 IP 30 次锁 10 分钟（校园网共用出口，故意放宽）；命中返回 429；计数在内存（`rate-limit.js`），重启即清空。
- 未知 `/api/*` → JSON 404；`OPTIONS` 统一 404；所有 `/api` 响应带 `Cache-Control: no-store`；方法不匹配也按 404 处理（有意简化）。
- 主题缺失/被删/JSON 损坏时，`/api/report` 一律回落默认主题，绝不让报告 500。

## 4. 前端实现（`static/`）

登录页 + 动态报告页，文件 `index.html` / `style.css` / `app.js`；管理面板 `admin.html` / `admin.js` / `admin.css`，入口 `/admin.html`。

- **动态页面**：`index.html` 只保留空的 `.swiper-wrapper`；`app.js` 的 `buildSlides(pages, data)` 按 `type/config` 生成模板（封面/数字/活动列表/活动回忆/伙伴/关键词/寄语/统一文案/活动一览）；进入时先销毁旧 Swiper 再建新；结尾按钮是静态节点，移到最后一个 slide；`data-bg` 使用页面 key。
- **第 1 页关键词**：复用 `01-cover` key（保留封面个人照片/背景），type `keyword`；显示姓名/部门/学期 + 关键词/依据 + 收尾句；姓名/部门拼接用 `filter(Boolean).join(' · ')`，部门为空不出现孤立圆点。
- **活动一览两页**：type `timeline`，key `02-timeline-1`/`03-timeline-2`，属于统一页；390×844 舞台 + 标题/正文 + SVG 平滑曲线/左右交替节点（日期+名称+照片，缺图占位），按 `timelineActivities.part` 分页；曲线画布在标题下方开始，页面底部/下一页顶部中心接续；**支持自由排版**：时间轴是 `type:'timeline'` 元素（可整块拖动/缩放），标题/正文/页脚用 `{{story...}}` 文本元素，有 layout 时默认时间轴舞台隐藏，由排版元素渲染节点/曲线。时间轴元素支持 `timeline` 样式子对象（曲线颜色/粗细、照片框宽高/圆角/描边/填充、日期/标题字号颜色、`photoAnimate` 进入动画默认关、`photoZoom` 点击放大默认开）；节点与照片框尺寸/位置按样式变化，内层 390×600 舞台等比缩放并水平居中。
- **部长寄语**：模板与默认排版显示主标题「部长寄语」、副标题「有些话想对你说」、正文与右对齐署名 `——{{ministerSignature}}`；署名为空时默认模板隐藏整行，自由排版里若元素只有 `——{{ministerSignature}}` 则替换为空、不渲染孤立破折号。
- **附加图片**：`data.extras[pageKey]` 是一组按文件名自然排序的照片；有排版的页面通过 `type:'extra'` 元素（`slot` 从 1 开始）嵌在页面内，可拖动/缩放。排版没有引用到的照片在页面底部用 `.page-extra-gallery` 兜底显示（最多 6 张），不再生成单独照片页。
- **照片展示动画**：`playPage` 调用 `playPhotoShowcase`，页面内的 `.layout-canvas .layout-image`、兜底画廊照片与开启了 `photoAnimate` 的时间轴照片框按顺序从页面中心放大到约 86% 屏宽、停留 1.5 秒后缩回原位置；动画结束后点击照片可放大到画面中央（放大图片所在绘图层整体置顶盖住文字）、再次点击缩回；时间轴照片框默认不做展示动画但可点击放大（`photoZoom` 关闭时 `pointer-events:none`，不干扰 Swiper 手势）；回缩动画结束前必须保留 `.timeline-node.is-photo-active` 与 `is-photo-layer-active`（否则 z-index 会提前掉回层底），由 `releasePhotoLayer` 在无其他放大时释放层；整页背景图不参与；`prefers-reduced-motion` 下跳过展示动画但仍绑定点击放大。
- **登录页前言与样式**：`app.js` 启动时请求 `/api/login-copy`，把 `preface` 写入 `#loginPreface`（空串隐藏），并把 `style` 应用到 `#loginScreen` 的 CSS 变量/背景图；接口失败保留默认样式与文案。预览模式不请求。

- **翻页**：Swiper 垂直、`speed: 800`、`mousewheel`、可点击分页；`slideChangeTransitionStart` 触发当前屏动画。
- **入场动画**：自实现（不用 `swiper.animate`）。元素写 `data-animate="fadeInUp"`（可加 `data-delay` / `data-duration`），进入时移除并重挂 `animate__animated animate__<效果>`，配合 `void offsetWidth` 保证重播。
- **数字滚动**：`data-count="字段名"`，`requestAnimationFrame` 从 0 滚到目标值（整数 0 位、REAL 1 位）；空值显示破折号。
- **数据填充**：`data-field="字段名"`，一律 `textContent`；寄语用 `pre-wrap` 保留换行。
- **背景图**：每页用各自背景图生成独立的模糊 `cover` 底图和清晰层；清晰层、默认版式与主题排版统一按 390×844 设计稿缩放并整体缩小 4%，清晰层四周矩形渐隐；页面 key 就是槽位名（16 页默认 `01-cover`…`16-story-finale`）；个人页查找顺序 `static/images/<bgDir 或学号>/` → `static/images/`，统一文案页只用 `static/images/` 根目录共享图，成员同名图不生效；同名格式优先级 jpg → jpeg → png → webp；有图时自动加暗层。旧 key 通过 `media.BACKGROUND_ALIASES` 回退。`static/images/`、`static/music/` 不入库。
- **背景音乐**：右上角圆形开关（播放呼吸、暂停斜杠）；登录后自动尝试播放，被自动播放策略拦下时等用户点；偏好记在 `localStorage['report.bgm']`；查找优先级 mp3 → m4a → ogg → wav，Excel 留空时找与学号同名的文件。
- **主题**：`base` 写到 `#reportScreen` 的 `--accent` / `--accent-2` / `--accent-rgb` / `--accent-2-rgb` / `--scrim-rgb` / `--scrim-alpha`；`pages` 覆盖写到对应 slide 的内联变量；`motion` 切换 `.decor-notes-off` / `.decor-sparks-off` / `.decor-ring-off`；旧 `ambient` 会映射为 sparks+ring。
- **字体**：后端解析 URL 后，前端 FontFace API 注册 `ReportDisplay` / `ReportBody`，2 秒超时静默回退系统字体；`.huge`/`.number` 用 `--font-display`，`.line`/`.sub`/`.message` 用 `--font-body`。
- **边缘与光效**：`.decor-layer` 内联 SVG 音符 + 8 颗光点；`.entry-ring` 切页光圈（`playPage` 重挂 class，有附加图片的页面不创建）；`prefers-reduced-motion` 下全部隐藏。不要给整页加会持续动画的大面积光晕层——部分预览器/合成器会在图层接缝处渲染出横向亮带，登录页没有该层可作对照。
- **自由排版**：主题的 `layout` 有某页时，渲染 390×844 设计稿（`.layout-canvas`，按视口等比缩放，背景由页面 cover 铺满），隐藏默认文字、只保留结尾页按钮行；支持文字占位符 `{{name}}`、`{{reportTerm}}`、`{{storyKicker}}` 等与图片；统一文案页也支持主题排版，默认 story 排版用 `{{storyKicker}}`/`{{storyTitle}}`/`{{storyDate}}`/`{{storyBody}}`/`{{storyFooter}}` 绑定页面 config，`extra` 槽位忽略；字体从主题字体/预设解析；无 layout 的页面走原版式。
- **预览模式**：`/index.html?preview=1&student=<学号>&themeId=<主题 id>`，先校验管理员会话，再走管理端预览接口；隐藏退出按钮，不写音乐偏好，**绝不调用 `/api/logout`**。
- 登录页不套主题；未登录或 Session 过期时自动停在登录页。

## 5. 管理面板（`/admin.html`）

管理员用 CLI 创建，密码只存 bcrypt 哈希：

```bash
printf '你的密码\n' | docker compose exec -T app node scripts/set-admin.js admin
docker compose exec -T app node scripts/set-admin.js --list
docker compose exec -T app node scripts/set-admin.js admin --delete
```

用户名限字母/数字/下划线/点/短横线（1–32 位），密码 8–64 位；改密/删号会立即注销该管理员的会话。

**功能**：成员搜索/编辑/删除；行内「主题」单独设置主题；成员行「页面」逐人勾选隐藏页；编辑弹窗与批量操作共用「页面显示」弹窗；勾选批量操作（批量编辑字段、批量媒体、批量应用主题、批量页面显示、导出所选、批量删除）；单条新增；文本批量与 Excel 导入/导出（21 列，含「部长署名」）；背景图/音乐/字体上传与指派、按成员按页上传附加图片（嵌入页面排版）；「外观」页签（基础样式 + 页面排版，排版编辑支持 Ctrl+Z 撤销 / Ctrl+Y（Ctrl+Shift+Z）重做，快照式最多 50 步，保存或切换主题后清空）；「页面」页签（页面注册表、学期（年份+春秋季）、改 key、登录页前言与样式）；「活动一览」页签（17 场活动的日期/名称/分页/排序/单张与**批量照片导入**，供第 2—3 页时间轴使用；行内显示 84px 缩略图与 `act-NN · 第 N 位`，点击缩略图打开大图预览，批量按 `act-NN`（仅 id）或纯序号（按当前 position）匹配，多格式按 jpg→jpeg→png→webp 选优，默认跳过已有照片，可勾选覆盖）。写操作都先确认；删除与批量编辑类操作带 10 秒「撤销」。

**批量媒体操作**：指派音乐（清空=回到「与学号同名」）、设置背景图目录（留空=学号目录）、把同一张图写入每名成员实际使用的图目录、删除某槽位专属图（回落共享图）；逐个成员顺序执行并显示进度。

**批量上传命名规则**：

| 文件名 / 目录 | 归属 | 落盘位置 |
|---|---|---|
| `01-cover.jpg` | 全体共享图 | `images/01-cover.jpg` |
| `2021001-01-cover.jpg` 或 `2021001_01-cover.jpg` | 该成员专属图 | `images/2021001/01-cover.jpg` |
| 文件夹内 `2021001/01-cover.jpg` | 该成员专属图 | 同上 |
| `2021001__07-memory-1__01.jpg` 或文件夹 `2021001/07-memory-1/01.jpg` | 该成员该页附加图片 | `images/extras/2021001/07-memory-1/01.jpg` |
| `2021001.mp3` | 该成员背景音乐（自动生效） | `music/2021001.mp3` |

槽位名就是页面 key；旧版 `01-opening` 等仍识别，并通过 `BACKGROUND_ALIASES` 回退显示。无法识别归属、学号不存在、超限的文件会在上传前拦下；同名默认跳过（可勾选覆盖）。批量上传不改数据库，只放文件。

**接口一览**（均在 `/api/admin`，未登录 `401 {"error":"管理员未登录"}`）：

| 方法 路径 | 作用 |
|---|---|
| `POST /login`、`POST /logout`、`GET /session` | 登录（用户名 5 次/15 分钟、IP 10 次/15 分钟）、退出（仅退面板）、查登录态 |
| `GET /meta` | 表头、页面注册表（`pages`/`pageKeys`/`memberPageKeys`/`storyPageKeys`）、学期 `reportYear`/`reportSeason`/`reportTerm`、默认入会日期 `defaultJoinDate`/`defaultJoinDateText`、登录页前言与样式、大小上限、扩展名、字体预设、`media.writable` |
| `GET /pages`、`POST /pages`、`PUT /pages/:key`、`DELETE /pages/:key` | 页面注册表列表 / 新增 / 更新（标题/类型/配置/启用）/ 删除；`POST /pages/:key/move` 调整顺序；`POST /pages/:key/rename` 安全改 key（搬迁素材/主题）；`PUT /settings` 改学期 `reportYear`/`reportSeason`/`reportTerm`、默认入会日期 `defaultJoinDate`、登录页前言或登录页样式 `loginStyle` |
| `GET/POST /timeline/activities`、`PUT/DELETE /timeline/activities/:id`、`POST /timeline/activities/:id/move`、`POST/DELETE /timeline/activities/:id/photo` | 全体活动一览数据：列表 / 新增 / 更新（日期/名称/分页）/ 删除 / 上下移动 / 上传或删除活动照片（raw 字节，5MB，jpg/jpeg/png/webp，写 `static/images/activities/<id>.<ext>`） |
| `GET /students?q=&limit=`、`GET /students/ids?q=` | 成员列表（上限 2000，响应带 `limit`/`truncated`），搜索用 `instr()`；`/students/ids` 返回全部匹配学号（上限 10000）供「全选全部」 |
| `POST /students` / `PUT /students/:id` / `DELETE /students/:id` | 新增 / 局部更新 / 删除（并清会话） |
| `POST /students/batch` | 批量编辑 `set`（部门/入会日期/志愿时长/活动次数/活动记录/两次回忆/伙伴人数/学期关键词/关键词依据/部长寄语/部长署名/背景图目录/背景音乐/隐藏页面（`hiddenPages` 数组）/主题）、`autoActivities`（按各人回忆名称生成活动记录）；最多 500 人 |
| `POST /students/batch-delete`、`POST /students/undo` | 批量删除、按一次性 token 撤销上一次改动 |
| `GET /students/:id/report?themeId=` | 预览报告与资源解析（可覆盖主题） |
| `GET/POST/DELETE /students/:id/photos?pageKey=&name=` | 成员附加图片：按页面列出 / 上传（raw 字节，5MB，可 `overwrite=1`）/ 删除；文件存 `static/images/extras/<学号>/<pageKey>/`；统一文案页只使用共享图，不接受成员附加图片 |
| `GET /themes`、`POST /themes`、`PUT /themes/:id`、`DELETE /themes/:id` | 主题列表（含使用人数）/ 新建 / 更新 / 删除（默认或被引用 → 400/409） |
| `POST /themes/:id/default`、`POST /themes/:id/duplicate`、`GET /themes/fonts` | 设默认 / 复制 / 预置字体与**上传字体库**（**必须先于 `/themes/:id` 注册**） |
| `POST /import/text/preview`、`/import/text`、`/import/xlsx/preview`、`/import/xlsx` | 文本 / Excel 预览与执行（Excel 用原始字节 + `X-File-Name`，不用 multipart） |
| `GET /export/xlsx`、`GET /export/template.xlsx`、`POST /export/xlsx` | 导出全部 / 模板 / 导出勾选（`{studentIds}`） |
| `GET /media`、`POST /media/upload`、`DELETE /media` | 媒体全景、上传（`kind=image|music|font|decor`）、删除；音乐上限 10MB，装饰图存 `static/images/decor/`；`kind=font` 仅保留旧槽位兼容 |
| `POST /media/fonts`、`DELETE /media/fonts/:id` | 上传字体库条目（raw woff/woff2，8MB，名称走 `?name=`）/ 删除；每个字体独立 id，主题可分别选用 |
| `POST /media/purge` | `{photos,music,dryRun}`：统计或清空成员照片（成员图目录 + extras）与成员音乐；共享图、decor、字体、活动总览照片不动 |
| `GET /archives`、`POST /archives`、`DELETE /archives/:key` | 学期快照列表 / 生成（body `{year,season}`）/ 删除（key 为 `<year>-<spring|fall>`） |
| `POST /archives/upload`、`DELETE /archives/upload/:token` | 流式上传归档包 → `{token, preview}`；丢弃临时包 |
| `POST /archives/restore`、`GET /archives/:key/preview`、`GET /archives/:key/download` | 按名单/照片/音乐/活动总览分别覆盖恢复、恢复前计数、下载 zip；恢复可把学期设为归档学期 |

**学期归档（快照，按年份 + 春秋季学期）**：`lib/archives.js`；包存宿主机 `./archives`（容器 `/app/archives`，`ARCHIVE_DIR`），zip 内为 `manifest.json`、`roster/students.json`（全表原始行）、`roster/students.xlsx`、`timeline/activities.json`（活动总览全表 `id,title,date_label,photo,part,position`）、`media/images/...`、`media/images/extras/...`、`media/music/...`、`media/images/activities/...`（活动照片）。只收成员数据与全局活动总览，不含共享图/decor/字体/主题/页面。恢复先解压到 `static/.restore-*`、旧文件移到 `static/.trash-*`，名单与活动表在单事务内清空重写并注销成员会话；失败从 trash 回滚。`photos` 类别必须排除 `images/activities`，`timeline` 类别即使归档 0 张照片也会清空当前活动照片目录；活动 JSON 的 `photo` 只接受纯文件名白名单，旧包（无该 JSON）禁用活动总览类别。上传 ≤2GB、解压总量 ≤6GB、单文件 ≤100MB、条目 ≤5 万；路径/符号链接/zip bomb 校验；create/restore/purge 互斥。nginx 对 `/api/admin/archives/` 放宽到 2g 并关闭请求缓冲；点路径（`.restore-*`/`.trash-*`）一律 404。

**交互约定**：成功/信息用右下角轻提示（默认 4.5 秒、带撤销 10 秒，提示本身不可点关闭，只能点小叉）；错误/校验用页面内对话框；危险操作红色确认按钮。不用原生 `confirm/alert/prompt`。

## 6. Excel / 文本导入与学年维护

```bash
docker compose exec app node scripts/import-excel.js --template     # 生成模板
docker compose exec app node scripts/import-excel.js import/x.xlsx  # 导入
```

表头：`学号、姓名、部门、入会日期、志愿时长、活动次数、活动记录、活动一名称/日期/工作、活动二名称/日期/工作、伙伴人数、学期关键词、关键词依据、部长寄语、部长署名、背景图目录、背景音乐、隐藏页面`（21 列）。入会日期认 `2024-09-01`、`2024/9/1`、`2024.9.1`、`2024年9月1日`、`20240901`、Excel 日期/序列号，留空时自动用默认入会日期；活动一/二日期同样认这些写法，且可填多个（用 `、` 分隔，展示用）；「活动记录」留空时由两条活动回忆名称自动生成；「隐藏页面」可填完整 key 或只填 key 前缀编号（`05`/`5` = `05-activities`），可用任意非 key 字符分隔，大小写与全角自动归一，留空=全部显示；写错逐行报错跳过。旧 20 列（无「部长署名」表头）缺列继承库值；旧 19 列/11 列无表头文本仍兼容；20/21 列无表头文本要求先加表头。

不再有密码列；按学号 upsert。旧 Excel 里的密码列会被忽略，旧 11 列文本仍兼容；旧表头「年度关键词」会归一化为「学期关键词」，新旧列同时存在时新列优先。

- **主题不受导入影响**：主题不进 Excel/文本字段顺序（防破坏按列粘贴），未提供时继承库里的值；「导出 → 再导入」不会清空主题。
- **缺列继承**：旧 11 列模板/文本缺少的活动/关键词等新列会沿用库里的原值；新版 21 列留空才会清空（含「部长署名」）。文本导入 11 列按旧表头映射，19 列按旧 19 列映射（隐藏页面/部长署名继承原值），20/21 列按表头映射，旧 20 列缺「部长署名」列继承；含密码列的旧 20 列文本需删除密码列。
- **覆盖式导入**：文本预览/提交带 `replace`，Excel 用 `?replace=1`；先删全表再写入，文件里任何解析/校验错误都会拒绝提交；会注销成员会话，名单部分可 10 秒撤销（`UndoBuffer` 的 `removeIds` 会先删本次新增行）。
- 背景图/音乐留空即回到默认规则（学号目录 / 同学号音频）；文件放好即生效，无需重启。
- 库内测试账号：2021001 张三、2021002 李四、2021003 王五（用姓名 + 学号登录）；投放前删除。

## 7. 部署与运维

**Compose**：`report-app`（容器内 3000，不映射端口）+ `report-nginx`（`${HTTP_PORT:-80}:80`、`${HTTPS_PORT:-443}:443`）+ 一次性 `acme` 服务（`profiles: ["acme"]`，镜像 `acme-sh:local`，只在签发/续期时用 `docker compose --profile acme run` 调用）。`app` 挂载数据卷 `sqlite_data:/app/data`、`./import`、`./static`（**读写**）、`${ARCHIVE_HOST_DIR:-./archives}:/app/archives`（归档包，独立于数据库卷）、`./backups:/app/backups`（数据库在线备份，不能放数据库卷内）；`nginx` 挂载 `./nginx`（目录）、`./static`（只读）、`./certbot/conf:/etc/letsencrypt:ro`、`./certbot/www:/var/www/certbot:ro`；`acme` 挂载 `./certbot/conf:/acme.sh`。acme.sh 镜像默认 `AUTO_UPGRADE=1` 会尝试连 GitHub 升级（本网络不稳定），compose 与 `certbot/conf/account.conf` 均已设为 0。上传文件属主是 root，宿主机原地覆盖会 EACCES，先删/`mv` 或 `sudo chown`。`app.build.network: host`（容器 bridge 无 IPv6 路由，构建期借用宿主机网络）。

**镜像**：`node:24.22.1-alpine` 多阶段构建，`npm ci --omit=dev --ignore-scripts`，运行阶段只拷贝依赖与代码。Docker Hub 直连不可达，用 `docker.m.daocloud.io` 拉取后 retag；npm 走 `registry.npmmirror.com`；better-sqlite3 自带 musl 预编译，无需编译工具链；SheetJS 用 `vendor/xlsx-0.20.3.tgz` 的 `file:` 依赖。

**nginx**（`nginx/default.conf` + `snippets/security-headers.conf`）：

- 静态托管 + `/api` 反代（`proxy_read_timeout 300s`）；**不做 SPA 回退**（`try_files ... =404`），避免把漏文件伪装成 200 HTML。入口文件（`/`、`app.js`、`style.css`）带 `Cache-Control: no-cache`，避免成员端拿旧脚本。
- `/admin`、`/admin/` → 301 `/admin.html`；面板三文件 `no-cache`。
- `/images/`、`/music/`、`/fonts/` 30 天缓存；`/fonts/` 无需 types 块（nginx 自带 woff/woff2）。**location 里写了 `add_header` 就不再继承上层，必须 include 安全头片段**。
- **HTTPS**：80 只做 `location / { return 301 https://clab.foliagepeer.cn$request_uri; }`（`/.well-known/acme-challenge/` 逃生口必须放在 location 里，server 级 return 会抢在 location 匹配前）；443 承载其余全部配置，`listen 443 ssl; http2 on;`，TLSv1.2/1.3；Let's Encrypt 已停 OCSP，不启用 stapling。证书在 `./certbot/conf/live/clab.foliagepeer.cn/`（DNS-01 签发，私钥 600 root）。
- 安全头：nosniff、X-Frame-Options、Referrer-Policy、CSP（`default-src 'self'`，`script-src 'self'`，样式允许内联）。
- `keepalive_timeout 300s`；`client_max_body_size 12m` + JSON 413（音乐 10MB 需留余量）；gzip 仅文本类，`/api` 与图片显式关闭；HSTS `max-age=15552000`（180 天，不加 includeSubDomains/preload），片段只在 443 server 引用，HTTP 响应不带 HSTS。

**常用命令**：部署/重建 `docker compose up -d --build`；看日志 `docker compose logs -f app`；改 nginx 后 `docker compose exec nginx nginx -s reload`；改前端静态文件直接刷新，无需重启；停止 `docker compose down`；备份数据库 `docker compose exec -T app node scripts/backup-db.js`（在线 backup API，默认写 `/app/backups`，保留 14 份；systemd timer `annual-report-db-backup.timer` 每天 04:07 跑 `scripts/backup-db.sh`，需 root 安装）。证书手动续期 `docker compose --profile acme run --rm -T acme --cron`（systemd timer `annual-report-cert-renew.timer` 每天 03:17 跑 `scripts/renew-cert.sh`，`deploy/` 下有 unit，需 root 安装）；`./certbot/conf` 含账户与私钥，需随备份（root 权限）。归档包与数据库备份都不在数据库卷内，需分别备份/轮转 `./archives`、`./backups`。

**目录**：`server.js`（入口）/ `db.js`（建库迁移）/ `session-store.js` / `rate-limit.js` / `lib/student-records.js`（成员规则）/ `lib/media.js`（资源解析与写入）/ `lib/themes.js`（主题）/ `lib/undo-buffer.js` / `routes/admin.js` / `scripts/*`；`static/` 含页面、`vendor/`、`images/`（不入库）、`music/`（不入库）、`fonts/presets/`（入库）与 `fonts/custom/`（不入库，随宿主机 `static/` 备份）。

**当前环境**：Debian 13，内网 `10.129.246.40`，站点 HTTPS（`https://clab.foliagepeer.cn/`，80 自动 301 到 443；证书 Let's Encrypt DNS-01 签发，续期 timer 需 root 安装）；frpc 隧道不通，暂无公网入口。

## 8. 关键实现约束（改动时勿破坏）

- **成员规则只有一处**：`lib/student-records.js` 被 CLI、文本/Excel 导入、面板增改共用，不要另写校验；导入"先异步算 bcrypt，再单事务写入"，避免阻塞事件循环。
- **主题三处同步**：`UPSERT_SQL` 列清单与 `DO UPDATE SET`、`planRecords` 的「未提供则继承」；少一处会导致导入/编辑清空主题或撤销丢主题。悬空主题引用在下次编辑时自愈为 null。
- **主题不进** `records.HEADERS`/导出列；批量赋主题走 `batch.set.theme`（空串=默认主题），可撤销；主题配置修改即时生效且不在撤销快照内。
- **路由顺序**：`GET /themes/fonts` 必须在 `/themes/:id` 之前；管理路由挂在全局 `express.json()` 之前（自带 2MB 上限）。
- **上传安全**：扩展名白名单 + 文件名白名单 + `path.resolve` 前缀断言 + 临时文件 rename；同名默认 409，`overwrite=1` 才覆盖；同基名高优先级格式会遮蔽，响应 `shadows` 指出；资源 URL 一律带 `?v=<mtime>-<size>`。
- **字体**：预设 5 款 OFL 子集字（ASCII + 常用标点 + GB2312 一级字 3755 + 界面文案，约 4200 字；生僻字逐字回退系统字体）入库，重新生成用 `scripts/subset-font-presets.py`（需 fonttools + brotli）；管理员上传的字体进入**字体库**（`static/fonts/custom/<uuid>.(woff2|woff)` + `index.json` 元数据，单文件 8MB），每个是独立条目，可分别选为标题/正文字体，删除只影响使用它的主题；`fonts/custom/` **不入库**（运行素材，随宿主机 `static/` 备份）。旧版 `'custom'` 两槽位仅保留读取兼容。
- **会话**：管理员与成员使用**独立 cookie**（`report.admin.sid` / `report.sid`），登录/退出互不影响；`/api/admin/logout` 只销毁管理会话，`/api/logout` 只销毁成员会话。预览窗口不得调用 `/api/logout`、不得写音乐偏好；非管理员带预览参数回落登录页。
- **部长署名字段**：`students.minister_signature` 的中文表头「部长署名」必须同步 `HEADERS`/`FIELD_LABELS`/`RECORD_FIELDS`/`UPSERT_SQL`/`DB_COLUMN_HEADERS`/`db.js` 补列/管理端 DTO 与表单；导入按表头列是否存在判断 provided，旧 20 列无该列继承、新 21 列空值清空；页 15 与主题排版使用 `{{ministerSignature}}`，为空时不显示。
- **TLS/证书**：443 依赖 `certbot/conf/live/clab.foliagepeer.cn/` 证书，缺证书时 nginx 启动失败——换机/重装先签发再启 443；两套 cookie 的 `secure` 默认 true，依赖 `trust proxy` 与 nginx `X-Forwarded-Proto`，本地纯 HTTP 调试用 `COOKIE_SECURE=false`；`clearCookie` 需带同样属性。
- **撤销**：`lib/undo-buffer.js` 内存快照，15 分钟 / 20 条上限，重启清空；媒体文件删除不可撤销。
- **页面注册表**：`pages` 表是唯一页面来源（`lib/pages.js`）；修订版 16 页 = 关键词开篇（`01-cover` 复用，type keyword）+ 活动一览两页（`02-timeline-1`/`03-timeline-2`，type timeline）+ 志愿时长 + 8 个 story 页 + memory/partners/message；story/timeline 都算统一页，只用共享背景，不接受成员专属图/附加图；timeline 支持自由排版，`type:'timeline'` 元素承载节点/曲线。`/meta`/`/media`/`/api/report`/主题排版页下拉都从注册表取；页面 key 就是背景槽位名，`POST /pages/:key/rename` 会同步搬迁共享图/成员图/附加图/主题 key，并改写成员 `hidden_pages`；`DELETE /pages/:key` 会清理成员隐藏引用；旧 key 通过 `media.BACKGROUND_ALIASES` 回退（成员目录旧 key 优先于共享新图，成员已有新 key 时以新 key 为准）。story 可以进入主题 layout，默认排版用 story 占位符绑定页面文案，`extra` 槽位忽略。
- **成员隐藏页面**：`lib/student-records.js` 的 `parseHiddenPages` 是唯一解析入口；`UPSERT_SQL`、`RECORD_FIELDS`、`DB_COLUMN_HEADERS` 三处必须同步，否则编辑/撤销/归档恢复会丢隐藏设置；`buildReport` 过滤后若为空回退全部启用页；至少保留一个启用页可见（管理端接口 strict 校验）。
- **照片即页面背景**：第 1 页关键词个人照片、活动回忆照片、伙伴/寄语合照都走 per-member 图片目录（`<key>.jpg`），不是 DB 字段；排版里的 image 元素只用于 `/images/decor/` 装饰图。
- **附加图片与排版关联**：存 `static/images/extras/<学号>/<pageKey>/`，不写数据库；报告按 `pages` 的启用 key 扫描。排版用 `type:'extra'` + `slot`（1 起）取第 N 张，可拖动/缩放；未引用的照片走底部兜底画廊。统一页（story/timeline）即使进入主题排版也忽略 `extra` 槽位。上传/删除走 `/students/:id/photos`，文件名即顺序；页面/成员删除不清理磁盘文件。
- **动态页面**：`app.js buildSlides` 按页面类型生成 slide；重新登录先 `swiper.destroy(true,false)` 再重建；结尾按钮是静态节点 `#endingActions`，移动到最后一个 slide，不丢事件。
- **响应约定**：`/api` 全部 `no-store`；`OPTIONS` 与方法不匹配统一 404；错误 JSON `{error}`。
- **性能**：约 400 rps，并发 25 以上延迟上升但不报错；扩容方向是多实例 + nginx，而不是改业务代码。
- **SQLite/备份**：`db.js` 启动即设 `journal_mode=WAL`、`busy_timeout=5000`、`synchronous=NORMAL`；数据库备份只走 `scripts/backup-db.js` 的在线 backup API（禁止热拷贝 `.db`），备份落宿主机 `./backups`；归档恢复前在 `archives/tmp/` 留 DB 快照（响应 `rollbackDb`），被替换文件移入 `static/.trash-*`，二者由 `cleanupStale` 24 小时回收；恢复前按所选类别解压体积 ×2 预检磁盘空间。`server.requestTimeout` 仍为全局 1 小时的取舍：归档上传可达 GB 级、Node 无按路由覆盖总超时的安全方式，靠 nginx `client_body_timeout 3600s` 与限流兜底。
- **媒体鉴权**：nginx `auth_request /api/media-auth`（`internal`，带 `X-Original-URI` 与 Cookie）保护 `/images/`（`/images/decor/` 除外）与 `/music/`；应用端自行校验两套 cookie 签名（不叠双 session 中间件）。`/images/decor/`、`/fonts/` 公开；管理员会话放行全部；成员只放行 `images/<学号或 bg_dir>/`、`images/extras/<学号或 bg_dir>/`、`music/<学号或 bg_dir 或 bg_music>`，`images/` 根目录共享图与 `images/activities/` 对所有已登录成员开放；其余 403，未登录 401。媒体响应 `Cache-Control: private`，鉴权端点 `no-store`。
- **管理端 Origin**：`createAdminRouter` 最前面的中间件对所有非 GET/HEAD/OPTIONS 校验 `Origin`（缺失回退 `Referer`）必须等于 `ALLOWED_ORIGIN` 或 `req.protocol://req.get('host')`，否则 403；浏览器同源 fetch 均带 Origin，脚本调用需显式带头。
- **会话绝对过期**：`sessions.created_at` + `idx_sessions_expire`；管理员 12h、成员 7d 绝对上限，`touch` 只延长滑动窗口且 `MIN(now+maxAge, created_at+absolute)`；老会话 `created_at` 为 NULL 时首次访问回填。滚动续期不能突破绝对上限。
- **进程异常**：`server.js` 对 `unhandledRejection`/`uncaughtException` 记录后 `exit(1)`（靠 `restart: unless-stopped` 拉起）；归档上传路由必须同时监听 `req 'error'` 与 `aborted`，并用 `Content-Length` 预检 413，缺任一都会因未处理事件打崩进程。`/api/health` 只返回 `{ok,time}`，不泄露环境。

## 9. 验证清单

- 旧库启动：补列、`themes`/16 页 `pages`/`settings` seed、旧 8 页 key/素材/主题排版迁移；旧主题不报 400。
- 接口：`POST /api/login` 需姓名+学号，旧密码字段返回 400，`/api/password` 为 404；`/api/report` 含 pages/新字段/backgrounds/music/theme，并按成员 `hidden_pages` 过滤且返回 `hiddenPageKeys`；页面注册表 CRUD/排序/启停/学期（年份+春秋季）/改 key（同步成员隐藏引用）；主题 CRUD、默认/复制、删除保护（`base.text` 字体颜色归一化/校验/应用）；`/themes/fonts` 不被 `:id` 吞；字体库上传（命名、woff magic、8MB、删除后使用它的主题回退）；音乐 10MB；请求体 >12MB 413。
- 成员隐藏页：单条/批量设置与撤销；全部隐藏启用页被拒绝；报告隐藏个人页/统一页后页数与附加图正确；删除页面清理引用、改 key 同步引用；旧 19/11 列导入保留原值、20 列表头映射、隐藏全页行报错；归档恢复保留设置。
- 登录页样式：保存/清除背景图、颜色、登录页字体与输入框字体；公开接口返回 style；登录页刷新后生效；非法颜色、字体或背景图路径被拒绝。
- 主题退出按钮：底色/边框/文字颜色保存后作用于最后一页「退出登录」。
- 默认入会日期：老库启动从 02-story-start 日期初始化；页面页签保存/清空；02 页按成员实际入会日期显示、缺省回退默认日期并同步替换正文旧日期；Excel/文本入会日期留空回填；非法日期被拒绝。
- 数据链路：赋主题 → 编辑 → 文本导入（21 列/旧 20 列/旧 19 列/旧 11 列）→ Excel 导入 → 删除后撤销，主题与新字段不丢；导出再导入不丢；缺列继承生效。
- 成员端：姓名+学号登录/退出；16 页动态渲染/翻页/动画/数字滚动；第 1 页关键词开篇（照片背景+姓名/部门/学期/关键词）；第 2—3 页时间轴 9/8 节点、日期/名称/照片占位、曲线跨页；第 4 页志愿时长；第 15 页部长寄语与署名（空署名隐藏）；隐藏活动回忆页后 15 页且标题仍为「活动回忆」；照片背景与暗层；音乐开关；页面注册表顺序/启停；附加图片按页插入且顺序正确；最后一个 slide 的按钮；主题颜色/字体/排版；`prefers-reduced-motion` 降级；预览模式无退出。
- 活动一览：后台增删改/分页/排序/单张上传/批量导入后成员端刷新；`act-02` 不存在时 `act-02.jpg` 必须未匹配、不回落 position，纯序号按 position；同活动多格式选优；timeline 页出现在排版页下拉，timeline 元素可整块拖动/缩放并调样式（曲线/照片框/日期标题/动画/放大），成员端有 layout 时使用；关闭放大不拦截指针；成员专属图/附加图接口拒绝 timeline；每页建议 ≤10 场。
- 部长署名：成员编辑/批量设置；导出 21 列再导入保留；旧 20 列缺列继承、新 21 列空值清空；页 15 与主题排版 `{{ministerSignature}}` 一致。
- HTTPS：80 全站 301 到 `https://clab.foliagepeer.cn`（IP/异 Host 也收敛）；证书链可信、HSTS 仅 HTTPS 下发；成员/管理员登录 cookie 带 `Secure`；`acme --cron` 与续期 timer 正常。
- 页面排版：8 类个人页 + 统一文案页 + 活动一览（timeline 元素）默认模板、拖动/缩放/属性/加文字/加图片/恢复默认/保存；story 占位符；结尾按钮保留。
- 管理端：页面注册表、批量操作与撤销、批量媒体、登录页样式、按文件名归属、外观编辑与真实预览（timeline 元素真实渲染）、活动行缩略图与大图预览、提示/对话框样式。
- 归档：生成 → 下载 → 上传预览 → 四类全选/单选恢复（名单/照片/音乐/活动总览互不影响）→ 报告正常；只恢复照片时 `images/activities` 不变；活动总览 0 张照片也清空当前活动照片目录；活动 `photo` 含路径/`..` 被拒；旧包禁用活动总览且预览照片数排除 `images/activities`；损坏包/路径穿越/符号链接/超限被拒；同年覆盖确认；删除快照；`./archives` 落盘且不进数据库卷。
- 覆盖入口：Excel/文本 `replace` 预览删除数、错误行拒绝、撤销还原；批量上传前清空成员照片/音乐，共享图与 decor 保留；并发第二次归档/恢复 409。
- 数据安全：临时库验证 WAL + 在线备份可打开且行数一致（students/pages/themes/settings/admins/timeline_activities）；成员列表 >2000 时横幅与「全选全部」覆盖全部匹配项；归档恢复保留 DB 快照与 trash 24h、空间不足 409 且无写入。
- 鉴权：匿名访问成员图/活动图/音乐 401，decor/字体 200；成员登录后自己的图/共享图/活动图/音乐 200、他人 extras 403；管理员 cookie 可读全部；管理端写请求异源 403、同源/Referer 200；同学号失败计数不被成功登录清空；管理员 13h 会话失效、成员 6d 会话有效；锁文件版本 0 漏洞。
- 移动端手测：iPhone/Android 字体加载无跳动、自动播放被拦、动画帧率正常。

## 10. 页面排版

主题 config 增加 `layout: { [pageKey]: { elements: [...] } }`，元素坐标与字号按 **390×844 设计稿像素**，渲染时按视口等比缩放、背景由页面 cover 铺满。

- **text**：`{ id, type:'text', x, y, w, text, unit, font, size, weight, color, align, lineHeight, opacity, z }`
  - `font`：`null`（系统）/ `'display'` / `'body'`（跟随主题字体）/ 预置字体 id / 上传字体 id
  - 占位符：`{{name}}`、`{{department}}`、`{{joinDays}}`、`{{volunteerHours}}`、`{{activityCount}}`、`{{activities}}`、`{{activity1Name}}`、`{{activity1Date}}`、`{{activity1Work}}`、`{{activity2Name}}`、`{{activity2Date}}`、`{{activity2Work}}`、`{{partnerCount}}`、`{{partnerLine}}`、`{{partnerCaption}}`、`{{keyword}}`、`{{keywordReason}}`、`{{reportYear}}`、`{{reportTerm}}`、`{{joinDate}}`、`{{defaultJoinDate}}`、`{{message}}`、`{{ministerSignature}}`、`{{storyKicker}}`、`{{storyTitle}}`、`{{storyDate}}`、`{{storyBody}}`、`{{storyFooter}}`；文字只有 `{{activities}}` 时按默认版式渲染成活动胶囊
- **image**：`{ id, type:'image', x, y, w, h, src, fit, radius, opacity, z }`，`src` 只允许 `/images/decor/<安全文件名>`
- **extra**：`{ id, type:'extra', x, y, w, h, slot, fit, radius, opacity, z }`，`slot` 1–12，取该成员在该页附加图片的第 N 张；成员没有这张时不渲染。编辑器「补齐图片槽位」按类型补默认数量（回忆 2，放在居中工作下方；伙伴 1，放在伙伴文案下方），未引用的照片底部兜底展示
- **timeline**：`{ id, type:'timeline', x, y, w, h, opacity, z, timeline:{curveColor,curveWidth,photoW,photoH,photoRadius,photoBorderWidth,photoBorderColor,photoFit,dateSize,dateColor,nameSize,nameColor,photoAnimate,photoZoom} }`，渲染当前活动一览页分页的节点与曲线；默认 `x0 y180 w390 h600`，可整块拖动/缩放；样式默认 `photoW/H 54`、圆角 12、描边 1px、`cover`、动画关、放大开，颜色留空跟随主题；内层 390×600 舞台等比缩放（`min(w/390,h/600)`）并水平居中；只有活动一览页默认模板包含它，成员端有 layout 时默认时间轴舞台隐藏
- 校验（`lib/themes.js`）：每页 ≤40 个元素、文字 ≤2000 字，坐标/尺寸/字号/颜色/字重/层级均有范围；未知字段剔除，非法值 400。
- 编辑：外观页「页面排版」模式，画布 390×844 等比缩放；按页面 type/config 分派默认模板（封面/数字/活动列表/回忆/伙伴/关键词/寄语/活动一览）；**活动一览页支持排版，时间轴为可整块拖动/缩放的 timeline 元素，并在画布中按当前样式真实渲染曲线、节点、日期/名称与照片**（优先预览成员数据，否则加载 `/timeline/activities`；无图/0 场显示占位）；拖动移动、右下角手柄调宽（图片/图片槽位/时间轴可调高）；右侧分「元素」「属性」两个页签（选中元素自动切到属性，可返回元素列表）；属性面板可直接输入 X/Y/宽/高，并改文字/单位/字体/字号/字重/颜色/对齐/透明度/层级，或图片槽位的序号/填充/高度/圆角；选中 timeline 时显示专用面板（曲线颜色/粗细、照片框宽高/圆角/描边/填充、日期/标题字号颜色、进入动画/点击放大）；进入排版页时默认按现有版式生成可编辑元素，「补齐图片槽位」补默认数量，「恢复默认排版」把该页重置为默认模板。
- 装饰图：`POST /media/upload?kind=decor`，存 `static/images/decor/`，5MB；编辑器上传后插入元素。
- 渲染：有 layout 的页面隐藏 `.page-inner` 默认文字、只保留结尾页按钮行，`renderLayout` 生成 `.layout-canvas` 并解析 `extra` 照片；无 layout 的页面走原版式，附加图片在底部 `.page-extra-gallery` 兜底。`playPage` 重播布局入场动画；`prefers-reduced-motion` 下关闭。
- 约束：排版属于主题，随「应用主题」分配；修改即时生效且不可撤销；结尾页按钮固定底部；不同手机比例按设计稿等比缩放，上下/左右可能有背景留白。
- 修订版：第 1 页 keyword 默认排版含 `{{name}} · {{department}}`/`{{reportTerm}}`/关键词/依据/收尾句；第 15 页 message 默认排版含「部长寄语/有些话想对你说/正文/——{{ministerSignature}}」；活动一览页支持排版，默认排版含 `{{storyKicker}}`/`{{storyTitle}}`/`{{storyBody}}`/`{{storyFooter}}` 文本与整块 `timeline` 元素（节点/曲线由活动一览数据生成）。
