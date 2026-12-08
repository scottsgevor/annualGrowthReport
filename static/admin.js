const API = '/api/admin';

const state = {
  meta: null,
  students: [],
  studentTotal: 0,
  studentsTruncated: false,
  keyword: '',
  selected: new Set(),
  media: null,
  mediaExtras: null,
  mediaStudentId: '',
  bgSets: null,
  bgSetPlan: [],
  preview: { source: null, text: '', file: null },
  reportPreview: null,
  editing: null,
  themes: [],
  themeFonts: null,
  themeEditingId: '',
  themeDraft: null,
  archives: [],
  restore: null,
  previewStudentId: '',
  themeAssignStudentId: '',
  themeMode: 'style',
  layoutPageKey: '',
  layoutSelectedId: '',
  layoutPreviewData: null,
  layoutPreviewFor: '',
  layoutScale: 1,
  pages: [],
  reportYear: '',
  reportSeason: '',
  reportTerm: '',
  defaultJoinDate: '',
  defaultJoinDateText: '',
  loginStyle: null,
  editingPageKey: null,
  editorHidden: new Set(),
  pageDialog: null,
};

const $ = (selector, root = document) => root.querySelector(selector);

function memberPageKeyList() {
  const meta = state.meta || {};
  if (Array.isArray(meta.memberPageKeys) && meta.memberPageKeys.length > 0) return meta.memberPageKeys;
  return (meta.pages || []).filter(page => page.enabled && page.type !== 'story').map(page => page.key);
}

function storyPageKeyList() {
  const meta = state.meta || {};
  if (Array.isArray(meta.storyPageKeys) && meta.storyPageKeys.length > 0) return meta.storyPageKeys;
  return (meta.pages || []).filter(page => page.enabled && page.type === 'story').map(page => page.key);
}

function visibilityPages() {
  return ((state.meta && state.meta.pages) || []).slice().sort((a, b) => a.position - b.position);
}

function orderedHiddenKeys(keys) {
  const wanted = new Set(keys || []);
  return visibilityPages().map(page => page.key).filter(key => wanted.has(key));
}

function hiddenPagesLabel(keys) {
  const list = orderedHiddenKeys(keys);
  return list.length === 0 ? '全部显示' : `隐藏 ${list.length} 页：${list.join('、')}`;
}

function joinDateText(value) {
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return matched ? `${matched[1]}年${Number(matched[2])}月${Number(matched[3])}日` : '';
}

function spaceDigitChinese(value) {
  return String(value ?? '')
    .replace(/(\d)(?=[\u4e00-\u9fff])/g, '$1 ')
    .replace(/([\u4e00-\u9fff])(?=\d)/g, '$1 ');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text); // 一律 textContent，避免 XSS
  return node;
}

function button(label, className, onClick) {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

// 复用中的 keep-alive 连接被服务端关闭时，请求会直接抛 TypeError（Failed to fetch），
// 且不会到达服务器日志；这类网络层失败自动重试一次
async function fetchWithRetry(url, init) {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    await new Promise(resolve => setTimeout(resolve, 300));
    try {
      return await fetch(url, init);
    } catch {
      throw new Error('网络连接失败，请重试；若反复失败，请切换网络或换一个浏览器打开');
    }
  }
}

/* ---------- 统一对话框（替代原生 confirm / alert / prompt） ---------- */

let dialogResolve = null;
let dialogKind = 'confirm';

function showDialog(kind, message, options = {}) {
  const { title, confirmText = '确定', cancelText = '取消', danger = false, value = '' } = options;
  return new Promise((resolve) => {
    dialogResolve = resolve;
    dialogKind = kind;

    $('#dialogTitle').textContent = title || (kind === 'confirm' ? '确认操作' : '提示');
    $('#dialogMessage').textContent = message;
    $('#dialogConfirm').textContent = confirmText;
    $('#dialogConfirm').className = danger ? 'danger' : 'primary';

    const cancel = $('#dialogCancel');
    cancel.textContent = cancelText;
    cancel.hidden = kind === 'alert'; // 纯提示只留一个按钮

    const input = $('#dialogInput');
    input.hidden = kind !== 'prompt';
    input.value = value;

    $('#dialogOverlay').hidden = false;
    if (kind === 'prompt') setTimeout(() => input.focus(), 30);
  });
}

function settleDialog(confirmed) {
  const resolve = dialogResolve;
  const kind = dialogKind;
  dialogResolve = null;
  $('#dialogOverlay').hidden = true;
  if (!resolve) return;
  if (kind === 'confirm') resolve(confirmed);
  else if (kind === 'prompt') resolve(confirmed ? $('#dialogInput').value : null);
  else resolve(undefined);
}

const confirmDialog = (message, options) => showDialog('confirm', message, options);
const alertDialog = (message, options) => showDialog('alert', message, options);
const promptDialog = (message, value) => showDialog('prompt', message, { value });

$('#dialogConfirm').addEventListener('click', () => settleDialog(true));
$('#dialogCancel').addEventListener('click', () => settleDialog(false));
$('#dialogOverlay').addEventListener('click', (event) => {
  if (event.target === $('#dialogOverlay')) settleDialog(false); // 点空白处等于取消
});
$('#dialogInput').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    settleDialog(true);
  }
});

let photoLightboxReturnFocus = null;

function openPhotoLightbox(url, caption = '') {
  if (!url) return;
  const overlay = $('#photoLightbox');
  const img = $('#photoLightboxImg');
  const text = $('#photoLightboxCaption');
  if (!overlay || !img || !text) return;
  photoLightboxReturnFocus = document.activeElement;
  img.classList.remove('is-broken');
  img.alt = caption;
  img.onerror = () => {
    img.classList.add('is-broken');
    text.textContent = '照片加载失败';
  };
  img.src = url;
  text.textContent = caption;
  overlay.hidden = false;
  document.body.classList.add('photo-lightbox-open');
}

function closePhotoLightbox() {
  const overlay = $('#photoLightbox');
  if (!overlay || overlay.hidden) return;
  const img = $('#photoLightboxImg');
  overlay.hidden = true;
  document.body.classList.remove('photo-lightbox-open');
  if (img) {
    img.removeAttribute('src');
    img.classList.remove('is-broken');
    img.onerror = null;
  }
  if (photoLightboxReturnFocus && typeof photoLightboxReturnFocus.focus === 'function') {
    photoLightboxReturnFocus.focus();
  }
  photoLightboxReturnFocus = null;
}

$('#photoLightbox').addEventListener('click', closePhotoLightbox);

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!$('#photoLightbox').hidden) {
    event.preventDefault();
    closePhotoLightbox();
    return;
  }
  if (!$('#dialogOverlay').hidden) settleDialog(false);
});

/* ---------- 轻提示：成功/信息类反馈，右下角自动消失（错误与确认仍走对话框） ---------- */

function toast(message, options = {}) {
  const { type = 'ok', duration = 4500, action = null } = options;
  const box = $('#toastBox');
  const node = el('div', `toast ${type}`);
  node.append(el('span', 'toast-text', message));

  const dismiss = () => {
    node.classList.remove('is-visible');
    setTimeout(() => node.remove(), 220);
  };
  let timer = null;

  // 撤销按钮：跟在文字右侧同一行，别掉到下面去
  if (action) {
    const actionButton = el('button', 'toast-action', action.label);
    actionButton.type = 'button';
    actionButton.addEventListener('click', () => {
      clearTimeout(timer);
      dismiss();
      action.onClick();
    });
    node.append(actionButton);
  }

  // 关闭用小叉，整条提示本身不响应点击（避免误触把撤销按钮一起关掉）
  const closeButton = el('button', 'toast-close', '×');
  closeButton.type = 'button';
  closeButton.setAttribute('aria-label', '关闭提示');
  closeButton.addEventListener('click', () => {
    clearTimeout(timer);
    dismiss();
  });
  node.append(closeButton);

  box.append(node);
  requestAnimationFrame(() => node.classList.add('is-visible'));

  timer = setTimeout(dismiss, duration);
  return node;
}

// 带「撤销」按钮的轻提示参数：撤销窗口比普通提示长一些
function undoToast(undo) {
  if (!undo) return { duration: 6000 };
  return {
    duration: 10000,
    action: { label: '撤销', onClick: () => runUndo(undo.token) },
  };
}

async function runUndo(token) {
  try {
    const result = await request('/students/undo', { method: 'POST', body: { token } });
    const extra = result.overwrittenCount > 0 ? `；覆盖了 ${result.overwrittenCount} 人自上次操作后的新改动` : '';
    toast(`已还原 ${result.restored} 位成员（${result.label}）${extra}`);
    await loadStudents();
    await loadMedia();
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

async function request(path, options = {}) {
  const { method = 'GET', body, raw = false, headers = {} } = options;
  const response = await fetchWithRetry(`${API}${path}`, {
    method,
    credentials: 'include',
    headers: raw ? headers : (body ? { 'Content-Type': 'application/json' } : undefined),
    body: raw ? body : (body ? JSON.stringify(body) : undefined),
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    // 非 JSON 响应（例如 nginx 的 413/502 页面）走下面的统一报错
  }

  if (!response.ok) {
    const error = new Error((data && data.error) || `请求失败（${response.status}）`);
    error.status = response.status;
    throw error;
  }
  return data;
}

/* ---------- 登录 ---------- */

function showLogin(message) {
  $('#panel').hidden = true;
  $('#loginScreen').hidden = false;
  $('#loginBtn').disabled = false;
  $('#loginBtn').textContent = '登录';
  $('#adminPassword').value = '';
  const box = $('#loginError');
  box.textContent = message || '';
  box.hidden = !message;
}

async function enterPanel() {
  $('#loginScreen').hidden = true;
  $('#panel').hidden = false;
  if (!state.meta) {
    state.meta = await request('/meta');
    state.pages = state.meta.pages || [];
    state.reportYear = state.meta.reportYear || '';
    state.reportTerm = state.meta.reportTerm || '';
    state.reportSeason = state.meta.reportSeason || 'fall';
    state.defaultJoinDate = state.meta.defaultJoinDate || '';
    state.defaultJoinDateText = state.meta.defaultJoinDateText || '';
    if (!state.meta.pageKeys.includes(state.layoutPageKey)) state.layoutPageKey = state.meta.pageKeys[0] || '';
    $('#reportYearInput').value = state.reportYear;
    $('#reportSeason').value = state.reportSeason;
    $('#defaultJoinDateInput').value = state.defaultJoinDate;
    $('#archiveYear').value = state.reportYear || new Date().getFullYear();
    $('#archiveSeason').value = state.reportSeason;
    $('#loginPrefaceInput').value = (state.meta.loginCopy && state.meta.loginCopy.preface) || '';
    state.loginStyle = (state.meta.loginCopy && state.meta.loginCopy.style) || { ...DEFAULT_LOGIN_STYLE };
    renderLoginStyleForm();
    state.loaderStyle = state.meta.loaderStyle || { ...DEFAULT_LOADER_STYLE };
    renderLoaderStyleForm();
    $('#headerHint').textContent = (state.meta.headers || []).join('、');
    const memberKeys = memberPageKeyList();
    const storyKeys = storyPageKeyList();
    $('#batchKeys').textContent = `成员页：${memberKeys.join('、')}${storyKeys.length ? `；统一页（仅默认套/共享）：${storyKeys.join('、')}` : ''}`;
    const banner = $('#warnBanner');
    const themeReady = Boolean(state.meta.features && state.meta.features.theme && state.meta.extensions && state.meta.extensions.font);
    if (!state.meta.extensions) {
      // 典型场景：静态文件更新了但后端镜像没重建，字段对不上
      banner.textContent = '前后端版本不一致（/meta 缺少 extensions 字段），媒体区无法使用。请在项目目录执行 docker compose up -d --build 后刷新本页。';
      banner.hidden = false;
    } else if (!themeReady) {
      banner.textContent = '前后端版本不一致（/meta 缺少 theme/font 字段），外观与字体功能无法使用。请执行 docker compose up -d --build 后刷新本页。';
      banner.hidden = false;
    } else if (!state.meta.media.writable) {
      banner.textContent = '容器对静态资源目录没有写权限，上传会失败。请检查 docker-compose.yml 里 app 服务的 ./static 挂载是否已去掉 :ro，并执行 docker compose up -d。';
      banner.hidden = false;
    }
  }
  await loadStudents();
  await loadMedia();
  await loadExtras();
  renderPages();
  if (state.meta.features && state.meta.features.theme) {
    try {
      await loadThemes();
      await loadThemeFonts();
    } catch (error) {
      showError(error);
    }
  }
}

$('#loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const username = $('#username').value.trim();
  const password = $('#adminPassword').value;
  if (!username || !password) return showLogin('请填写用户名和密码');

  $('#loginBtn').disabled = true;
  $('#loginBtn').textContent = '登录中…';
  try {
    await request('/login', { method: 'POST', body: { username, password } });
    const session = await request('/session');
    $('#whoami').textContent = `已登录：${session.username}`;
    await enterPanel();
  } catch (error) {
    showLogin(error.message);
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  try {
    await request('/logout', { method: 'POST' });
  } catch {
    // 退出失败也回到登录页
  }
  showLogin('已退出登录');
});

/* ---------- 标签页 ---------- */

function selectTab(name) {
  for (const tab of document.querySelectorAll('.tabs .tab')) {
    tab.classList.toggle('is-active', tab.dataset.tab === name);
  }
  for (const panel of document.querySelectorAll('.tab-panel')) {
    panel.hidden = panel.id !== `tab-${name}`;
  }
  if (name === 'theme' && state.meta && state.meta.features && state.meta.features.theme && state.themes.length === 0) {
    loadThemes().then(loadThemeFonts).catch(showError);
  }
  if (name === 'pages') renderPages();
  if (name === 'timeline') loadTimelineActivities().catch(showError);
  if (name === 'archives') loadArchives().catch(showError);
  if (name === 'theme' && state.themeMode === 'layout') {
    requestAnimationFrame(() => {
      if (isLayoutMode()) applyEditorScale();
    });
  }
}

// 只绑定顶部主导航；排版里的「元素/属性」子页签不使用 data-tab
for (const tab of document.querySelectorAll('.tabs .tab')) {
  tab.addEventListener('click', () => selectTab(tab.dataset.tab));
}

/* ---------- 成员列表 ---------- */

async function loadStudents() {
  const query = state.keyword ? `?q=${encodeURIComponent(state.keyword)}` : '';
  const data = await request(`/students${query}`);
  state.students = data.items;
  state.studentTotal = data.total;
  state.studentsTruncated = Boolean(data.truncated);
  $('#studentCount').textContent = state.keyword
    ? `匹配 ${data.total} 人（显示 ${data.items.length} 人）`
    : `共 ${data.total} 人`;
  const banner = $('#studentLimitBanner');
  banner.hidden = !state.studentsTruncated;
  if (state.studentsTruncated) {
    $('#studentLimitText').textContent = `仅显示前 ${data.items.length} 人，共 ${data.total} 人`;
    $('#selectAllMatchingBtn').textContent = `全选全部 ${data.total} 人`;
  }
  renderStudents();
  renderPreviewStudentSelect();
  if (isLayoutMode()) loadLayoutPreview();
}

function renderStudents() {
  const list = $('#studentList');
  list.textContent = '';
  if (state.students.length === 0) {
    list.append(el('p', 'muted', '没有匹配的成员'));
    updateSelectionUi();
    return;
  }

  for (const item of state.students) {
    const card = el('div', 'row');

    const checkbox = el('input');
    checkbox.type = 'checkbox';
    checkbox.checked = state.selected.has(item.studentId);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) state.selected.add(item.studentId);
      else state.selected.delete(item.studentId);
      updateSelectionUi();
    });

    const main = el('div', 'row-main');
    main.append(el('strong', null, `${item.name}（${item.studentId}）`));
    const facts = [
      item.department || '未填部门',
      `入会 ${item.joinDate || '未填'}（${item.joinDays ?? '-'} 天）`,
      `志愿 ${item.volunteerHours ?? '-'} 小时`,
      `活动 ${item.activityCount ?? '-'} 次`,
    ];
    main.append(el('span', 'muted', facts.join(' · ')));

    const tags = el('div', 'tags');
    if (item.bgDir) tags.append(el('span', 'tag', `专属图目录：${item.bgDir}`));
    if (item.bgMusic) tags.append(el('span', 'tag', `音乐：${item.bgMusic}`));
    if (item.theme) {
      const theme = themeById(item.theme);
      tags.append(el('span', 'tag', `主题：${theme ? theme.name : item.theme}`));
    }
    if (Array.isArray(item.hiddenPages) && item.hiddenPages.length > 0) {
      const tag = el('button', 'tag tag-button', `隐藏 ${item.hiddenPages.length} 页`);
      tag.type = 'button';
      tag.addEventListener('click', () => openPagesDialog('single', { item }));
      tags.append(tag);
    }
    if (tags.childElementCount > 0) main.append(tags);

    const head = el('div', 'row-head');
    head.append(checkbox, main);
    card.append(head);

    const actions = el('div', 'row-actions');
    actions.append(button('编辑', 'ghost', () => openEditor(item)));
    actions.append(button('页面', 'ghost', () => openPagesDialog('single', { item })));
    actions.append(button('媒体', 'ghost', () => {
      selectTab('media');
      $('#mediaStudent').value = item.studentId;
      state.mediaStudentId = item.studentId;
      renderMedia();
    }));
    actions.append(button('主题', 'ghost', () => openThemeAssign(item)));
    actions.append(button('预览', 'ghost', () => previewReport(item)));
    actions.append(button('删除', 'danger', () => removeStudent(item)));
    card.append(actions);
    list.append(card);
  }

  updateSelectionUi();
}

/* ---------- 勾选与批量操作 ---------- */

function updateSelectionUi() {
  const count = state.selected.size;
  $('#batchBar').hidden = count === 0;
  $('#batchCount').textContent = `已选 ${count} 人`;

  const visibleIds = state.students.map(item => item.studentId);
  const allSelected = visibleIds.length > 0 && visibleIds.every(id => state.selected.has(id));
  const selectAll = $('#selectAll');
  if (count > visibleIds.length) {
    // 选中的比当前列表还多（全选全部/筛选后保留的旧选择），不能再显示为「全选」
    selectAll.checked = false;
    selectAll.indeterminate = true;
  } else {
    selectAll.checked = allSelected;
    selectAll.indeterminate = !allSelected && visibleIds.some(id => state.selected.has(id));
  }
}

function clearSelection() {
  state.selected.clear();
  renderStudents(); // 重新渲染即可同步每行的勾选状态
}

$('#selectAll').addEventListener('change', (event) => {
  for (const item of state.students) {
    if (event.target.checked) state.selected.add(item.studentId);
    else state.selected.delete(item.studentId);
  }
  renderStudents();
});

// 列表只渲染前 2000 人时，用这个按钮把全部匹配项加入选择（批量操作覆盖全部人）
$('#selectAllMatchingBtn').addEventListener('click', async () => {
  const button = $('#selectAllMatchingBtn');
  button.disabled = true;
  try {
    const query = state.keyword ? `?q=${encodeURIComponent(state.keyword)}` : '';
    const data = await request(`/students/ids${query}`);
    state.selected = new Set(data.ids);
    renderStudents();
    toast(`已选择全部 ${data.total} 人`);
  } catch (error) {
    showError(error);
  } finally {
    button.disabled = false;
  }
});

$('#batchClearBtn').addEventListener('click', clearSelection);

// 只导出勾选的成员：Post 一份 id 列表，拿回 xlsx 二进制再触发下载
$('#batchExportBtn').addEventListener('click', async () => {
  const ids = Array.from(state.selected);
  if (ids.length === 0) return;

  const button = $('#batchExportBtn');
  button.disabled = true;
  try {
    const response = await fetchWithRetry(`${API}/export/xlsx`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentIds: ids }),
    });

    if (!response.ok) {
      let data = null;
      try {
        data = await response.json();
      } catch {
        // 非 JSON（比如 nginx 的错误页）走下面的兜底文案
      }
      const error = new Error((data && data.error) || `导出失败（${response.status}）`);
      error.status = response.status;
      throw error;
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = el('a');
    link.href = url;
    link.download = `成员名单-所选${ids.length}人.xlsx`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`已导出 ${ids.length} 位成员`);
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  } finally {
    button.disabled = false;
  }
});

function showBatchMessage(text) {
  const message = $('#batchMessage');
  message.textContent = text;
  message.hidden = false;
}

$('#batchEditBtn').addEventListener('click', () => {
  if (state.selected.size === 0) return;
  const message = $('#batchMessage');
  message.hidden = true;
  $('#batchSummary').textContent = `将编辑已勾选的 ${state.selected.size} 位成员`;
  $('#batchValue').value = '';
  syncBatchValueInput();
  $('#batchOverlay').hidden = false;
});

$('#batchCancel').addEventListener('click', () => { $('#batchOverlay').hidden = true; });

// 入会日期给出示例格式，活动日期为自由文本，其它字段说明「留空=清空」
function syncBatchValueInput() {
  const field = $('#batchField').value;
  const isJoinDate = field === 'joinDate';
  const isActivityDate = field === 'activity1Date' || field === 'activity2Date';
  const isActivityName = field === 'activity1Name' || field === 'activity2Name';
  const isActivities = field === 'activities';
  $('#batchValue').placeholder = isJoinDate
    ? '2024-09-01'
    : isActivityDate
      ? '自由填写，如 2026-10、10月-11月'
      : isActivityName
        ? '可用 {{\\n}} 在指定位置换行'
        : isActivities ? '留空 = 按每人自己的活动回忆生成' : '留空表示清空该字段';
  $('#batchFieldHint').hidden = !isActivities;
  $('#batchAutoActivitiesRow').hidden = !isActivities;
  if (isActivities) {
    $('#batchFieldHint').textContent = '留空时按每位成员自己的两条活动回忆名称生成；也可以直接点下面的按钮立即生成。';
  }
}

$('#batchField').addEventListener('change', syncBatchValueInput);

$('#batchAutoActivitiesBtn').addEventListener('click', async () => {
  const ids = Array.from(state.selected);
  if (ids.length === 0) return showBatchMessage('没有勾选成员');
  if (!await confirmDialog('将按每位成员自己的两条活动回忆名称生成活动记录；没有活动回忆名称的成员会跳过。10 秒内可在提示里撤销。', { title: '自动生成活动记录' })) return;

  const button = $('#batchAutoActivitiesBtn');
  button.disabled = true;
  try {
    const result = await request('/students/batch', { method: 'POST', body: { studentIds: ids, autoActivities: true } });
    $('#batchOverlay').hidden = true;
    clearSelection();
    await loadStudents();
    toast(`已为 ${result.updated} 位成员生成活动记录`
      + (result.skipped.length ? `，跳过 ${result.skipped.length} 位（没有活动回忆名称）` : ''), undoToast(result.undo));
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showBatchMessage(error.message);
  } finally {
    button.disabled = false;
  }
});

const BATCH_NUMERIC_FIELDS = new Set(['volunteerHours', 'activityCount', 'partnerCount']);

$('#batchForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const ids = Array.from(state.selected);
  if (ids.length === 0) return showBatchMessage('没有勾选成员');

  const field = $('#batchField').value;
  const raw = $('#batchValue').value;
  let value = raw;
  if (BATCH_NUMERIC_FIELDS.has(field)) {
    value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && !Number.isFinite(value)) return showBatchMessage('这个字段需要填数字');
  }

  const label = $('#batchField').selectedOptions[0].textContent;
  const shown = String(raw).trim() || '（清空）';
  if (!await confirmDialog(`确定把 ${ids.length} 位成员的「${label}」改成「${shown}」吗？（改错的话，10 秒内可在屏幕下方的提示里点「撤销」还原）`, { title: '批量编辑' })) return;

  const submit = $('#batchForm button[type="submit"]');
  submit.disabled = true;
  try {
    const result = await request('/students/batch', { method: 'POST', body: { studentIds: ids, set: { [field]: value } } });
    $('#batchOverlay').hidden = true;
    clearSelection();
    await loadStudents();
    await loadMedia();
    toast(`已更新 ${result.updated} 位成员`
      + (result.unchanged ? `，${result.unchanged} 位无变化` : '')
      + (result.skipped.length ? `，跳过 ${result.skipped.length} 位` : ''), undoToast(result.undo));
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showBatchMessage(error.message);
  } finally {
    submit.disabled = false;
  }
});

$('#batchDeleteBtn').addEventListener('click', async () => {
  const ids = Array.from(state.selected);
  if (ids.length === 0) return;
  if (!await confirmDialog(`确定删除这 ${ids.length} 位成员吗？他们将无法再登录；删除后 10 秒内，可在屏幕下方的提示里点「撤销」还原。`, { title: '批量删除', confirmText: '删除', danger: true })) return;
  try {
    const result = await request('/students/batch-delete', { method: 'POST', body: { studentIds: ids } });
    clearSelection();
    await loadStudents();
    await loadMedia();
    toast(`已删除 ${result.deleted} 位成员`
      + (result.sessionsRemoved ? `，注销 ${result.sessionsRemoved} 个登录会话` : '')
      + (result.skipped.length ? `，跳过 ${result.skipped.length} 位` : ''), undoToast(result.undo));
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

let searchTimer = null;
$('#searchInput').addEventListener('input', (event) => {
  state.keyword = event.target.value.trim();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadStudents().catch(showError), 300);
});

$('#refreshBtn').addEventListener('click', () => {
  loadStudents().then(loadMedia).catch(showError);
});

function showError(error) {
  return alertDialog(error.message, { title: '操作失败' });
}

/* ---------- 新增 / 编辑 ---------- */

const EDITOR_FIELDS = {
  studentId: '#f_studentId',
  name: '#f_name',
  department: '#f_department',
  joinDate: '#f_joinDate',
  volunteerHours: '#f_volunteerHours',
  activityCount: '#f_activityCount',
  partnerCount: '#f_partnerCount',
  activities: '#f_activities',
  activity1Name: '#f_activity1Name',
  activity1Date: '#f_activity1Date',
  activity1Work: '#f_activity1Work',
  activity2Name: '#f_activity2Name',
  activity2Date: '#f_activity2Date',
  activity2Work: '#f_activity2Work',
  keyword: '#f_keyword',
  message: '#f_message',
  ministerSignature: '#f_ministerSignature',
  bgDir: '#f_bgDir',
  bgMusic: '#f_bgMusic',
};

function openEditor(item) {
  state.editing = item || null;
  $('#editorTitle').textContent = item ? `编辑：${item.name}（${item.studentId}）` : '新增成员';
  $('#f_studentId').readOnly = Boolean(item);
  $('#f_studentId').value = item ? item.studentId : '';
  $('#f_name').value = item ? item.name : '';
  $('#f_department').value = item ? item.department || '' : '';
  $('#f_joinDate').value = item ? item.joinDate || '' : '';
  $('#f_volunteerHours').value = item && item.volunteerHours !== null ? item.volunteerHours : '';
  $('#f_activityCount').value = item && item.activityCount !== null ? item.activityCount : '';
  $('#f_partnerCount').value = item && item.partnerCount !== null && item.partnerCount !== undefined ? item.partnerCount : '';
  $('#f_activities').value = item ? item.activities || '' : '';
  $('#f_activity1Name').value = item ? item.activity1Name || '' : '';
  $('#f_activity1Date').value = item ? item.activity1Date || '' : '';
  $('#f_activity1Work').value = item ? item.activity1Work || '' : '';
  $('#f_activity2Name').value = item ? item.activity2Name || '' : '';
  $('#f_activity2Date').value = item ? item.activity2Date || '' : '';
  $('#f_activity2Work').value = item ? item.activity2Work || '' : '';
  $('#f_keyword').value = item ? item.keyword || '' : '';
  $('#f_message').value = item ? item.message || '' : '';
  $('#f_ministerSignature').value = item ? item.ministerSignature || '' : '';
  $('#f_bgDir').value = item ? item.bgDir || '' : '';
  $('#f_bgMusic').value = item ? item.bgMusic || '' : '';
  $('#f_theme').value = item && item.theme ? item.theme : '';
  state.editorHidden = new Set(orderedHiddenKeys(item ? item.hiddenPages : []));
  updateEditorPagesSummary();
  const message = $('#editorMessage');
  message.hidden = true;
  message.textContent = '';
  $('#editorOverlay').hidden = false;
}

function closeEditor() {
  $('#editorOverlay').hidden = true;
  state.editing = null;
}

$('#editorCancel').addEventListener('click', closeEditor);

/* ---------- 成员级页面显示 ---------- */

function updateEditorPagesSummary() {
  const summary = $('#f_pagesSummary');
  if (summary) summary.textContent = hiddenPagesLabel([...state.editorHidden]);
}

function renderPagesGrid(hidden) {
  const grid = $('#pagesGrid');
  grid.textContent = '';
  for (const page of visibilityPages()) {
    const label = el('label', 'pages-item');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = page.key;
    input.checked = hidden.has(page.key);
    const text = el('span', 'pages-item-text');
    text.append(el('strong', null, `${page.position}. ${page.title}`));
    const meta = [
      page.key,
      page.type === 'story' ? '统一页' : '个人页',
      page.enabled ? '' : '全局已停用',
    ].filter(Boolean).join(' · ');
    text.append(el('span', 'muted', meta));
    label.append(input, text);
    grid.append(label);
  }
}

function openPagesDialog(mode, options = {}) {
  const item = options.item || null;
  const hidden = mode === 'editor'
    ? [...state.editorHidden]
    : mode === 'single' && item ? item.hiddenPages || [] : [];
  state.pageDialog = {
    mode,
    item,
    studentIds: options.studentIds || (item ? [item.studentId] : []),
    hidden: new Set(hidden),
  };
  $('#pagesTitle').textContent = mode === 'batch' ? '批量页面显示' : '页面显示';
  $('#pagesSummary').textContent = mode === 'editor'
    ? `${state.editing ? `${state.editing.name}（${state.editing.studentId}）` : '新成员'}：确认后随成员一起保存`
    : mode === 'single'
      ? `${item.name}（${item.studentId}）：${hiddenPagesLabel(item.hiddenPages || [])}`
      : `将统一设置已勾选的 ${state.selected.size} 位成员`;
  renderPagesGrid(state.pageDialog.hidden);
  $('#pagesMessage').hidden = true;
  $('#pagesOverlay').hidden = false;
}

function closePagesDialog() {
  $('#pagesOverlay').hidden = true;
  state.pageDialog = null;
}

function checkedPageKeys() {
  return [...document.querySelectorAll('#pagesGrid input:checked')].map(input => input.value);
}

$('#f_pagesBtn').addEventListener('click', () => openPagesDialog('editor'));
$('#batchPagesBtn').addEventListener('click', () => {
  if (state.selected.size === 0) return toast('请先勾选成员', { type: 'info' });
  openPagesDialog('batch', { studentIds: [...state.selected] });
});
$('#pagesCancelBtn').addEventListener('click', closePagesDialog);
$('#pagesShowAllBtn').addEventListener('click', () => {
  for (const input of document.querySelectorAll('#pagesGrid input')) input.checked = false;
});
$('#pagesConfirmBtn').addEventListener('click', async () => {
  const dialog = state.pageDialog;
  if (!dialog) return;
  const hidden = orderedHiddenKeys(checkedPageKeys());
  const enabled = visibilityPages().filter(page => page.enabled);
  if (enabled.length > 0 && enabled.every(page => hidden.includes(page.key))) {
    const message = $('#pagesMessage');
    message.textContent = '至少保留一个启用页可见，否则报告会没有内容';
    message.hidden = false;
    return;
  }

  if (dialog.mode === 'editor') {
    state.editorHidden = new Set(hidden);
    updateEditorPagesSummary();
    closePagesDialog();
    return;
  }

  const shown = hidden.length > 0 ? `隐藏 ${hidden.length} 页（${hidden.join('、')}）` : '显示全部页面';
  const target = dialog.mode === 'single'
    ? `${dialog.item.name}（${dialog.item.studentId}）`
    : `已勾选的 ${dialog.studentIds.length} 位成员`;
  if (!await confirmDialog(`确定把 ${target} 设为「${shown}」吗？`, { title: '页面显示' })) return;

  const button = $('#pagesConfirmBtn');
  button.disabled = true;
  try {
    if (dialog.mode === 'single') {
      const result = await request(`/students/${encodeURIComponent(dialog.studentIds[0])}`, {
        method: 'PUT',
        body: { hiddenPages: hidden },
      });
      closePagesDialog();
      await loadStudents();
      toast(result.changed.length > 0 ? `已保存：${result.changed.join('、')}` : '没有任何改动', {
        ...(result.changed.length > 0 ? undoToast(result.undo) : { type: 'info' }),
      });
    } else {
      const result = await request('/students/batch', {
        method: 'POST',
        body: { studentIds: dialog.studentIds, set: { hiddenPages: hidden } },
      });
      closePagesDialog();
      clearSelection();
      await loadStudents();
      const skipped = result.skipped || [];
      toast(`已为 ${result.updated} 位成员设置页面显示${skipped.length > 0 ? `，${skipped.length} 位跳过：${skipped[0].message}` : ''}`,
        undoToast(result.undo));
    }
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    const message = $('#pagesMessage');
    message.textContent = error.message;
    message.hidden = false;
  } finally {
    button.disabled = false;
  }
});

$('#fillActivitiesBtn').addEventListener('click', () => {
  const names = [...new Set([
    $('#f_activity1Name').value.trim(),
    $('#f_activity2Name').value.trim(),
  ].filter(Boolean))];
  if (names.length === 0) return alertDialog('请先填写至少一个活动回忆的名称');
  $('#f_activities').value = names.join('、');
  toast('已从活动回忆生成活动记录');
});

function numberOrNull(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

$('#editorForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#editorMessage');
  const submit = $('#editorForm button[type="submit"]');
  message.hidden = true;

  const payload = {
    studentId: $('#f_studentId').value.trim(),
    name: $('#f_name').value.trim(),
    department: $('#f_department').value.trim(),
    joinDate: $('#f_joinDate').value.trim(),
    volunteerHours: numberOrNull($('#f_volunteerHours').value),
    activityCount: numberOrNull($('#f_activityCount').value),
    partnerCount: numberOrNull($('#f_partnerCount').value),
    activities: $('#f_activities').value.trim(),
    activity1Name: $('#f_activity1Name').value.trim(),
    activity1Date: $('#f_activity1Date').value.trim(),
    activity1Work: $('#f_activity1Work').value.trim(),
    activity2Name: $('#f_activity2Name').value.trim(),
    activity2Date: $('#f_activity2Date').value.trim(),
    activity2Work: $('#f_activity2Work').value.trim(),
    keyword: $('#f_keyword').value.trim(),
    message: $('#f_message').value,
    ministerSignature: $('#f_ministerSignature').value.trim(),
    bgDir: $('#f_bgDir').value.trim(),
    bgMusic: $('#f_bgMusic').value.trim(),
    hiddenPages: [...state.editorHidden],
    theme: $('#f_theme').value,
  };

  if (!payload.studentId) return showEditorMessage('请填写学号');
  if (!payload.name) return showEditorMessage('请填写姓名');

  submit.disabled = true;
  try {
    if (state.editing) {
      // 编辑只提交改动过的字段，避免把没动过的字段一并覆盖
      const before = state.editing;
      const changed = {};
      for (const [key, value] of Object.entries(payload)) {
        if (key === 'studentId') continue;
        const original = before[key] === undefined || before[key] === null ? '' : String(before[key]);
        const same = Array.isArray(value)
          ? JSON.stringify(orderedHiddenKeys(value)) === JSON.stringify(orderedHiddenKeys(before[key]))
          : String(value) === original;
        if (!same) changed[key] = value;
      }
      delete changed.studentId;
      const result = await request(`/students/${encodeURIComponent(before.studentId)}`, { method: 'PUT', body: changed });
      closeEditor();
      await loadStudents();
      await loadMedia();
      if (result.changed.length === 0) {
        toast('没有任何改动', { type: 'info' });
      } else {
        toast(`已保存：${result.changed.join('、')}`, undoToast(result.undo));
      }
    } else {
      const result = await request('/students', { method: 'POST', body: payload });
      closeEditor();
      await loadStudents();
      await loadMedia();
      toast('已新增');
    }
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showEditorMessage(error.message);
  } finally {
    submit.disabled = false;
  }
});

function showEditorMessage(text) {
  const message = $('#editorMessage');
  message.textContent = text;
  message.hidden = false;
}

$('#addStudentBtn').addEventListener('click', () => openEditor(null));

async function removeStudent(item) {
  if (!await confirmDialog(`确定删除「${item.name}（${item.studentId}）」吗？该成员将无法再登录；删除后 10 秒内，可在屏幕下方的提示里点「撤销」还原。`, { title: '删除成员', confirmText: '删除', danger: true })) return;
  try {
    const result = await request(`/students/${encodeURIComponent(item.studentId)}`, { method: 'DELETE' });
    await loadStudents();
    await loadMedia();
    toast(`已删除${result.sessionsRemoved > 0 ? `，并注销其 ${result.sessionsRemoved} 个登录会话` : ''}`, undoToast(result.undo));
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

async function previewReport(item) {
  try {
    const data = await request(`/students/${encodeURIComponent(item.studentId)}/report`);
    state.reportPreview = { studentId: item.studentId, themeId: data.themeId || '' };
    $('#reportTitle').textContent = `报告预览：${data.name}（${data.studentId}）`;
    const body = $('#reportBody');
    body.textContent = '';
    const resolvedTheme = data.themeId ? themeById(data.themeId) : null;
    const themeName = (resolvedTheme && resolvedTheme.name)
      || (data.theme && data.theme.name)
      || data.themeId
      || '（默认主题）';
    const themeLabel = `${themeName}${resolvedTheme && resolvedTheme.isDefault ? '（默认）' : ''}`;
    for (const [label, value] of [
      ['姓名', data.name],
      ['部门', data.department],
      ['学期', data.reportTerm || '未设置'],
      ['学期年份', data.reportYear],
      ['入会日期', data.joinDate || '未填'],
      ['加入天数', data.joinDays === null || data.joinDays === undefined ? '—（未填入会日期）' : `${data.joinDays} 天（实时计算）`],
      ['志愿时长', data.volunteerHours],
      ['活动次数', data.activityCount],
      ['活动记录', (data.activities || []).join('、') || '未填'],
      ['活动一', data.activity1 && data.activity1.name ? `${data.activity1.name} ${data.activity1.date || ''}：${data.activity1.work || ''}` : '未填'],
      ['活动二', data.activity2 && data.activity2.name ? `${data.activity2.name} ${data.activity2.date || ''}：${data.activity2.work || ''}` : '未填'],
      ['伙伴人数', data.partnerLine || '—'],
      ['学期关键词', data.keyword || '未填'],
      ['部长寄语', data.message],
      ['背景图目录', data.bgDir || '（未指定，用 default 套）'],
      ['背景音乐', data.bgMusic || '（未指定，找与学号同名）'],
      ['主题', themeLabel],
      ['页面数', `${Array.isArray(data.pages) ? data.pages.length : 0} 页${Array.isArray(data.hiddenPageKeys) && data.hiddenPageKeys.length > 0 ? `（隐藏 ${data.hiddenPageKeys.length} 页：${data.hiddenPageKeys.join('、')}）` : ''}`],
    ]) {
      body.append(el('div', 'muted', `${label}：${value ?? '-'}`));
    }
    body.append(el('div', 'muted', '—— 实际会加载的资源 ——'));
    const themeLayout = (data.theme && data.theme.layout) || {};
    const visiblePages = Array.isArray(data.pages) ? data.pages : [];
    if (visiblePages.length === 0) body.append(el('div', 'muted', '（本报告没有可见页面）'));
    for (const page of visiblePages) {
      const url = data.backgrounds[page.key];
      const layout = themeLayout[page.key];
      const slotCount = layout ? (layout.elements || []).filter(element => element.type === 'extra').length : 0;
      const layoutText = layout ? `主题排版（${(layout.elements || []).length} 个元素，${slotCount} 个图片槽位）` : '默认版式';
      body.append(el('div', null, `${page.title}：${url || '未配置（用页面渐变）'} · ${layoutText}`));
      const extras = (data.extras && data.extras[page.key]) || [];
      if (extras.length > 0) {
        body.append(el('div', 'muted', `　附加图片 ${extras.length} 张：${extras.map(file => file.name).join('、')}`));
      }
    }
    body.append(el('div', null, `背景音乐：${data.music || '未配置'}`));
    body.append(el('div', null, `标题字体：${data.theme.fonts.display || '系统默认'}`));
    body.append(el('div', null, `正文字体：${data.theme.fonts.body || '系统默认'}`));
    $('#reportOverlay').hidden = false;
  } catch (error) {
    showError(error);
  }
}

$('#reportClose').addEventListener('click', () => { $('#reportOverlay').hidden = true; });

$('#realPreviewBtn').addEventListener('click', () => {
  const info = state.reportPreview;
  if (!info || !info.studentId) return;
  const themeQuery = info.themeId ? `&themeId=${encodeURIComponent(info.themeId)}` : '';
  window.open(
    `/index.html?preview=1&student=${encodeURIComponent(info.studentId)}${themeQuery}`,
    '_blank',
    'noopener'
  );
});

/* ---------- 批量媒体操作 ---------- */

// 成员的当前背景套：显式指定过就用它，否则用 default
function mediaDirOf(studentId) {
  const student = state.students.find(item => item.studentId === studentId);
  return (student && student.bgDir) || 'default';
}

function showMediaBatchMessage(text) {
  const message = $('#mediaBatchMessage');
  message.textContent = text;
  message.hidden = false;
}

const MEDIA_BATCH_ROWS = {
  music: ['#mediaBatchMusicRow'],
  dir: ['#mediaBatchDirRow'],
  upload: ['#mediaBatchUploadRow'],
  remove: ['#mediaBatchRemoveRow'],
};

function syncMediaBatchRows() {
  const action = $('#mediaBatchAction').value;
  for (const [key, selectors] of Object.entries(MEDIA_BATCH_ROWS)) {
    for (const selector of selectors) $(selector).hidden = key !== action;
  }
}

function syncMediaBatchDirRow() {
  $('#mediaBatchDirCustomRow').hidden = $('#mediaBatchDirSelect').value !== '__custom__';
}

$('#mediaBatchAction').addEventListener('change', syncMediaBatchRows);
$('#mediaBatchDirSelect').addEventListener('change', syncMediaBatchDirRow);

$('#batchMediaBtn').addEventListener('click', () => {
  const count = state.selected.size;
  if (count === 0) return;
  if (!state.media) return showError(new Error('媒体数据还没加载完，稍后再试'));

  $('#mediaBatchMessage').hidden = true;
  $('#mediaBatchProgress').textContent = '';
  $('#mediaBatchSummary').textContent = `将作用于已勾选的 ${count} 位成员`;

  // 音乐下拉：第一项是「清空」，其余是音乐库里的文件
  const musicSelect = $('#mediaBatchMusicFile');
  musicSelect.textContent = '';
  const clearOption = el('option', null, '（清空，回到与学号同名）');
  clearOption.value = '';
  musicSelect.append(clearOption);
  for (const track of state.media.music) {
    const option = el('option', null, `${track.name}（${Math.round(track.size / 1024)}KB）`);
    option.value = track.name;
    musicSelect.append(option);
  }

  for (const selectId of ['#mediaBatchSlotKey', '#mediaBatchRemoveKey']) {
    const select = $(selectId);
    select.textContent = '';
    for (const key of memberPageKeyList()) {
      const option = el('option', null, pageName(key));
      option.value = key;
      select.append(option);
    }
  }

  const dirSelect = $('#mediaBatchDirSelect');
  dirSelect.textContent = '';
  const defaultDir = el('option', null, '（默认，用 default 套）');
  defaultDir.value = '';
  dirSelect.append(defaultDir);
  for (const set of ((state.bgSets && state.bgSets.sets) || [])) {
    const option = el('option', null, `${set.name}（覆盖 ${set.coversEnabled}/${set.enabledTotal} 页）`);
    option.value = set.name;
    dirSelect.append(option);
  }
  const customDir = el('option', null, '（自定义…）');
  customDir.value = '__custom__';
  dirSelect.append(customDir);
  dirSelect.value = '';

  $('#mediaBatchAction').value = 'music';
  $('#mediaBatchDirValue').value = '';
  $('#mediaBatchImage').value = '';
  syncMediaBatchRows();
  syncMediaBatchDirRow();
  $('#mediaBatchOverlay').hidden = false;
});

$('#mediaBatchCancel').addEventListener('click', () => { $('#mediaBatchOverlay').hidden = true; });

$('#mediaBatchForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const ids = Array.from(state.selected);
  if (ids.length === 0) return showMediaBatchMessage('没有勾选成员');

  const action = $('#mediaBatchAction').value;
  const progress = $('#mediaBatchProgress');
  const submit = $('#mediaBatchForm button[type="submit"]');
  $('#mediaBatchMessage').hidden = true;
  submit.disabled = true;

  try {
    // 指派音乐 / 设置图目录：复用成员批量接口，一次请求搞定
    if (action === 'music' || action === 'dir') {
      const set = action === 'music'
        ? { bgMusic: $('#mediaBatchMusicFile').value }
        : { bgDir: $('#mediaBatchDirSelect').value === '__custom__'
            ? $('#mediaBatchDirValue').value.trim()
            : $('#mediaBatchDirSelect').value };
      const result = await request('/students/batch', { method: 'POST', body: { studentIds: ids, set } });
      $('#mediaBatchOverlay').hidden = true;
      clearSelection();
      await loadStudents();
      await loadMedia();
      toast(`已更新 ${result.updated} 位成员`
        + (result.unchanged ? `，${result.unchanged} 位无变化` : '')
        + (result.skipped.length ? `，跳过 ${result.skipped.length} 位` : ''), undoToast(result.undo));
      return;
    }

    // 上传同一张图到每名成员各自的专属目录
    if (action === 'upload') {
      const file = $('#mediaBatchImage').files && $('#mediaBatchImage').files[0];
      if (!file) return showMediaBatchMessage('请选择要上传的图片');
      const extensions = state.meta.extensions.image;
      const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
      if (!extensions.includes(ext)) return showMediaBatchMessage(`只支持 ${extensions.join(' / ')} 格式`);
      if (file.size > state.meta.limits.image) return showMediaBatchMessage(`图片不能超过 ${Math.round(state.meta.limits.image / 1024 / 1024)}MB`);

      const slot = $('#mediaBatchSlotKey').value;
      if (!await confirmDialog(`将把这张图写进 ${ids.length} 位成员当前的背景套（未指定套的写入 default，同名直接覆盖），继续吗？`, { title: '批量上传背景图', confirmText: '上传' })) return;

      let done = 0;
      let failed = 0;
      for (const [index, studentId] of ids.entries()) {
        // 必须写进该成员实际读取的背景套（未指定时是 default）
        const dir = mediaDirOf(studentId);
        progress.textContent = `上传中 ${index + 1}/${ids.length}：${dir}`;
        try {
          await upload({ kind: 'image', dir, name: `${slot}${ext}`, file, overwrite: true });
          done += 1;
        } catch {
          failed += 1;
        }
      }
      progress.textContent = `完成：成功 ${done} 位${failed ? `，失败 ${failed} 位` : ''}`;
      await loadMedia();
      return;
    }

    // 删除这些成员在某槽位的专属图
    if (action === 'remove') {
      const slot = $('#mediaBatchRemoveKey').value;
      const targets = [];
      for (const studentId of ids) {
        const dir = mediaDirOf(studentId);
        if (dir === 'default') continue;
        const entry = state.media.images.dirs.find(item => item.dir === dir);
        const file = entry && entry.files.find(item => item.key === slot && item.supported);
        if (file) targets.push({ dir, name: file.name });
      }
      if (targets.length === 0) return showMediaBatchMessage('这些成员在当前套该槽位都没有可删除的图（default 套不可删除）');
      if (!await confirmDialog(`将删除 ${targets.length} 位成员在当前背景套「${slot}」的图（媒体文件删除后无法撤销），继续吗？`, { title: '删除背景图', confirmText: '删除', danger: true })) return;

      let done = 0;
      let failed = 0;
      for (const [index, target] of targets.entries()) {
        progress.textContent = `删除中 ${index + 1}/${targets.length}：${target.dir}/${target.name}`;
        try {
          await request(`/media?kind=image&dir=${encodeURIComponent(target.dir)}&name=${encodeURIComponent(target.name)}`, { method: 'DELETE' });
          done += 1;
        } catch {
          failed += 1;
        }
      }
      progress.textContent = `完成：删除 ${done} 个${failed ? `，失败 ${failed} 个` : ''}`;
      await loadMedia();
    }
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showMediaBatchMessage(error.message);
  } finally {
    submit.disabled = false;
  }
});

/* ---------- 媒体资源 ---------- */

async function loadMedia() {
  state.media = await request('/media');
  const select = $('#mediaStudent');
  const previous = state.mediaStudentId || select.value;
  select.textContent = '';
  for (const item of state.students) {
    const option = el('option', null, `${item.name}（${item.studentId}）`);
    option.value = item.studentId;
    select.append(option);
  }
  if (state.students.length === 0) {
    state.mediaStudentId = '';
  } else {
    const exists = state.students.some(item => item.studentId === previous);
    state.mediaStudentId = exists ? previous : state.students[0].studentId;
    select.value = state.mediaStudentId;
  }
  renderMedia();
  await loadBgSets();
}

/* ---------- 背景套 ---------- */

async function loadBgSets() {
  try {
    state.bgSets = await request('/bg-sets');
  } catch (error) {
    state.bgSets = null;
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
  }
  renderBgSets();
  renderBgDirOptions();
  updateBgSetUploadState();
}

function bgSetNameError(name) {
  if (!name) return '请填写套名';
  if (name.length > 64) return '套名最多 64 个字符';
  if (name.trim() !== name) return '套名首尾不能有空格';
  if (name === '.' || name === '..' || /[/\\:*?"<>|\x00-\x1f]/.test(name)) {
    return '套名不能包含 / \\ : * ? " < > | 等字符';
  }
  const reserved = (state.bgSets && state.bgSets.reserved) || ['extras', 'activities', 'decor'];
  if (reserved.some(prefix => name.startsWith(prefix))) return '系统保留目录，不能作为背景套';
  const ids = (state.bgSets && state.bgSets.studentIds) || state.students.map(item => item.studentId);
  if (ids.includes(name)) return '该名称与学员学号相同，请换一个套名';
  return '';
}

function renderBgDirOptions() {
  const list = $('#bgDirOptions');
  if (!list) return;
  list.textContent = '';
  for (const set of (state.bgSets && state.bgSets.sets) || []) {
    const option = el('option');
    option.value = set.name;
    list.append(option);
  }
}

function renderBgSets() {
  const box = $('#bgSetList');
  if (!box) return;
  box.textContent = '';
  const data = state.bgSets;
  if (!data) {
    box.append(el('p', 'muted', '背景套数据未加载，请刷新页面或重新构建后端'));
    return;
  }
  if (data.sets.length === 0) {
    box.append(el('p', 'muted', '还没有背景套。填写套名并选择按页面 key 命名的图片上传即可。'));
  }
  for (const set of data.sets) {
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('strong', null, `${set.name}${set.isDefault ? '（默认套）' : ''} · 覆盖 ${set.coversEnabled}/${set.enabledTotal} 页`));
    main.append(el('div', 'muted', `已配置：${set.slots.length ? set.slots.join('、') : '无'}`));
    if (set.missing.length) main.append(el('div', 'muted', `缺失：${set.missing.join('、')}`));
    main.append(el('div', 'muted', `使用中：${set.usedBy.length ? set.usedBy.map(user => `${user.name}（${user.studentId}）`).join('、') : '未指派'}`));

    const dirEntry = state.media && state.media.images.dirs.find(item => item.dir === set.name);
    const files = (dirEntry ? dirEntry.files : []).filter(file => file.supported);
    if (files.length) {
      const preview = el('div');
      preview.style.display = 'flex';
      preview.style.flexWrap = 'wrap';
      preview.style.gap = '6px';
      for (const file of files.slice(0, 8)) {
        const image = el('img');
        image.src = file.url;
        image.alt = file.key;
        image.width = 44;
        image.height = 44;
        image.loading = 'lazy';
        image.style.objectFit = 'cover';
        image.style.borderRadius = '6px';
        image.style.cursor = 'zoom-in';
        image.addEventListener('click', () => openPhotoLightbox(file.url, `${set.name} · ${file.key}`));
        preview.append(image);
      }
      main.append(preview);
    }

    const actions = el('div', 'row-actions');
    actions.append(button('指派给勾选成员', 'ghost', () => assignBgSet(set.name)));
    const removeButton = button('删除整套', 'danger', () => deleteBgSet(set));
    if (set.isDefault) {
      removeButton.disabled = true;
      removeButton.title = '默认套不可删除';
    }
    actions.append(removeButton);
    row.append(main, actions);
    box.append(row);
  }
  if (data.memberDirs.length) {
    const names = data.memberDirs.slice(0, 20).map(item => item.name).join('、');
    box.append(el('p', 'muted', `成员目录（按学号/自定义目录，不作为套展示）：${names}${data.memberDirs.length > 20 ? ' 等' : ''}`));
  }
}

function parseBgSetFile(file) {
  const extensions = (state.meta && state.meta.extensions && state.meta.extensions.image)
    || ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (!extensions.includes(ext)) return { error: `格式不支持：${file.name}` };
  const stem = file.name.slice(0, file.name.length - ext.length);
  const legacyKeys = (state.meta && state.meta.legacyPageKeys) || [];
  const allKeys = ((state.meta && state.meta.pages) || [])
    .filter(page => page.enabled)
    .map(page => page.key);
  if (allKeys.includes(stem) || legacyKeys.includes(stem)) {
    return { status: 'ok', key: stem, name: `${stem}${ext}`, reason: '' };
  }
  return { error: `未识别页面槽位：${stem}` };
}

function setBgSetPlan(files) {
  const plan = [];
  const seen = new Set();
  for (const file of files) {
    if (seen.has(file.name)) continue;
    seen.add(file.name);
    const parsed = parseBgSetFile(file);
    if (parsed.error) {
      plan.push({ file, name: file.name, status: 'error', reason: parsed.error });
      continue;
    }
    plan.push({ file, name: parsed.name, key: parsed.key, status: parsed.status, reason: parsed.reason });
  }
  state.bgSetPlan = plan;
  renderBgSetPlan();
  updateBgSetUploadState();
}

function renderBgSetPlan() {
  const box = $('#bgSetPlan');
  if (!box) return;
  box.textContent = '';
  if (state.bgSetPlan.length === 0) return;
  const counts = { ok: 0, error: 0 };
  for (const entry of state.bgSetPlan) counts[entry.status] += 1;
  box.append(el('p', 'muted', `可上传 ${counts.ok} 张；未识别 ${counts.error} 张`));
  for (const entry of state.bgSetPlan) {
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('strong', null, entry.name));
    const label = entry.status === 'ok' ? '可上传' : '未识别';
    main.append(el('div', 'muted', `[${label}] ${entry.status === 'ok' ? `槽位 ${entry.key}` : entry.reason}`));
    const actions = el('div', 'row-actions');
    actions.append(button('移除', 'ghost', () => {
      state.bgSetPlan = state.bgSetPlan.filter(item => item !== entry);
      renderBgSetPlan();
      updateBgSetUploadState();
    }));
    row.append(main, actions);
    box.append(row);
  }
}

function updateBgSetUploadState() {
  const nameInput = $('#bgSetName');
  const uploadButton = $('#uploadBgSetBtn');
  const hint = $('#bgSetHint');
  if (!nameInput || !uploadButton || !hint) return;
  const name = nameInput.value.trim();
  const error = bgSetNameError(name);
  const okCount = state.bgSetPlan.filter(entry => entry.status === 'ok').length;
  hint.textContent = error || (state.bgSetPlan.length
    ? `已选 ${state.bgSetPlan.length} 个文件，可上传 ${okCount} 张`
    : '图片文件名必须是页面 key（如 07-memory-1.jpg、02-story-start.jpg）；一套可含全部 16 页。');
  uploadButton.disabled = Boolean(error) || okCount === 0;
}

async function uploadBgSet() {
  const name = $('#bgSetName').value.trim();
  const error = bgSetNameError(name);
  if (error) return alertDialog(error);
  const uploadable = state.bgSetPlan.filter(entry => entry.status === 'ok');
  if (uploadable.length === 0) return alertDialog('没有可上传的图片');
  const overwrite = $('#bgSetOverwrite').checked;
  if (!await confirmDialog(`将 ${uploadable.length} 张图片上传到 images/${name}/（${overwrite ? '同名覆盖' : '同名跳过'}），继续吗？`, { title: '上传背景套', confirmText: '上传' })) return;

  const progress = $('#bgSetProgress');
  const uploadButton = $('#uploadBgSetBtn');
  uploadButton.disabled = true;
  let done = 0;
  let failed = 0;
  for (const [index, entry] of uploadable.entries()) {
    progress.textContent = `上传中 ${index + 1}/${uploadable.length}：${entry.name}`;
    try {
      await upload({ kind: 'image', dir: name, name: entry.name, file: entry.file, overwrite, set: true });
      done += 1;
    } catch (err) {
      if (err.status === 401) return showLogin('登录已过期，请重新登录');
      failed += 1;
    }
  }
  progress.textContent = `完成：成功 ${done} 张${failed ? `，失败 ${failed} 张` : ''}`;
  state.bgSetPlan = [];
  renderBgSetPlan();
  await loadMedia();
  toast(`背景套「${name}」已上传 ${done} 张`);
}

async function assignBgSet(name) {
  const ids = Array.from(state.selected || []);
  if (ids.length === 0) return alertDialog('请先在「成员」页勾选要指派的成员');
  if (!await confirmDialog(`将 ${ids.length} 位成员的背景图目录设为「${name}」？未覆盖的个人页会回退 default 套，统一页缺图将不显示背景。`, { title: '批量指派背景套', confirmText: '指派' })) return;
  try {
    const result = await request('/students/batch', { method: 'POST', body: { studentIds: ids, set: { bgDir: name } } });
    clearSelection();
    await loadStudents();
    await loadMedia();
    toast(`已更新 ${result.updated} 位成员`
      + (result.unchanged ? `，${result.unchanged} 位无变化` : '')
      + (result.skipped.length ? `，跳过 ${result.skipped.length} 位` : ''), undoToast(result.undo));
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

async function deleteBgSet(set) {
  if (set.isDefault) return alertDialog('默认套不可删除');
  const dirEntry = state.media && state.media.images.dirs.find(item => item.dir === set.name);
  const files = dirEntry ? dirEntry.files.filter(file => file.supported) : [];
  if (files.length === 0) return alertDialog('该套没有可删除的图片文件');
  if (!await confirmDialog(`将删除背景套「${set.name}」的 ${files.length} 个文件（不可撤销）；仍在使用它的成员会自动回退到 default 套，继续吗？`, { title: '删除整套', confirmText: '删除', danger: true })) return;

  const progress = $('#bgSetProgress');
  let done = 0;
  let failed = 0;
  for (const [index, file] of files.entries()) {
    progress.textContent = `删除中 ${index + 1}/${files.length}：${file.name}`;
    try {
      await request(`/media?kind=image&dir=${encodeURIComponent(set.name)}&name=${encodeURIComponent(file.name)}`, { method: 'DELETE' });
      done += 1;
    } catch (error) {
      if (error.status === 401) return showLogin('登录已过期，请重新登录');
      failed += 1;
    }
  }
  progress.textContent = `完成：删除 ${done} 个${failed ? `，失败 ${failed} 个` : ''}`;
  await loadMedia();
}

$('#bgSetName').addEventListener('input', updateBgSetUploadState);
$('#uploadBgSetBtn').addEventListener('click', uploadBgSet);
$('#bgSetFiles').addEventListener('change', (event) => {
  setBgSetPlan([...(event.target.files || [])]);
  event.target.value = '';
});
$('#bgSetFolder').addEventListener('change', (event) => {
  setBgSetPlan([...(event.target.files || [])]);
  event.target.value = '';
});

function renderExtraPageOptions() {
  const select = $('#extraPageKey');
  if (!select || !state.meta) return;
  const previous = select.value;
  select.textContent = '';
  for (const page of state.meta.pages || []) {
    if (page.type === 'story') continue;
    const option = el('option', null, `${page.title}（${page.key}）${page.enabled ? '' : ' · 已停用'}`);
    option.value = page.key;
    select.append(option);
  }
  if (previous && [...select.options].some(option => option.value === previous)) select.value = previous;
}

async function loadExtras() {
  if (!state.mediaStudentId) {
    state.mediaExtras = null;
    renderExtras();
    return;
  }
  try {
    state.mediaExtras = await request(`/students/${encodeURIComponent(state.mediaStudentId)}/photos`);
  } catch (error) {
    state.mediaExtras = null;
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
  renderExtras();
}

function renderExtras() {
  const box = $('#extraList');
  if (!box) return;
  box.textContent = '';
  const data = state.mediaExtras;
  if (!data || !data.pages || !data.groups || Object.keys(data.groups).length === 0) {
    box.append(el('p', 'muted', state.mediaStudentId ? '这个成员还没有附加图片' : '还没有成员'));
    return;
  }
  for (const page of data.pages) {
    const files = data.groups[page.key] || [];
    if (files.length === 0) continue;
    const group = el('div', 'extra-group');
    const head = el('div', 'row-head');
    head.append(el('strong', null, page.title));
    head.append(el('span', 'muted', `${page.key} · ${files.length} 张 · 插在该页之后`));
    group.append(head);
    const grid = el('div', 'slots');
    for (const file of files) {
      const card = el('div', 'slot');
      const thumb = el('div', 'thumb');
      thumb.style.backgroundImage = `url("${file.url}")`;
      card.append(thumb);
      card.append(el('div', 'slot-name', file.name));
      card.append(el('div', 'muted', `${Math.round(file.size / 1024)}KB`));
      card.append(button('删除', 'ghost', () => deleteExtraPhoto(page.key, file.name)));
      grid.append(card);
    }
    group.append(grid);
    box.append(group);
  }
  if (!box.childNodes.length) box.append(el('p', 'muted', '这个成员还没有附加图片'));
}

async function uploadExtraFor(studentId, pageKey, name, file, overwrite) {
  const extensions = (state.meta && state.meta.extensions && state.meta.extensions.image) || [];
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (!extensions.includes(ext)) {
    throw new Error(`只支持 ${extensions.join(' / ')} 格式；iPhone 的 HEIC 请先转成 JPG 再传`);
  }
  if (file.size > state.meta.limits.image) {
    throw new Error(`图片不能超过 ${Math.round(state.meta.limits.image / 1024 / 1024)}MB`);
  }
  const query = new URLSearchParams({ pageKey, name });
  if (overwrite) query.set('overwrite', '1');
  return request(`/students/${encodeURIComponent(studentId)}/photos?${query.toString()}`, {
    method: 'POST',
    raw: true,
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
    body: file,
  });
}

async function uploadExtraPhoto(file, pageKey, overwrite) {
  return uploadExtraFor(state.mediaStudentId, pageKey, file.name, file, overwrite);
}

async function deleteExtraPhoto(pageKey, name) {
  if (!await confirmDialog(`确定删除「${name}」吗？图片文件删除后无法撤销。`, { title: '删除附加图片', confirmText: '删除', danger: true })) return;
  try {
    const query = new URLSearchParams({ pageKey, name });
    await request(`/students/${encodeURIComponent(state.mediaStudentId)}/photos?${query.toString()}`, { method: 'DELETE' });
    await loadExtras();
    toast('已删除附加图片');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

function pickActive(files, key, extensions) {
  const candidates = files.filter(file => file.key === key && file.supported);
  if (candidates.length === 0) return null;
  return candidates.slice().sort((a, b) => extensions.indexOf(a.ext) - extensions.indexOf(b.ext))[0];
}

function renderMedia() {
  if (!state.media) return;
  renderExtraPageOptions();
  if (!state.meta.extensions) {
    for (const selector of ['#ownSlots', '#sharedSlots', '#musicList']) {
      const box = $(selector);
      box.textContent = '';
      box.append(el('p', 'muted', '前后端版本不一致，媒体区无法渲染；请执行 docker compose up -d --build 后刷新本页'));
    }
    return;
  }
  const extensions = state.meta.extensions.image;
  const student = state.students.find(item => item.studentId === state.mediaStudentId) || null;
  const ownDir = student ? (student.bgDir || 'default') : '';
  const ownFiles = (state.media.images.dirs.find(entry => entry.dir === ownDir) || { files: [] }).files;

  $('#ownDirHint').textContent = student
    ? `当前成员：${student.name}（${student.studentId}）；背景套：images/${ownDir}/` + (student.bgDir ? '（显式指定；上传/替换会修改整套）' : '（默认套，所有未指定套的成员共用）')
    : '还没有成员';
  $('#ownDirPath').textContent = ownDir ? `images/${ownDir}/` : 'images/default/';

  renderSlots($('#ownSlots'), memberPageKeyList(), ownFiles, extensions, 'own', ownDir, student);
  renderSlots($('#sharedSlots'), state.meta.pageKeys, state.media.images.shared, extensions, 'shared', 'default', student);
  renderMusic(student);
}

function renderSlots(container, keys, files, extensions, scope, dir, student) {
  container.textContent = '';
  for (const key of keys) {
    const active = pickActive(files, key, extensions);
    const card = el('div', 'slot');
    const thumb = el('div', 'thumb');
    if (active) {
      thumb.style.backgroundImage = `url("${active.url}")`;
      thumb.textContent = '';
    } else {
      thumb.textContent = '未配置';
    }
    card.append(thumb);
    card.append(el('div', 'slot-name', key));
    card.append(el('div', `slot-state ${active ? 'on' : 'off'}`, active ? `${active.name}（${Math.round(active.size / 1024)}KB）` : '未配置'));

    // 落选的同基名文件（优先级更低，不会生效）
    const losers = files.filter(file => file.key === key && file.supported && (!active || file.name !== active.name));
    if (losers.length > 0) {
      card.append(el('div', 'slot-state off', `未生效：${losers.map(file => file.name).join('、')}`));
    }

    const actions = el('div', 'slot-actions');
    const input = el('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.hidden = true;
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (file) uploadImage(file, dir, key, Boolean(active));
    });
    actions.append(input);
    actions.append(button(active ? '替换' : '上传', 'ghost', () => input.click()));
    // 默认套是共享素材，只允许替换，不允许删除
    if (active && scope !== 'shared' && dir !== 'default') {
      actions.append(button('删除', 'danger', () => deleteMedia('image', dir, active.name)));
    }
    card.append(actions);
    container.append(card);
  }
}

async function uploadImage(file, dir, key, overwrite) {
  const extensions = state.meta.extensions.image;
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (!extensions.includes(ext)) {
    await alertDialog(`只支持 ${extensions.join(' / ')} 格式；iPhone 的 HEIC 请先转成 JPG 再传。`);
    return;
  }
  if (file.size > state.meta.limits.image) {
    await alertDialog(`图片不能超过 ${Math.round(state.meta.limits.image / 1024 / 1024)}MB`);
    return;
  }

  const name = `${key}${ext}`;
  try {
    const result = await upload({ kind: 'image', dir, name, file, overwrite });
    await loadMedia();
    if (result.shadows && result.shadows.length > 0) {
      toast(`已上传，但同名的 ${result.shadows.join('、')} 优先级更高，这张图不会生效。\n点这条提示可关闭，需要的话请把那个文件删掉。`, { type: 'warn', duration: 7000 });
    }
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    if (error.status === 409 && await confirmDialog('同名文件已存在，要覆盖吗？', { title: '覆盖文件', confirmText: '覆盖' })) {
      return uploadImage(file, dir, key, true);
    }
    showError(error);
  }
}

async function upload({ kind, dir, name, file, overwrite, set }) {
  const query = new URLSearchParams({ kind, dir: dir || '', name });
  if (overwrite) query.set('overwrite', '1');
  if (set) query.set('set', '1');
  return request(`/media/upload?${query.toString()}`, {
    method: 'POST',
    raw: true,
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
    body: file,
  });
}

async function deleteMedia(kind, dir, name) {
  if (!await confirmDialog(`确定删除 ${dir ? `${dir}/` : ''}${name} 吗？媒体文件删除后无法撤销。`, { title: '删除文件', confirmText: '删除', danger: true })) return;
  try {
    await request(`/media?kind=${kind}&dir=${encodeURIComponent(dir || '')}&name=${encodeURIComponent(name)}`, { method: 'DELETE' });
    await loadMedia();
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

function renderMusic(student) {
  const box = $('#musicList');
  box.textContent = '';
  const tracks = state.media.music;

  if (student) {
    const current = tracks.find(track => track.usedBy.some(user => user.studentId === student.studentId));
    const line = el('div', 'row-main');
    line.append(el('strong', null, `当前成员使用：${current ? current.name : '未配置音乐'}`));
    if (!current) line.append(el('span', 'muted', '可以上传一首，或把文件名改成学号同名让它自动匹配'));
    const actions = el('div', 'row-actions');
    actions.append(button('恢复默认（找与学号同名）', 'ghost', () => assignMusic(student, null)));
    if (current) actions.append(button('为该成员取消音乐', 'danger', () => assignMusic(student, '', true)));
    const wrap = el('div', 'row');
    wrap.append(line, actions);
    box.append(wrap);
  }

  if (tracks.length === 0) {
    box.append(el('p', 'muted', '音乐库里还没有文件'));
    return;
  }

  for (const track of tracks) {
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('strong', null, track.name));
    main.append(el('span', 'muted', `${Math.round(track.size / 1024)}KB · 被 ${track.usedBy.length} 人使用${track.usedBy.length ? '：' + track.usedBy.map(user => user.name).join('、') : ''}`));
    const audio = el('audio');
    audio.controls = true;
    audio.preload = 'none';
    audio.src = track.url;
    main.append(audio);
    row.append(main);

    const actions = el('div', 'row-actions');
    if (student) {
      actions.append(button(`设为 ${student.name} 的音乐`, 'ghost', () => assignMusic(student, track.name)));
    }
    actions.append(button('删除', 'danger', () => deleteMedia('music', '', track.name)));
    row.append(actions);
    box.append(row);
  }
}

async function assignMusic(student, name, disable = false) {
  try {
    const result = await request(`/students/${encodeURIComponent(student.studentId)}`, {
      method: 'PUT',
      body: { bgMusic: disable ? '' : name }, // 传空串 = 清掉显式指定，回到「找与学号同名」
    });
    await loadStudents();
    await loadMedia();
    toast(disable ? '已取消该成员的音乐' : (name ? `已把 ${name} 指定给 ${student.name}` : '已恢复默认规则'));
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

$('#mediaStudent').addEventListener('change', (event) => {
  state.mediaStudentId = event.target.value;
  renderMedia();
  loadExtras();
});

$('#extraFiles').addEventListener('change', (event) => {
  const files = [...(event.target.files || [])];
  $('#extraProgress').textContent = files.length ? `已选择 ${files.length} 张图片` : '';
});

$('#uploadExtraBtn').addEventListener('click', async () => {
  const input = $('#extraFiles');
  const files = [...(input.files || [])];
  if (files.length === 0) return alertDialog('请先选择图片');
  const pageKey = $('#extraPageKey').value;
  if (!pageKey) return alertDialog('请先选择归属页面');

  let ok = 0;
  let failed = 0;
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    $('#extraProgress').textContent = `正在上传 ${index + 1}/${files.length}：${file.name}`;
    try {
      await uploadExtraPhoto(file, pageKey, $('#extraOverwrite').checked);
      ok += 1;
    } catch (error) {
      if (error.status === 409 && await confirmDialog(`「${file.name}」已存在，要覆盖吗？`, { title: '覆盖图片', confirmText: '覆盖' })) {
        try {
          await uploadExtraPhoto(file, pageKey, true);
          ok += 1;
          continue;
        } catch (retryError) {
          error = retryError;
        }
      }
      if (error.status === 401) return showLogin('登录已过期，请重新登录');
      failed += 1;
      showError(error);
    }
  }
  input.value = '';
  await loadExtras();
  $('#extraProgress').textContent = `完成：成功 ${ok} 张${failed ? `，失败 ${failed} 张` : ''}`;
  toast(`已上传 ${ok} 张附加图片${failed ? `，${failed} 张失败` : ''}`, { type: failed ? 'warn' : 'info' });
});

$('#musicFile').addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  $('#musicFileName').textContent = file ? file.name : '';
});

$('#uploadMusicBtn').addEventListener('click', async () => {
  const input = $('#musicFile');
  const file = input.files && input.files[0];
  if (!file) return await alertDialog('请先选择一个音频文件');

  const extensions = state.meta.extensions.music;
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (!extensions.includes(ext)) return await alertDialog(`只支持 ${extensions.join(' / ')} 格式`);
  if (file.size > state.meta.limits.music) return await alertDialog(`音乐不能超过 ${Math.round(state.meta.limits.music / 1024 / 1024)}MB`);

  const student = state.students.find(item => item.studentId === state.mediaStudentId);
  const suggested = student ? `${student.studentId}${ext}` : file.name;
  const name = await promptDialog('保存为哪个文件名？（用学号命名可自动归属该成员）', suggested);
  if (!name) return;

  try {
    const result = await upload({ kind: 'music', dir: '', name: name.trim(), file, overwrite: false });
    input.value = '';
    $('#musicFileName').textContent = '';
    await loadMedia();
    toast(`已上传 ${result.file ? result.file.name : name}`);
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    if (error.status === 409) {
      if (!await confirmDialog('同名文件已存在，要覆盖吗？', { title: '覆盖文件', confirmText: '覆盖' })) return;
      try {
        await upload({ kind: 'music', dir: '', name: name.trim(), file, overwrite: true });
        input.value = '';
        $('#musicFileName').textContent = '';
        await loadMedia();
        toast('已覆盖');
      } catch (err) {
        showError(err);
      }
      return;
    }
    showError(error);
  }
});

/* ---------- 批量上传（按文件名自动归属） ---------- */

let batchPlan = [];
let batchUploading = false;

function studentStmExists(studentId) {
  return state.students.some(item => item.studentId === studentId);
}

// 从文件名或文件夹结构推断这个文件该放哪儿
function parseMediaFile(file) {
  const allKeys = state.meta.pageKeys || [];
  const legacyKeys = state.meta.legacyPageKeys || [];
  const memberKeys = memberPageKeyList();
  const storyKeys = new Set(storyPageKeyList());
  const sharedKeys = [...allKeys, ...legacyKeys];
  const memberFileKeys = [...memberKeys, ...legacyKeys];
  const extraKeys = (state.meta.pages || []).filter(page => page.type !== 'story').map(page => page.key).sort((a, b) => b.length - a.length);
  const { image: imageExts, music: musicExts } = state.meta.extensions;

  // 目录上传时 webkitRelativePath 形如 "我选的文件夹/2021001/01-opening.jpg"，
  // 第一段通常是用户选中的文件夹本身；如果直接选中了学号文件夹则保留
  const segments = (file.webkitRelativePath || '').split('/').filter(Boolean);
  const directStudentFolder = segments.length >= 3
    && studentStmExists(segments[0])
    && (extraKeys.includes(segments[1]) || sharedKeys.includes(segments[1]));
  const parts = segments.length >= 3 && !directStudentFolder ? segments.slice(1) : segments;
  const baseName = parts.length > 0 ? parts[parts.length - 1] : file.name;
  const ext = (baseName.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  const stem = ext ? baseName.slice(0, baseName.length - ext.length) : baseName;
  // 只有「确实是成员表里的学号」时才把目录当学号用，
  // 否则「我选的文件夹/04-activities.webp」这种会被误判
  const rawFolder = parts.length > 1 ? parts[0] : '';
  const folder = rawFolder && studentStmExists(rawFolder) ? rawFolder : '';

  // 0) 成员附加图片：<学号>/<页面key>/<文件名>.<扩展名>
  if (parts.length >= 3 && studentStmExists(parts[0]) && extraKeys.includes(parts[1]) && imageExts.includes(ext)) {
    return { kind: 'extra', studentId: parts[0], pageKey: parts[1], name: baseName };
  }
  if (parts.length >= 3 && studentStmExists(parts[0]) && storyKeys.has(parts[1]) && imageExts.includes(ext)) {
    return { error: '统一页不接受成员附加图片' };
  }

  // 1) 文件夹形式：<学号>/<槽位>.<扩展名>
  if (folder && memberFileKeys.includes(stem) && imageExts.includes(ext)) {
    return { kind: 'image', dir: folder, name: `${stem}${ext}`, studentId: folder };
  }
  if (folder && storyKeys.has(stem) && imageExts.includes(ext)) {
    return { error: '统一页图片请用背景套上传，不能写入成员目录' };
  }
  // 2) 默认套图：<槽位>.<扩展名>
  if (!folder && sharedKeys.includes(stem) && imageExts.includes(ext)) {
    return { kind: 'image', dir: 'default', name: `${stem}${ext}` };
  }
  // 3) 成员专属图：<学号>-<槽位>.<扩展名> 或 <学号>_<槽位>.<扩展名>
  const matched = stem.match(/^(.+?)[-_](.+)$/);
  if (matched && storyKeys.has(matched[2]) && imageExts.includes(ext)) {
    return { error: '统一页图片请用背景套上传，不能写入成员目录' };
  }
  if (matched && memberFileKeys.includes(matched[2]) && imageExts.includes(ext)) {
    return { kind: 'image', dir: matched[1], name: `${matched[2]}${ext}`, studentId: matched[1] };
  }
  // 4) 成员附加图片：<学号>__<页面key>__<文件名>.<扩展名>
  const extraSep = stem.indexOf('__');
  if (extraSep > 0 && imageExts.includes(ext)) {
    const studentId = stem.slice(0, extraSep);
    const rest = stem.slice(extraSep + 2);
    const storyKey = [...storyKeys].find(key => rest.startsWith(`${key}__`));
    if (storyKey) {
      return { error: '统一页不接受成员附加图片' };
    }
    const pageKey = /^[A-Za-z0-9_-]{1,32}$/.test(studentId)
      ? extraKeys.find(key => rest.startsWith(`${key}__`))
      : '';
    const extraName = pageKey ? rest.slice(pageKey.length + 2) : '';
    if (pageKey && extraName) {
      return { kind: 'extra', studentId, pageKey, name: `${extraName}${ext}` };
    }
  }
  // 5) 背景音乐：<学号>.<扩展名>
  if (!folder && musicExts.includes(ext) && /^[A-Za-z0-9_-]{1,32}$/.test(stem)) {
    return { kind: 'music', dir: '', name: `${stem}${ext}`, studentId: stem };
  }
  return { error: '文件名无法识别：背景图用「槽位名」或「学号-槽位名」，附加图片用「学号__页面key__文件名」，音乐用「学号」命名' };
}

function addToBatchPlan(files) {
  for (const file of files) {
    const parsed = parseMediaFile(file);
    if (parsed.error) {
      batchPlan.push({ file, status: 'error', message: parsed.error });
      continue;
    }
    if (parsed.studentId && !studentStmExists(parsed.studentId)) {
      batchPlan.push({ file, ...parsed, status: 'error', message: `成员表里没有 ${parsed.studentId}，先添加成员再传` });
      continue;
    }
    const limit = parsed.kind === 'music' ? state.meta.limits.music : state.meta.limits.image;
    if (file.size > limit) {
      batchPlan.push({ file, ...parsed, status: 'error', message: `超过 ${Math.round(limit / 1024 / 1024)}MB 上限` });
      continue;
    }
    batchPlan.push({ file, ...parsed, status: 'ready', message: '' });
  }
  renderBatchPlan();
}

function describeTarget(item) {
  if (item.kind === 'music') return `${item.studentId} 的音乐 → music/${item.name}`;
  if (item.kind === 'extra') return `${item.studentId} 的附加图片（${item.pageKey}）→ images/extras/${item.studentId}/${item.pageKey}/${item.name}`;
  if (item.dir === 'default') return `默认套共享图 → images/default/${item.name}`;
  if (item.dir) return `${item.dir} 的专属图 → images/${item.dir}/${item.name}`;
  return `默认套图 → images/default/${item.name}`;
}

const BATCH_STATUS = {
  ready: ['update', '待上传'],
  done: ['insert', '已上传'],
  skipped: ['unchanged', '已跳过'],
  error: ['error', '有问题'],
};

function renderBatchPlan() {
  const box = $('#batchPlan');
  box.textContent = '';
  const ready = batchPlan.filter(item => item.status === 'ready').length;
  $('#batchUploadBtn').disabled = batchUploading || ready === 0;
  $('#batchClearPlanBtn').disabled = batchUploading || batchPlan.length === 0;

  for (const item of batchPlan) {
    const row = el('div', 'preview-item');
    row.append(el('span', null, item.file.name));
    row.append(el('span', 'muted', item.kind ? describeTarget(item) : '—'));
    const [className, label] = BATCH_STATUS[item.status] || ['unchanged', item.status];
    row.append(el('span', `badge ${className}`, label));
    if (item.message) row.append(el('span', item.status === 'error' ? 'msg error' : 'muted', item.message));
    box.append(row);
  }
}

$('#batchFiles').addEventListener('change', (event) => {
  addToBatchPlan(Array.from(event.target.files || []));
  event.target.value = '';
});

$('#batchDir').addEventListener('change', (event) => {
  addToBatchPlan(Array.from(event.target.files || []));
  event.target.value = '';
});

$('#batchClearPlanBtn').addEventListener('click', () => {
  batchPlan = [];
  $('#batchProgress').textContent = '';
  renderBatchPlan();
});

$('#batchUploadBtn').addEventListener('click', async () => {
  const overwrite = $('#batchOverwrite').checked;
  const purgePhotos = $('#batchPurgePhotos').checked;
  const purgeMusic = $('#batchPurgeMusic').checked;
  const ready = batchPlan.filter(item => item.status === 'ready');
  if (ready.length === 0) return;

  const progress = $('#batchProgress');
  let purgeNote = '';
  if (purgePhotos || purgeMusic) {
    try {
      const preview = await request('/media/purge', {
        method: 'POST',
        body: { photos: purgePhotos, music: purgeMusic, dryRun: true },
      });
      const parts = [];
      if (purgePhotos) {
        parts.push(`删除成员照片 ${preview.photos.files} 个文件（${preview.photos.dirs} 个目录 + ${preview.photos.extraStudents} 名成员的附加图）`);
      }
      if (purgeMusic) parts.push(`删除成员音乐 ${preview.music.files} 个文件`);
      parts.push(`随后上传 ${ready.length} 个文件${overwrite ? '（同名直接覆盖）' : ''}`);
      const ok = await confirmDialog(
        `将先清空：${parts.join('；')}。default 套、装饰图、字体不会被删除；文件删除不可撤销。继续吗？`,
        { title: '清空并上传', confirmText: '继续', danger: true }
      );
      if (!ok) return;
      progress.textContent = '正在清空成员媒体…';
      await request('/media/purge', {
        method: 'POST',
        body: { photos: purgePhotos, music: purgeMusic, dryRun: false },
      });
      purgeNote = '；已清空旧媒体';
      await loadMedia();
      await loadExtras();
    } catch (error) {
      if (error.status === 401) return showLogin('登录已过期，请重新登录');
      progress.textContent = '';
      return showError(error);
    }
  } else if (!await confirmDialog(`将上传 ${ready.length} 个文件${overwrite ? '（同名文件直接覆盖）' : '（遇到同名文件会跳过）'}，继续吗？`, { title: '批量上传', confirmText: '开始上传' })) {
    return;
  }

  batchUploading = true;
  renderBatchPlan();
  let done = 0;
  let skipped = 0;
  let failed = 0;

  for (const [index, item] of ready.entries()) {
    progress.textContent = `上传中 ${index + 1}/${ready.length}：${item.file.name}`;
    try {
      if (item.kind === 'extra') {
        await uploadExtraFor(item.studentId, item.pageKey, item.name, item.file, overwrite);
      } else {
        await upload({ kind: item.kind, dir: item.dir, name: item.name, file: item.file, overwrite });
      }
      item.status = 'done';
      item.message = '';
      done += 1;
    } catch (error) {
      if (error.status === 409) {
        item.status = 'skipped';
        item.message = '同名文件已存在（想覆盖请勾选上方选项后重传）';
        skipped += 1;
      } else if (error.status === 401) {
        batchUploading = false;
        renderBatchPlan();
        return showLogin('登录已过期，请重新登录');
      } else {
        item.status = 'error';
        item.message = error.message;
        failed += 1;
      }
    }
    renderBatchPlan();
  }

  batchUploading = false;
  progress.textContent = `完成：成功 ${done} 个`
    + (skipped ? `，跳过 ${skipped} 个` : '')
    + (failed ? `，失败 ${failed} 个` : '')
    + purgeNote;
  renderBatchPlan();
  await loadMedia();
  await loadExtras();
});

/* ---------- 导入 / 导出 ---------- */

function renderPreview(data) {
  const box = $('#previewBox');
  box.textContent = '';
  if (data.replace && data.replace.requested) {
    box.append(el('p', 'msg error',
      `覆盖导入：提交后将先删除现有 ${data.replace.existingTotal} 名成员，其中 ${data.replace.deleting} 人不在本次文件里；文件里还有 ${data.replace.errorRows} 行无法解析或校验失败，需先修好才能提交。`));
  }
  const counts = data.counts;
  box.append(el('p', 'msg ok', `共 ${counts.total} 行：新增 ${counts.insert} · 更新 ${counts.update} · 无变化 ${counts.unchanged} · 错误 ${counts.error}`));

  const items = el('div', 'preview-items');
  for (const item of data.items) {
    const row = el('div', 'preview-item');
    row.append(el('span', 'muted', `第 ${item.line} 行`));
    row.append(el('span', null, `${item.studentId || '—'} ${item.name || ''}`.trim()));
    row.append(el('span', `badge ${item.action}`, { insert: '新增', update: '更新', unchanged: '无变化', error: '错误' }[item.action] || item.action));
    if (item.changedFields && item.changedFields.length) row.append(el('span', 'muted', `改动：${item.changedFields.join('、')}`));
    if (item.error) row.append(el('span', 'msg error', item.error));
    items.append(row);
  }
  box.append(items);
  if (data.truncated) box.append(el('p', 'muted', `（只展示前 ${data.items.length} 行）`));
  for (const error of data.parseErrors || []) {
    box.append(el('p', 'msg error', `第 ${error.line} 行解析失败：${error.message}`));
  }
  if (data.sheetName) box.append(el('p', 'muted', `工作表：${data.sheetName}`));
}

function hasChanges(data) {
  return data.counts.insert + data.counts.update > 0;
}

$('#previewTextBtn').addEventListener('click', async () => {
  const text = $('#importText').value;
  if (!text.trim()) return await alertDialog('请先粘贴内容');
  const replace = $('#importReplaceRoster').checked;
  try {
    const data = await request('/import/text/preview', { method: 'POST', body: { text, replace } });
    state.preview = { source: 'text', text, file: null, replace, replaceInfo: data.replace };
    renderPreview(data);
    $('#commitTextBtn').disabled = !hasChanges(data);
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

$('#commitTextBtn').addEventListener('click', async () => {
  if (state.preview.source !== 'text') return;
  if ($('#importText').value !== state.preview.text) {
    return await alertDialog('内容在预览后又被改过，请重新预览再导入');
  }
  const replace = $('#importReplaceRoster').checked;
  if (replace !== state.preview.replace) {
    return await alertDialog('覆盖选项在预览后变了，请重新预览再导入');
  }
  const warning = replace
    ? `确认先清空全部现有成员（其中 ${state.preview.replaceInfo ? state.preview.replaceInfo.deleting : 0} 人不在本次文件里），再写入预览中的 ${state.preview.replaceInfo ? state.preview.replaceInfo.matched : 0} 条记录吗？`
    : '确认按预览结果写入数据库吗？';
  if (!await confirmDialog(warning, { title: replace ? '覆盖导入名单' : '确认导入', confirmText: replace ? '清空并写入' : '写入数据库', danger: replace })) return;
  try {
    const result = await request('/import/text', { method: 'POST', body: { text: state.preview.text, replace } });
    $('#commitTextBtn').disabled = true;
    await loadStudents();
    await loadMedia();
    const summary = `导入完成：写入 ${result.imported} 条，无变化 ${result.unchanged} 条，跳过 ${result.skipped.length} 条`
      + (result.cleared ? `；已清空旧名单 ${result.cleared} 人` : '');
    toast(result.undo ? summary : `${summary}（本次改动不可撤销）`, result.undo ? undoToast(result.undo) : {});
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

$('#excelFile').addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  $('#excelFileName').textContent = file ? file.name : '';
  $('#commitExcelBtn').disabled = true; // 换了文件必须重新预览
});

$('#previewExcelBtn').addEventListener('click', async () => {
  const input = $('#excelFile');
  const file = input.files && input.files[0];
  if (!file) return await alertDialog('请先选择 .xlsx 文件');
  const replace = $('#importReplaceRoster').checked;
  try {
    const data = await request(`/import/xlsx/preview${replace ? '?replace=1' : ''}`, {
      method: 'POST',
      raw: true,
      headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
      body: await file.arrayBuffer(),
    });
    state.preview = { source: 'xlsx', text: '', file, replace, replaceInfo: data.replace };
    renderPreview(data);
    $('#commitExcelBtn').disabled = !hasChanges(data);
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

$('#commitExcelBtn').addEventListener('click', async () => {
  const file = state.preview.file;
  if (state.preview.source !== 'xlsx' || !file) return;
  const replace = $('#importReplaceRoster').checked;
  if (replace !== state.preview.replace) {
    return await alertDialog('覆盖选项在预览后变了，请重新预览再导入');
  }
  const warning = replace
    ? `确认先清空全部现有成员（其中 ${state.preview.replaceInfo ? state.preview.replaceInfo.deleting : 0} 人不在本次文件里），再写入预览中的 ${state.preview.replaceInfo ? state.preview.replaceInfo.matched : 0} 条记录吗？`
    : '确认按预览结果写入数据库吗？';
  if (!await confirmDialog(warning, { title: replace ? '覆盖导入名单' : '确认导入', confirmText: replace ? '清空并写入' : '写入数据库', danger: replace })) return;
  try {
    const result = await request(`/import/xlsx${replace ? '?replace=1' : ''}`, {
      method: 'POST',
      raw: true,
      headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
      body: await file.arrayBuffer(),
    });
    $('#commitExcelBtn').disabled = true;
    await loadStudents();
    await loadMedia();
    const summary = `导入完成：写入 ${result.imported} 条，无变化 ${result.unchanged} 条，跳过 ${result.skipped.length} 条`
      + (result.cleared ? `；已清空旧名单 ${result.cleared} 人` : '');
    toast(result.undo ? summary : `${summary}（本次改动不可撤销）`, result.undo ? undoToast(result.undo) : {});
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

// 覆盖选项变了，旧预览不再可信，必须重新预览
$('#importReplaceRoster').addEventListener('change', () => {
  $('#commitTextBtn').disabled = true;
  $('#commitExcelBtn').disabled = true;
});

/* ---------- 年度归档 ---------- */

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
}

async function loadArchives() {
  const data = await request('/archives');
  state.archives = data.items || [];
  renderArchives();
  if (!$('#archiveYear').value) $('#archiveYear').value = state.reportYear || '';
  if (!$('#archiveSeason').value) $('#archiveSeason').value = state.reportSeason || 'fall';
}

function renderArchives() {
  const box = $('#archiveList');
  box.textContent = '';
  if (state.archives.length === 0) {
    box.append(el('p', 'muted', '还没有归档快照。先选年份和春季/秋季学期，再点上方按钮生成一份。'));
    return;
  }
  for (const item of state.archives) {
    const counts = item.counts || {};
    const version = Number(item.version) || 1;
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('strong', null, `${item.reportTerm || `${item.year} 年`} · v${version}`));
    const sharedFiles = (counts.defaultSetFiles || 0) + (counts.decorFiles || 0) + (counts.fontFiles || 0);
    const detail = [
      `${counts.students || 0} 人`,
      `照片 ${counts.imageFiles || 0} 张 + 附加 ${counts.extraFiles || 0} 张`,
      `音乐 ${counts.musicFiles || 0} 首`,
      `活动 ${counts.activities || 0} 场 / ${counts.activityFiles || 0} 张`,
    ];
    if (version >= 2) {
      detail.push(`主题 ${counts.themes || 0} / 页面 ${counts.pages || 0} / 共享素材 ${sharedFiles} 个`);
    } else {
      detail.push('不含主题/页面/设置/共享素材');
    }
    detail.push(formatBytes(item.size));
    main.append(el('span', 'muted', detail.join(' · ')));
    main.append(el('span', 'muted', `生成于 ${item.createdAt ? new Date(item.createdAt).toLocaleString('zh-CN') : '—'}`));
    const actions = el('div', 'row-actions');
    const download = el('a', 'ghost', '下载');
    download.href = `${API}/archives/${encodeURIComponent(item.key)}/download`;
    actions.append(download);
    actions.append(button('恢复', 'ghost', () => openYearRestore(item.key)));
    actions.append(button('删除', 'danger', () => removeArchive(item.key)));
    row.append(main, actions);
    box.append(row);
  }
}

async function createArchive() {
  const year = $('#archiveYear').value.trim();
  const season = $('#archiveSeason').value;
  if (!/^\d{4}$/.test(year)) return alertDialog('年份需为四位数字（2000–2100）');
  const message = $('#archiveMessage');
  const btn = $('#createArchiveBtn');
  message.textContent = '正在打包名单与成员媒体，请勿关闭页面…';
  btn.disabled = true;
  try {
    let result;
    try {
      result = await request('/archives', { method: 'POST', body: { year, season } });
    } catch (error) {
      if (error.status !== 409) throw error;
      const label = `${year} 年${season === 'spring' ? '春季' : '秋季'}学期`;
      const overwrite = await confirmDialog(`${label}的归档已存在。覆盖后旧快照会被永久删除，继续吗？`, {
        title: '覆盖归档', confirmText: '覆盖旧快照', danger: true,
      });
      if (!overwrite) {
        message.textContent = '';
        return;
      }
      result = await request('/archives', { method: 'POST', body: { year, season, overwrite: true } });
    }
    message.textContent = `已生成 ${result.reportTerm || `${result.year} 年`}归档（${formatBytes(result.size)}）。`;
    toast('归档已生成');
    await loadArchives();
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    message.textContent = '';
    showError(error);
  } finally {
    btn.disabled = false;
  }
}

async function removeArchive(key) {
  const ok = await confirmDialog(`删除这个归档包？快照文件会被永久删除，无法撤销。`, {
    title: '删除归档', confirmText: '删除', danger: true,
  });
  if (!ok) return;
  try {
    await request(`/archives/${encodeURIComponent(key)}`, { method: 'DELETE' });
    toast('已删除归档');
    await loadArchives();
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

function uploadArchiveFile(file) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API}/archives/upload?filename=${encodeURIComponent(file.name)}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/zip');
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      $('#archiveUploadProgress').textContent = `上传中 ${Math.round(event.loaded / event.total * 100)}%（${formatBytes(event.loaded)} / ${formatBytes(event.total)}）`;
    };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      const error = new Error((data && data.error) || `上传失败（${xhr.status}）`);
      error.status = xhr.status;
      reject(error);
    };
    xhr.onerror = () => reject(new Error('上传中断，请检查网络后重试'));
    xhr.send(file);
  });
}

async function openYearRestore(key) {
  try {
    const preview = await request(`/archives/${encodeURIComponent(key)}/preview`);
    state.restore = { type: 'year', key, preview };
    renderRestoreBox();
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

function renderRestoreBox() {
  const restore = state.restore;
  if (!restore) {
    $('#restoreCard').hidden = true;
    return;
  }
  const preview = restore.preview || {};
  const incoming = preview.incoming || {};
  const current = preview.current || {};
  const photos = current.photos || {};
  const music = current.music || {};
  const activityPhotos = current.activityPhotos || {};
  const version = Number(incoming.version) || 1;
  const v2 = version >= 2 && Boolean(incoming.hasSiteConfig);
  const archiveTerm = preview.source ? preview.source.reportTerm || `${preview.source.year} 年` : '';
  const sharedFiles = (incoming.defaultSetFiles || 0) + (incoming.decorFiles || 0) + (incoming.fontFiles || 0);
  $('#restoreCard').hidden = false;
  $('#restoreSummary').textContent = v2
    ? `归档 v2 ${archiveTerm}：${incoming.students || 0} 人 · 照片 ${(incoming.imageFiles || 0) + (incoming.extraFiles || 0)} 个 · 音乐 ${incoming.musicFiles || 0} 个 · 活动 ${incoming.activities || 0} 场（${incoming.activityFiles || 0} 张照片）· 主题 ${incoming.themes || 0} 个 / 页面 ${incoming.pages || 0} 个 / 共享素材 ${sharedFiles} 个；当前 ${current.students || 0} 人 · ${current.themes || 0} 个主题 / ${current.pages || 0} 个页面 · 照片 ${photos.files || 0} 个 · 音乐 ${music.files || 0} 个 · 活动 ${current.activities || 0} 场（${activityPhotos.files || 0} 张照片）。`
    : `归档 v1 ${archiveTerm}：${incoming.students || 0} 人 · 照片 ${(incoming.imageFiles || 0) + (incoming.extraFiles || 0)} 个 · 音乐 ${incoming.musicFiles || 0} 个 · 活动 ${incoming.activities || 0} 场（${incoming.activityFiles || 0} 张照片）；当前 ${current.students || 0} 人 · 照片 ${photos.files || 0} 个 · 音乐 ${music.files || 0} 个 · 活动 ${current.activities || 0} 场（${activityPhotos.files || 0} 张照片）。v1 包不含主题、页面、设置与共享素材。`;
  const warnings = preview.warnings || [];
  $('#restoreWarnings').textContent = warnings.join('；');
  $('#restoreWarnings').hidden = warnings.length === 0;
  $('#restoreKeepLabel').hidden = restore.type !== 'upload';
  $('#restoreKeep').checked = restore.type === 'upload';
  $('#restoreRoster').checked = true;
  $('#restorePhotos').checked = true;
  $('#restoreMusic').checked = true;
  const timelineSupported = Boolean(incoming.hasTimeline);
  const timelineInput = $('#restoreTimeline');
  if (timelineInput) {
    timelineInput.disabled = !timelineSupported;
    timelineInput.checked = timelineSupported;
  }
  for (const id of ['restoreThemes', 'restorePages', 'restoreSettings', 'restoreShared']) {
    const input = $(`#${id}`);
    if (!input) continue;
    input.disabled = !v2;
    input.checked = v2;
    const label = input.closest('label');
    if (label) label.title = v2 ? '' : 'v1 归档包不含主题、页面、设置与共享素材';
  }
  $('#restoreSetYear').checked = true;
  $('#restoreMessage').hidden = true;
  $('#restoreConfirmBtn').disabled = false;
  $('#restoreCard').scrollIntoView({ block: 'nearest' });
}

async function cancelRestore() {
  const restore = state.restore;
  state.restore = null;
  $('#restoreCard').hidden = true;
  $('#archiveUploadProgress').textContent = '';
  $('#archiveUploadName').textContent = '';
  if (restore && restore.type === 'upload') {
    try { await request(`/archives/upload/${encodeURIComponent(restore.token)}`, { method: 'DELETE' }); } catch {}
  }
}

async function confirmRestore() {
  const restore = state.restore;
  if (!restore) return;
  const readToggle = (id) => {
    const input = $(`#${id}`);
    return Boolean(input && input.checked && !input.disabled);
  };
  const categories = {
    roster: readToggle('restoreRoster'),
    photos: readToggle('restorePhotos'),
    music: readToggle('restoreMusic'),
    timeline: readToggle('restoreTimeline'),
    themes: readToggle('restoreThemes'),
    pages: readToggle('restorePages'),
    settings: readToggle('restoreSettings'),
    shared: readToggle('restoreShared'),
  };
  if (!categories.roster && !categories.photos && !categories.music && !categories.timeline
    && !categories.themes && !categories.pages && !categories.settings && !categories.shared) {
    return alertDialog('至少选择名单、照片、音乐、活动总览、主题、页面、设置、共享素材中的一类');
  }
  const setReportTerm = $('#restoreSetYear').checked;
  const keep = restore.type === 'upload' && $('#restoreKeep').checked;
  const preview = restore.preview || {};
  const incoming = preview.incoming || {};
  const current = preview.current || {};
  const parts = [];
  if (categories.roster) parts.push(`清空现有 ${current.students || 0} 名成员并写入 ${incoming.students || 0} 人（所有成员会被注销登录）`);
  if (categories.photos) {
    parts.push(`清空当前 ${((current.photos || {}).files) || 0} 个成员照片文件并写入 ${(incoming.imageFiles || 0) + (incoming.extraFiles || 0)} 个`);
  }
  if (categories.music) parts.push(`清空当前 ${((current.music || {}).files) || 0} 首成员音乐并写入 ${incoming.musicFiles || 0} 首`);
  if (categories.timeline) {
    parts.push(`清空当前 ${current.activities || 0} 场活动与 ${((current.activityPhotos || {}).files) || 0} 张活动照片，写入 ${incoming.activities || 0} 场与 ${incoming.activityFiles || 0} 张`);
  }
  if (categories.themes) parts.push(`清空当前 ${current.themes || 0} 个主题并写入 ${incoming.themes || 0} 个`);
  if (categories.pages) parts.push(`清空当前 ${current.pages || 0} 个页面并写入 ${incoming.pages || 0} 个（成员隐藏页设置会自动适配）`);
  if (categories.settings) parts.push('覆盖学期 / 登录页 / 默认入会日等站点设置（迁移标记保持不动）');
  if (categories.shared) {
    parts.push(`替换默认背景套 ${incoming.defaultSetFiles || 0} 张、装饰图 ${incoming.decorFiles || 0} 张与字体 ${incoming.fontFiles || 0} 个`);
  }
  if (setReportTerm) parts.push(`把学期改为 ${preview.source ? preview.source.reportTerm : ''}`);

  const ok = await confirmDialog(`将执行：${parts.join('；')}。文件操作不可撤销，继续吗？`, {
    title: '恢复归档', confirmText: '开始恢复', danger: true,
  });
  if (!ok) return;

  $('#restoreConfirmBtn').disabled = true;
  $('#restoreMessage').hidden = true;
  try {
    const body = {
      ...categories,
      setReportTerm,
      keep,
      overwrite: false,
    };
    if (restore.type === 'upload') body.token = restore.token;
    else body.termKey = restore.key;

    let result;
    try {
      result = await request('/archives/restore', { method: 'POST', body });
    } catch (error) {
      if (error.status !== 409 || !keep) throw error;
      const overwrite = await confirmDialog('该学期的归档已存在，覆盖旧快照后继续？', {
        title: '覆盖归档', confirmText: '覆盖并恢复', danger: true,
      });
      if (!overwrite) throw error;
      result = await request('/archives/restore', { method: 'POST', body: { ...body, overwrite: true } });
    }

    state.restore = null;
    $('#restoreCard').hidden = true;
    $('#archiveUploadProgress').textContent = '';
    const roster = result.categories.roster || {};
    const photos = result.categories.photos || {};
    const music = result.categories.music || {};
    const timelineCategory = result.categories.timeline || {};
    const themesCategory = result.categories.themes || {};
    const pagesCategory = result.categories.pages || {};
    const settingsCategory = result.categories.settings || {};
    const sharedCategory = result.categories.shared || {};
    const summary = [
      categories.roster ? `名单 ${roster.inserted || 0} 人` : '',
      categories.photos ? `照片 ${photos.files || 0} 个` : '',
      categories.music ? `音乐 ${music.files || 0} 首` : '',
      categories.timeline ? `活动 ${timelineCategory.activities || 0} 场 / 照片 ${timelineCategory.files || 0} 张` : '',
      categories.themes ? `主题 ${themesCategory.restored || 0} 个` : '',
      categories.pages ? `页面 ${pagesCategory.restored || 0} 个` : '',
      categories.settings ? `设置 ${settingsCategory.keys || 0} 项` : '',
      categories.shared ? `共享素材 ${(sharedCategory.defaultSetFiles || 0) + (sharedCategory.decorFiles || 0) + (sharedCategory.fontFiles || 0)} 个` : '',
    ].filter(Boolean).join(' · ');
    toast(`恢复完成：${summary}${roster.sessionsRemoved ? `；${roster.sessionsRemoved} 个成员会话已注销` : ''}`);
    const warnings = result.warnings || [];
    $('#archiveMessage').textContent = warnings.length > 0 ? `恢复完成，注意：${warnings.join('；')}` : '';
    await loadStudents();
    await loadMedia();
    await loadExtras();
    await loadTimelineActivities();
    await loadArchives();
    const needsMeta = result.setReportTerm || categories.settings || categories.pages || categories.themes;
    if (needsMeta) {
      state.meta = await request('/meta');
      state.reportYear = state.meta.reportYear || '';
      state.reportSeason = state.meta.reportSeason || 'fall';
      $('#reportYearInput').value = state.reportYear;
      $('#reportSeason').value = state.reportSeason;
      $('#archiveYear').value = state.reportYear;
      $('#archiveSeason').value = state.reportSeason;
    }
    if (categories.themes) {
      try {
        await loadThemes();
        await loadThemeFonts();
      } catch {}
    }
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    if (error.status === 410) {
      state.restore = null;
      $('#restoreCard').hidden = true;
    }
    $('#restoreMessage').textContent = error.message;
    $('#restoreMessage').hidden = false;
  } finally {
    $('#restoreConfirmBtn').disabled = false;
  }
}

$('#createArchiveBtn').addEventListener('click', createArchive);
$('#refreshArchivesBtn').addEventListener('click', () => loadArchives().catch(showError));
$('#archiveUploadInput').addEventListener('change', () => {
  const selected = $('#archiveUploadInput').files && $('#archiveUploadInput').files[0];
  $('#archiveUploadName').textContent = selected ? selected.name : '';
  if (selected) $('#archiveUploadProgress').textContent = '';
});
$('#uploadArchiveBtn').addEventListener('click', async () => {
  const input = $('#archiveUploadInput');
  const file = input.files && input.files[0];
  if (!file) return alertDialog('请先选择归档 zip');
  const btn = $('#uploadArchiveBtn');
  btn.disabled = true;
  $('#archiveUploadName').textContent = file.name;
  $('#archiveUploadProgress').textContent = '正在上传…';
  try {
    const data = await uploadArchiveFile(file);
    state.restore = { type: 'upload', token: data.token, preview: data.preview };
    renderRestoreBox();
    $('#archiveUploadProgress').textContent = '上传完成，请确认恢复选项。';
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    $('#archiveUploadProgress').textContent = '';
    $('#archiveUploadName').textContent = '';
    showError(error);
  } finally {
    btn.disabled = false;
    input.value = '';
  }
});
$('#restoreConfirmBtn').addEventListener('click', confirmRestore);
$('#restoreCancelBtn').addEventListener('click', cancelRestore);

/* ---------- 外观 / 主题 ---------- */

const FALLBACK_FONT = 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
const DEFAULT_THEME_CONFIG = {
  base: { text: '#f4f7ff', accent: '#7dd3fc', accent2: '#bcd6ff', scrim: 0.45, scrimColor: '#060a14', pillBg: '#f4f7ff', pillBorder: '#f4f7ff', pillText: '#f4f7ff', exitBg: '#f4f7ff', exitBorder: '#f4f7ff', exitText: '#f4f7ff', exitFont: null, bgFade: 5 },
  fonts: { display: null, body: null },
  motion: { notes: true, ambient: true, sparks: true, ring: true },
  pages: {},
  layout: {},
};

const DEFAULT_LOGIN_STYLE = {
  bgStart: '#0d1b3e',
  bgEnd: '#233a86',
  accent: '#7dd3fc',
  buttonStart: '#60a5fa',
  text: '#f4f7ff',
  scrimColor: '#060a14',
  scrim: 0.45,
  bgImage: '',
  inputBg: '#f4f7ff',
  inputBorder: '#f4f7ff',
  inputPlaceholder: '#f4f7ff',
  inputFont: null,
  font: null,
  bgFade: 5,
};

const DEFAULT_LOADER_STYLE = {
  title: '',
  maskColor: '#060a14',
  maskOpacity: 0.55,
  cardColor: '#0a101c',
  cardOpacity: 0.82,
  trackColor: '',
  trackOpacity: 0.16,
  barFrom: '',
  barTo: '',
  textColor: '',
  barHeight: 3,
  barRadius: 50,
  barWidth: 240,
  showPercent: true,
  showBytes: true,
};

const loadedPreviewFonts = new Set();

// 页面键 → 面板里显示的名字（值仍是 data-bg 的键）
function pageName(key) {
  const page = ((state.meta && state.meta.pages) || []).find(item => item.key === key);
  return page ? page.title : key;
}

function renderThemePageOptions() {
  const select = $('#t_page');
  if (!select) return;
  const previous = select.value;
  select.textContent = '';
  for (const key of ((state.meta && state.meta.pageKeys) || [])) {
    select.append(new Option(pageName(key), key));
  }
  if (previous && ((state.meta && state.meta.pageKeys) || []).includes(previous)) select.value = previous;
}

function defaultThemeConfig() {
  return JSON.parse(JSON.stringify(DEFAULT_THEME_CONFIG));
}

function themeById(id) {
  return state.themes.find(theme => theme.id === id) || null;
}

function showThemeMessage(text) {
  for (const id of ['themeMessage', 'layoutMessage']) {
    const message = $(`#${id}`);
    if (!message) continue;
    message.textContent = text;
    message.hidden = false;
  }
}

function hideThemeMessages() {
  for (const id of ['themeMessage', 'layoutMessage']) {
    const message = $(`#${id}`);
    if (message) message.hidden = true;
  }
}

async function loadThemes() {
  const data = await request('/themes');
  state.themes = data.items || [];
  if (!state.themes.some(theme => theme.id === state.themeEditingId)) {
    const fallback = state.themes.find(theme => theme.isDefault) || state.themes[0];
    state.themeEditingId = fallback ? fallback.id : '';
  }
  renderThemeSelects();
  renderThemeEditor();
  if (state.students.length > 0) renderStudents(); // 主题名加载后刷新成员卡片上的标签
}

async function loadThemeFonts() {
  state.themeFonts = await request('/themes/fonts');
  renderFontOptions();
  renderFontLibrary();
  renderLoginFontOptions();
  // 字体就绪后重新应用一次，右侧预览不会停在系统默认字体
  if (state.themeDraft) updateThemePreview();
  if (isLayoutMode()) renderLayoutEditor();
}

function renderThemeSelects() {
  const current = {
    themeSelect: state.themeEditingId,
    themeAssignSelect: $('#themeAssignSelect').value,
    f_theme: $('#f_theme').value,
  };
  for (const [id, value] of Object.entries(current)) {
    const select = $(`#${id}`);
    select.textContent = '';
    if (id !== 'themeSelect') select.append(new Option('默认主题', ''));
    for (const theme of state.themes) {
      select.append(new Option(`${theme.name}${theme.isDefault ? '（默认）' : ''}`, theme.id));
    }
    if (value) select.value = value;
  }
  $('#themeSelect').value = state.themeEditingId;
}

function renderPreviewStudentSelect() {
  const select = $('#previewStudent');
  if (!select) return;
  const current = select.value || state.previewStudentId;
  select.textContent = '';
  for (const item of state.students) {
    select.append(new Option(`${item.name}（${item.studentId}）`, item.studentId));
  }
  if (current && [...select.options].some(option => option.value === current)) select.value = current;
  else if (select.options.length > 0) select.selectedIndex = 0;
  state.previewStudentId = select.value || '';
}

function setColorInputs(name, value) {
  if (!value) return;
  $(`#t_${name}`).value = value;
  $(`#t_${name}Hex`).value = value.toUpperCase();
}

function renderThemeEditor() {
  const theme = themeById(state.themeEditingId);
  const form = $('#themeForm');
  form.querySelectorAll('input, select, button, textarea').forEach((node) => { node.disabled = !theme; });
  if (!theme) {
    state.themeDraft = null;
    $('#themeMeta').textContent = '还没有主题，点「新建」创建一个';
    layoutHistoryReset();
    return;
  }

  state.themeDraft = JSON.parse(JSON.stringify(theme.config));
  layoutHistoryReset();
  const config = state.themeDraft;
  $('#t_name').value = theme.name;
  setColorInputs('text', config.base.text || '#f4f7ff');
  setColorInputs('pillBg', config.base.pillBg || config.base.pill || '#f4f7ff');
  setColorInputs('pillBorder', config.base.pillBorder || config.base.pill || '#f4f7ff');
  setColorInputs('pillText', config.base.pillText || config.base.pill || '#f4f7ff');
  setColorInputs('exitBg', config.base.exitBg || '#f4f7ff');
  setColorInputs('exitBorder', config.base.exitBorder || '#f4f7ff');
  setColorInputs('exitText', config.base.exitText || '#f4f7ff');
  setColorInputs('accent', config.base.accent);
  setColorInputs('accent2', config.base.accent2);
  setColorInputs('scrimColor', config.base.scrimColor);
  $('#t_scrim').value = String(config.base.scrim);
  $('#t_scrimValue').textContent = Number(config.base.scrim).toFixed(2);
  $('#t_bgFade').value = String(config.base.bgFade ?? 5);
  $('#t_bgFadeValue').textContent = `${config.base.bgFade ?? 5}%`;
  $('#t_notes').checked = config.motion.notes !== false;
  $('#t_sparks').checked = (config.motion.sparks ?? config.motion.ambient) !== false;
  $('#t_ring').checked = (config.motion.ring ?? config.motion.ambient) !== false;

  renderThemePageOptions();
  renderPageFields();

  renderFontOptions();
  renderFontLibrary();
  renderPageOverrides();
  updateThemePreview();

  const usage = theme.isDefault ? '默认主题' : `使用 ${theme.usage} 人`;
  $('#themeMeta').textContent = `${theme.name} · ${usage}${theme.invalid ? ' · 配置损坏，已按默认值读取' : ''}`;

  if (state.themeMode === 'layout') renderLayoutEditor();
}

function setDraftColor(name, value) {
  if (!state.themeDraft || !/^#[0-9a-fA-F]{6}$/.test(value)) return;
  state.themeDraft.base[name] = value.toLowerCase();
  updateThemePreview();
}

for (const name of ['text', 'pillBg', 'pillBorder', 'pillText', 'exitBg', 'exitBorder', 'exitText', 'accent', 'accent2', 'scrimColor']) {
  $(`#t_${name}`).addEventListener('input', (event) => {
    $(`#t_${name}Hex`).value = event.target.value.toUpperCase();
    setDraftColor(name, event.target.value);
  });
  $(`#t_${name}Hex`).addEventListener('input', (event) => {
    const value = event.target.value.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(value)) return;
    $(`#t_${name}`).value = value;
    setDraftColor(name, value);
  });
}

$('#t_scrim').addEventListener('input', (event) => {
  if (!state.themeDraft) return;
  const value = Number(event.target.value);
  state.themeDraft.base.scrim = Math.round(value * 100) / 100;
  $('#t_scrimValue').textContent = value.toFixed(2);
  updateThemePreview();
});
$('#t_bgFade').addEventListener('input', (event) => {
  if (!state.themeDraft) return;
  state.themeDraft.base.bgFade = Number(event.target.value);
  $('#t_bgFadeValue').textContent = `${event.target.value}%`;
});

$('#t_notes').addEventListener('change', (event) => {
  if (!state.themeDraft) return;
  state.themeDraft.motion.notes = event.target.checked;
  updateThemePreview();
});

$('#t_sparks').addEventListener('change', (event) => {
  if (!state.themeDraft) return;
  state.themeDraft.motion.sparks = event.target.checked;
  state.themeDraft.motion.ambient = state.themeDraft.motion.sparks !== false && state.themeDraft.motion.ring !== false;
  updateThemePreview();
});

$('#t_ring').addEventListener('change', (event) => {
  if (!state.themeDraft) return;
  state.themeDraft.motion.ring = event.target.checked;
  state.themeDraft.motion.ambient = state.themeDraft.motion.sparks !== false && state.themeDraft.motion.ring !== false;
  updateThemePreview();
});

function renderPageFields() {
  if (!state.themeDraft) return;
  const override = (state.themeDraft.pages || {})[$('#t_page').value] || {};
  $('#t_pageAccent').value = override.accent || '';
  $('#t_pageAccent2').value = override.accent2 || '';
  $('#t_pagePillBg').value = override.pillBg || override.pill || '';
  $('#t_pagePillBorder').value = override.pillBorder || override.pill || '';
  $('#t_pagePillText').value = override.pillText || override.pill || '';
  $('#t_pageScrimColor').value = override.scrimColor || '';
  $('#t_pageScrim').value = typeof override.scrim === 'number' ? String(override.scrim) : '';
}

$('#t_page').addEventListener('change', renderPageFields);

$('#t_pageSave').addEventListener('click', () => {
  if (!state.themeDraft) return;
  const key = $('#t_page').value;
  if (!key) return;
  const accent = $('#t_pageAccent').value.trim();
  const accent2 = $('#t_pageAccent2').value.trim();
  const pillBg = $('#t_pagePillBg').value.trim();
  const pillBorder = $('#t_pagePillBorder').value.trim();
  const pillText = $('#t_pagePillText').value.trim();
  const scrimColor = $('#t_pageScrimColor').value.trim();
  const scrimRaw = $('#t_pageScrim').value.trim();
  for (const value of [accent, accent2, pillBg, pillBorder, pillText, scrimColor]) {
    if (value && !/^#[0-9a-fA-F]{6}$/.test(value)) return showThemeMessage('页面颜色需为 #RRGGBB');
  }
  const override = {};
  if (accent) override.accent = accent.toLowerCase();
  if (accent2) override.accent2 = accent2.toLowerCase();
  if (pillBg) override.pillBg = pillBg.toLowerCase();
  if (pillBorder) override.pillBorder = pillBorder.toLowerCase();
  if (pillText) override.pillText = pillText.toLowerCase();
  if (scrimColor) override.scrimColor = scrimColor.toLowerCase();
  if (scrimRaw !== '') {
    const scrim = Number(scrimRaw);
    if (!Number.isFinite(scrim) || scrim < 0 || scrim > 0.9) return showThemeMessage('页面暗层强度需在 0–0.9 之间');
    override.scrim = Math.round(scrim * 100) / 100;
  }
  if (Object.keys(override).length === 0) delete state.themeDraft.pages[key];
  else state.themeDraft.pages[key] = override;
  $('#themeMessage').hidden = true;
  renderPageOverrides();
  updateThemePreview();
  toast(`已保存「${pageName(key)}」的单独设置，记得保存主题`, { type: 'info' });
});

$('#t_pageClear').addEventListener('click', () => {
  if (!state.themeDraft) return;
  const key = $('#t_page').value;
  if (!key) return;
  delete state.themeDraft.pages[key];
  renderPageFields();
  renderPageOverrides();
  updateThemePreview();
  toast(`「${pageName(key)}」已恢复为全局设置`, { type: 'info' });
});

function renderPageOverrides() {
  const box = $('#t_pageList');
  box.textContent = '';
  if (!state.themeDraft) return;
  const pages = state.themeDraft.pages || {};
  const keys = Object.keys(pages);
  if (keys.length === 0) {
    box.append(el('p', 'muted', '还没有单独调整的页面'));
    return;
  }
  for (const key of keys) {
    const override = pages[key];
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('strong', null, pageName(key)));
    const parts = [];
    if (override.accent) parts.push(`装饰 ${override.accent}`);
    if (override.accent2) parts.push(`数字 ${override.accent2}`);
    if (override.pillBg) parts.push(`胶囊底色 ${override.pillBg}`);
    if (override.pillBorder) parts.push(`胶囊边框 ${override.pillBorder}`);
    if (override.pillText) parts.push(`胶囊文字 ${override.pillText}`);
    if (typeof override.scrim === 'number') parts.push(`压暗 ${override.scrim}`);
    if (override.scrimColor) parts.push(`压暗色 ${override.scrimColor}`);
    main.append(el('span', 'muted', parts.join(' · ') || '（空覆盖）'));

    const actions = el('div', 'row-actions');
    actions.append(button('删除', 'danger', () => {
      delete state.themeDraft.pages[key];
      renderPageOverrides();
      updateThemePreview();
    }));
    row.append(main, actions);
    box.append(row);
  }
}

function uploadedFonts() {
  return (state.themeFonts && state.themeFonts.uploads) || [];
}

function fontUrlFor(choice, slot) {
  if (!choice) return null;
  if (choice === 'custom') {
    const legacy = state.themeFonts && state.themeFonts.custom && state.themeFonts.custom[slot];
    return legacy ? legacy.url : null;
  }
  const preset = ((state.themeFonts && state.themeFonts.presets) || []).find(item => item.id === choice);
  if (preset) return preset.url;
  const upload = uploadedFonts().find(item => item.id === choice);
  return upload ? upload.url : null;
}

function renderFontOptions() {
  // 字体列表还没加载时不要渲染：此时预设为空，会把主题里已选的字体误判成已删除
  if (!state.themeDraft || !state.themeFonts) return;
  const presets = state.themeFonts.presets || [];
  const uploads = uploadedFonts();
  for (const slot of ['display', 'body']) {
    const select = $(slot === 'display' ? '#t_fontDisplay' : '#t_fontBody');
    const current = state.themeDraft.fonts[slot] || '';
    select.textContent = '';
    select.append(new Option('系统默认', ''));
    for (const preset of presets) select.append(new Option(preset.name, preset.id));
    if (uploads.length > 0) {
      const group = document.createElement('optgroup');
      group.label = '上传字体';
      for (const font of uploads) group.append(new Option(font.name, font.id));
      select.append(group);
    }
    // 旧主题可能还选着 'custom'，保留一个可见选项，避免一打开就被清空
    if (current === 'custom') select.append(new Option('自定义（旧槽位）', 'custom'));
    select.value = current;
    if (select.value !== current) {
      // 字体文件可能被删除：回退系统默认
      select.value = '';
      state.themeDraft.fonts[slot] = null;
    }
  }

  const exitSelect = $('#t_fontExit');
  const exitCurrent = state.themeDraft.base.exitFont || '';
  exitSelect.textContent = '';
  exitSelect.append(new Option('系统默认', ''));
  exitSelect.append(new Option('跟随标题字体', 'display'));
  exitSelect.append(new Option('跟随正文字体', 'body'));
  for (const preset of presets) exitSelect.append(new Option(preset.name, preset.id));
  if (uploads.length > 0) {
    const group = document.createElement('optgroup');
    group.label = '上传字体';
    for (const font of uploads) group.append(new Option(font.name, font.id));
    exitSelect.append(group);
  }
  exitSelect.value = exitCurrent;
  if (exitSelect.value !== exitCurrent) {
    exitSelect.value = '';
    state.themeDraft.base.exitFont = null;
  }
}

function renderFontLibrary() {
  if (!state.themeFonts) return;
  const uploads = uploadedFonts();
  const stateNode = $('#t_fontUploadState');
  if (stateNode) stateNode.textContent = uploads.length > 0 ? `已上传 ${uploads.length} 个字体` : '还没有上传字体';
  const box = $('#fontUploadList');
  box.textContent = '';
  if (uploads.length === 0) {
    box.append(el('p', 'muted', '预置字体已在上方下拉中；上传的字体也会进入这个列表。'));
    return;
  }
  for (const font of uploads) {
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('strong', null, font.name));
    const usage = font.usage ? `${font.usage} 个主题在使用` : '未被使用';
    main.append(el('span', 'muted', `${Math.round(font.size / 1024)} KB · ${usage}`));
    const actions = el('div', 'row-actions');
    actions.append(button('删除', 'danger', () => deleteFontUpload(font)));
    row.append(main, actions);
    box.append(row);
  }
}

for (const slot of ['display', 'body']) {
  $(slot === 'display' ? '#t_fontDisplay' : '#t_fontBody').addEventListener('change', (event) => {
    if (!state.themeDraft) return;
    state.themeDraft.fonts[slot] = event.target.value || null;
    updateThemePreview();
  });
}
$('#t_fontExit').addEventListener('change', (event) => {
  if (!state.themeDraft) return;
  state.themeDraft.base.exitFont = event.target.value || null;
  updateThemePreview();
});

$('#t_fontUploadFile').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const extensions = (state.meta && state.meta.extensions && state.meta.extensions.font) || ['.woff2', '.woff'];
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (!extensions.includes(ext)) return alertDialog(`只支持 ${extensions.join(' / ')} 格式`);
  const limit = (state.meta && state.meta.limits && state.meta.limits.font) || 8 * 1024 * 1024;
  if (file.size > limit) return alertDialog(`字体不能超过 ${Math.round(limit / 1024 / 1024)}MB，建议先做子集化`);

  const base = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || '上传字体';
  const input = await promptDialog('给这个字体起个名字（会显示在标题/正文字体下拉里）', base);
  if (input === null) return;
  const name = String(input).trim().slice(0, 40);
  if (!name) return alertDialog('字体名称不能为空');

  try {
    const result = await request(`/media/fonts?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      raw: true,
      headers: { 'Content-Type': 'application/octet-stream' },
      body: await file.arrayBuffer(),
    });
    await loadThemeFonts();
    toast(`字体「${result.font.name}」已加入字体列表，可在上方下拉选择`);
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

async function deleteFontUpload(font) {
  const usage = font.usage
    ? `当前有 ${font.usage} 个主题在使用它，删除后这些主题会回退到系统字体；`
    : '当前没有主题在使用它；';
  if (!await confirmDialog(`确定删除字体「${font.name}」吗？${usage}文件删除无法撤销。`, {
    title: '删除字体', confirmText: '删除', danger: true,
  })) return;
  try {
    await request(`/media/fonts/${encodeURIComponent(font.id)}`, { method: 'DELETE' });
    await loadThemeFonts();
    if (state.themeDraft && (state.themeDraft.fonts.display === font.id || state.themeDraft.fonts.body === font.id)) {
      if (state.themeDraft.fonts.display === font.id) state.themeDraft.fonts.display = null;
      if (state.themeDraft.fonts.body === font.id) state.themeDraft.fonts.body = null;
      renderFontOptions();
      updateThemePreview();
    }
    toast('字体已删除');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

function hexToRgb(hex) {
  const matched = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!matched) return null;
  const value = parseInt(matched[1], 16);
  return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;
}

const PILL_DEFAULT_COLOR = '#f4f7ff';
const PILL_SOFT_BG = 'rgba(244, 247, 255, 0.06)';
const PILL_SOFT_BORDER = 'rgba(244, 247, 255, 0.18)';
const PILL_SOFT_TEXT = 'var(--text-dim, rgba(244, 247, 255, 0.72))';

function pillCssColor(value, soft) {
  const color = String(value || '').trim().toLowerCase();
  return !color || color === PILL_DEFAULT_COLOR ? soft : color;
}

function updateThemePreview() {
  const stage = $('#themePreview');
  if (!state.themeDraft) return;
  const base = state.themeDraft.base;
  const themeText = base.text || '#f4f7ff';
  stage.style.setProperty('--text', themeText);
  const textRgb = hexToRgb(themeText);
  if (textRgb) {
    stage.style.setProperty('--text-rgb', textRgb);
    stage.style.setProperty('--text-dim', `rgba(${textRgb}, 0.72)`);
    stage.style.setProperty('--text-faint', `rgba(${textRgb}, 0.5)`);
  }
  stage.style.setProperty('--pill-bg', pillCssColor(base.pillBg || base.pill, PILL_SOFT_BG));
  stage.style.setProperty('--pill-border', pillCssColor(base.pillBorder || base.pill, PILL_SOFT_BORDER));
  stage.style.setProperty('--pill-text', pillCssColor(base.pillText || base.pill, PILL_SOFT_TEXT));
  stage.style.setProperty('--exit-btn-bg', pillCssColor(base.exitBg, 'rgba(244, 247, 255, 0.08)'));
  stage.style.setProperty('--exit-btn-border', pillCssColor(base.exitBorder, 'rgba(244, 247, 255, 0.28)'));
  stage.style.setProperty('--exit-btn-text', pillCssColor(base.exitText, 'var(--text, #f4f7ff)'));
  if (base.exitFont === 'display') stage.style.setProperty('--exit-btn-font', 'var(--preview-font-display, inherit)');
  else if (base.exitFont === 'body') stage.style.setProperty('--exit-btn-font', 'var(--preview-font-body, inherit)');
  else if (base.exitFont) applyPreviewFont(stage, 'exit', base.exitFont);
  else stage.style.setProperty('--exit-btn-font', FALLBACK_FONT);
  stage.style.setProperty('--accent', base.accent);
  stage.style.setProperty('--accent-2', base.accent2);
  stage.style.setProperty('--scrim-rgb', hexToRgb(base.scrimColor) || '6, 10, 20');
  stage.style.setProperty('--scrim-alpha', String(base.scrim));
  applyPreviewFont(stage, 'display', state.themeDraft.fonts.display);
  applyPreviewFont(stage, 'body', state.themeDraft.fonts.body);
}

async function applyPreviewFont(stage, slot, choice) {
  const variable = slot === 'display' ? '--preview-font-display' : slot === 'body' ? '--preview-font-body' : '--exit-btn-font';
  const family = slot === 'display' ? 'ThemePreviewDisplay' : slot === 'body' ? 'ThemePreviewBody' : 'ThemePreviewExit';
  const url = fontUrlFor(choice, slot === 'exit' ? 'body' : slot);
  if (!url) {
    stage.style.setProperty(variable, FALLBACK_FONT);
    return;
  }
  try {
    const key = `${family}|${url}`;
    if (!loadedPreviewFonts.has(key)) {
      const face = new FontFace(family, `url("${url}")`);
      await face.load();
      document.fonts.add(face);
      loadedPreviewFonts.add(key);
    }
    stage.style.setProperty(variable, `"${family}", ${FALLBACK_FONT}`);
  } catch {
    stage.style.setProperty(variable, FALLBACK_FONT);
  }
}

async function saveTheme(openPreview) {
  if (!state.themeDraft || !state.themeEditingId) return;
  hideThemeMessages();
  const name = $('#t_name').value.trim();
  if (!name) return showThemeMessage('请填写主题名称');

  const submit = $('#themeForm button[type="submit"]');
  submit.disabled = true;
  try {
    const result = await request(`/themes/${encodeURIComponent(state.themeEditingId)}`, {
      method: 'PUT',
      body: { name, config: state.themeDraft },
    });
    const usage = (themeById(state.themeEditingId) || {}).usage || 0;
    state.themes = state.themes.map(theme => theme.id === result.theme.id ? { ...result.theme, usage } : theme);
    renderThemeSelects();
    renderThemeEditor();
    toast('主题已保存');
    if (openPreview) openRealPreview();
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showThemeMessage(error.message);
  } finally {
    submit.disabled = false;
  }
}

function openRealPreview() {
  const studentId = $('#previewStudent').value;
  if (!studentId) return alertDialog('请先选择预览成员');
  if (!state.themeEditingId) return alertDialog('请先保存主题');
  window.open(
    `/index.html?preview=1&student=${encodeURIComponent(studentId)}&themeId=${encodeURIComponent(state.themeEditingId)}`,
    '_blank',
    'noopener'
  );
}

$('#themeForm').addEventListener('submit', (event) => {
  event.preventDefault();
  saveTheme(false);
});

$('#themeSavePreviewBtn').addEventListener('click', () => saveTheme(true));
$('#openRealPreviewBtn').addEventListener('click', () => saveTheme(true));

$('#themeSelect').addEventListener('change', (event) => {
  state.themeEditingId = event.target.value;
  renderThemeEditor();
});

$('#themeNewBtn').addEventListener('click', async () => {
  try {
    const result = await request('/themes', { method: 'POST', body: { name: '新主题', config: defaultThemeConfig() } });
    await loadThemes();
    state.themeEditingId = result.theme.id;
    renderThemeSelects();
    renderThemeEditor();
    toast('已新建主题，改完记得保存');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

$('#themeDuplicateBtn').addEventListener('click', async () => {
  if (!state.themeEditingId) return;
  try {
    const result = await request(`/themes/${encodeURIComponent(state.themeEditingId)}/duplicate`, { method: 'POST', body: {} });
    await loadThemes();
    state.themeEditingId = result.theme.id;
    renderThemeSelects();
    renderThemeEditor();
    toast('已复制主题');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

$('#themeDefaultBtn').addEventListener('click', async () => {
  const theme = themeById(state.themeEditingId);
  if (!theme) return;
  if (!await confirmDialog(`把「${theme.name}」设为默认主题吗？没有单独指定主题的成员都会使用它。`, { title: '设为默认主题' })) return;
  try {
    await request(`/themes/${encodeURIComponent(theme.id)}/default`, { method: 'POST' });
    await loadThemes();
    toast('已设为默认主题');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

$('#themeDeleteBtn').addEventListener('click', async () => {
  const theme = themeById(state.themeEditingId);
  if (!theme) return;
  if (!await confirmDialog(`确定删除主题「${theme.name}」吗？仍被成员使用的主题需要先更换；删除无法撤销。`, { title: '删除主题', confirmText: '删除', danger: true })) return;
  try {
    await request(`/themes/${encodeURIComponent(theme.id)}`, { method: 'DELETE' });
    state.themeEditingId = '';
    await loadThemes();
    toast('主题已删除');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error); // 409 会显示「还有 N 名成员在使用」
  }
});

function openThemeAssign(item) {
  state.themeAssignStudentId = item.studentId;
  $('#themeAssignSummary').textContent = `给 ${item.name}（${item.studentId}）单独设置主题`;
  renderThemeSelects();
  $('#themeAssignSelect').value = item.theme || '';
  $('#themeAssignOverlay').hidden = false;
}

$('#batchThemeBtn').addEventListener('click', () => {
  if (state.selected.size === 0) return;
  state.themeAssignStudentId = '';
  $('#themeAssignSummary').textContent = `将给已勾选的 ${state.selected.size} 位成员应用主题`;
  renderThemeSelects();
  $('#themeAssignSelect').value = '';
  $('#themeAssignOverlay').hidden = false;
});

$('#themeAssignCancel').addEventListener('click', () => {
  state.themeAssignStudentId = '';
  $('#themeAssignOverlay').hidden = true;
});

$('#themeAssignForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const singleId = state.themeAssignStudentId;
  const ids = singleId ? [singleId] : Array.from(state.selected);
  if (ids.length === 0) return;
  const themeId = $('#themeAssignSelect').value;
  const theme = themeId ? themeById(themeId) : null;
  const label = theme ? theme.name : '默认主题';
  const who = singleId
    ? `给 ${(state.students.find(item => item.studentId === singleId) || {}).name || singleId} 应用「${label}」`
    : `给这 ${ids.length} 位成员应用「${label}」`;
  if (!await confirmDialog(`确定${who}吗？10 秒内可在右下角提示里撤销。`, { title: '应用主题', confirmText: '应用' })) return;
  try {
    const result = await request('/students/batch', { method: 'POST', body: { studentIds: ids, set: { theme: themeId } } });
    $('#themeAssignOverlay').hidden = true;
    state.themeAssignStudentId = '';
    if (singleId) {
      await loadStudents();
    } else {
      clearSelection();
      await loadStudents();
    }
    toast(`已为 ${result.updated} 位成员应用主题`, undoToast(result.undo));
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

/* ---------- 页面排版编辑器 ---------- */

const LAYOUT_W = 390;
const LAYOUT_H = 844;
const TIMELINE_STYLE_DEFAULT = Object.freeze({
  curveColor: '',
  curveWidth: 1.6,
  photoW: 72,
  photoH: 72,
  photoRadius: 12,
  photoBorderWidth: 1,
  photoBorderColor: '',
  photoFit: 'cover',
  dateSize: 10,
  dateColor: '',
  nameSize: 11.5,
  nameColor: '',
  photoAnimate: false,
  photoZoom: true,
});
const ADMIN_TIMELINE_HEIGHT = 600;

function adminTimelineStyleFor(element) {
  return { ...TIMELINE_STYLE_DEFAULT, ...((element && element.timeline) || {}) };
}

function applyAdminTimelineStyle(node, style) {
  const setOrRemove = (name, value) => {
    if (value === undefined || value === null || value === '') node.style.removeProperty(name);
    else node.style.setProperty(name, String(value));
  };
  setOrRemove('--tl-curve-color', style.curveColor);
  node.style.setProperty('--tl-curve-width', String(style.curveWidth));
  node.style.setProperty('--tl-photo-w', `${style.photoW}px`);
  node.style.setProperty('--tl-photo-h', `${style.photoH}px`);
  node.style.setProperty('--tl-photo-radius', `${style.photoRadius}px`);
  node.style.setProperty('--tl-photo-border-w', `${style.photoBorderWidth}px`);
  setOrRemove('--tl-photo-border-c', style.photoBorderColor);
  node.style.setProperty('--tl-photo-fit', style.photoFit);
  node.style.setProperty('--tl-date-size', `${style.dateSize}px`);
  setOrRemove('--tl-date-c', style.dateColor);
  node.style.setProperty('--tl-name-size', `${style.nameSize}px`);
  setOrRemove('--tl-name-c', style.nameColor);
}

function adminTimelinePath(points) {
  if (!Array.isArray(points) || points.length < 2) return '';
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    path += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return path;
}

function adminTimelineSource() {
  const preview = state.layoutPreviewData && state.layoutPreviewData.timelineActivities;
  if (Array.isArray(preview)) return preview;
  return Array.isArray(timelineActivities) ? timelineActivities : [];
}

function timelinePartOf(value) {
  const part = Number(value);
  return Number.isInteger(part) && part >= 1 && part <= 99 ? part : 1;
}

// 活动分页选项 = 页面注册表里的活动一览页（按 position），值取页面 config.part
function timelinePageOptions() {
  const pages = ((state.meta && state.meta.pages) || [])
    .filter(page => page.type === 'timeline')
    .slice()
    .sort((a, b) => (a.position || 0) - (b.position || 0));
  const options = pages.map((page, index) => {
    const part = timelinePartOf(page.config && page.config.part);
    return { part, label: `第 ${part} 页 · ${page.title || page.key}` };
  });
  return options.length > 0 ? options : [
    { part: 1, label: '第 1 页' },
    { part: 2, label: '第 2 页' },
  ];
}

function adminTimelineItems(part) {
  const wanted = timelinePartOf(part);
  return adminTimelineSource()
    .filter(item => timelinePartOf(item.part) === wanted)
    .sort((a, b) => (a.position || 0) - (b.position || 0));
}

function adminTimelineHasSource() {
  const preview = state.layoutPreviewData && state.layoutPreviewData.timelineActivities;
  return Array.isArray(preview) || Boolean(timelineActivitiesReady);
}

function fillAdminTimelineBody(body, items, height, style) {
  const tl = { ...TIMELINE_STYLE_DEFAULT, ...(style || {}) };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'timeline-svg');
  svg.setAttribute('viewBox', `0 0 390 ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('class', 'timeline-curve');
  body.append(svg);
  svg.append(path);

  const count = items.length;
  const top = 18;
  const bottom = height - 18;
  const points = items.map((item, index) => ({
    x: index % 2 === 0 ? 105 : 285,
    y: count > 1 ? top + ((bottom - top) * index) / (count - 1) : height / 2,
  }));
  path.setAttribute('d', adminTimelinePath([{ x: 195, y: 0 }, ...points, { x: 195, y: height }]));

  items.forEach((item, index) => {
    const point = points[index];
    const node = document.createElement('div');
    node.className = `timeline-node ${index % 2 === 0 ? 'left' : 'right'}`;
    node.style.top = `${point.y - (Number(tl.photoH) || 72) / 2}px`;

    const photo = document.createElement('div');
    photo.className = 'timeline-photo';
    if (item.photoUrl) {
      const img = document.createElement('img');
      img.src = item.photoUrl;
      img.alt = item.title || '';
      img.loading = 'lazy';
      img.draggable = false;
      photo.append(img);
    } else {
      photo.classList.add('is-placeholder');
      const dot = document.createElement('span');
      dot.textContent = '◇';
      photo.append(dot);
    }

    const copy = document.createElement('div');
    copy.className = 'timeline-copy';
    const date = document.createElement('p');
    date.className = 'timeline-date';
    date.textContent = item.dateLabel || '';
    const name = document.createElement('p');
    name.className = 'timeline-name';
    name.textContent = applyLineBreaks(item.title);
    copy.append(date, name);
    node.append(photo, copy);
    body.append(node);
  });
}

const LAYOUT_PLACEHOLDERS = [
  'name', 'department', 'joinDays', 'volunteerHours', 'activityCount', 'partner', 'message',
  'reportYear', 'reportTerm', 'activities', 'activity1Name', 'activity1Date', 'activity1Work',
  'activity2Name', 'activity2Date', 'activity2Work', 'partnerCount', 'partnerLine', 'partnerCaption',
  'keyword', 'storyKicker', 'storyTitle', 'storyDate', 'storyBody', 'storyFooter',
  'defaultJoinDate', 'joinDate',
];
const LAYOUT_NUMERIC = new Set(['joinDays', 'volunteerHours', 'activityCount', 'partnerCount']);
const LAYOUT_FALLBACK_SAMPLE = {
  name: '示例成员', department: '示例部门', joinDays: 365, volunteerHours: 120, activityCount: 12,
  activities: ['迎新晚会', '支教'],
  activity1Name: '迎新晚会', activity1Date: '2026-09-10', activity1Work: '现场统筹',
  activity2Name: '支教', activity2Date: '2026-07-15', activity2Work: '课程设计',
  partnerCount: 12, partnerLine: '这一学期，你与 12 位伙伴并肩同行。', partnerCaption: '这一学期，你与伙伴并肩同行。',
  keyword: '现场定心丸', message: '愿你保持热爱，继续向前。',
  reportYear: String(new Date().getFullYear()), reportTerm: '2026 年秋季学期',
};
// 成员数据为空时的兜底，与成员端默认版式保持一致
const LAYOUT_FALLBACK_TEXT = {
  partnerLine: '这一学期，你和伙伴们并肩同行。',
  partnerCaption: '这一学期，你和伙伴们并肩同行。',
  message: '（暂无寄语）',
  keyword: '待揭晓',
  activity1Name: '（活动待补充）',
  activity1Date: '',
  activity1Work: '（工作内容待补充）',
  activity2Name: '（活动待补充）',
  activity2Date: '',
  activity2Work: '（工作内容待补充）',
};
const editorFontPromises = new Map();

const layoutId = () => `e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const clampLayout = (value, min, max) => Math.min(Math.max(value, min), max);
const isLayoutMode = () => state.themeMode === 'layout';

const LAYOUT_HISTORY_LIMIT = 50;
const LAYOUT_HISTORY_MERGE_MS = 400;
let layoutUndoStack = [];
let layoutRedoStack = [];
let layoutMerge = null;
let layoutGestureActive = false;

function layoutSnapshot() {
  return {
    pageKey: state.layoutPageKey,
    elements: JSON.parse(JSON.stringify(layoutPageElements())),
    selectedId: state.layoutSelectedId,
  };
}

function syncLayoutHistoryButtons() {
  const undo = $('#layoutUndo');
  const redo = $('#layoutRedo');
  if (undo) undo.disabled = layoutUndoStack.length === 0;
  if (redo) redo.disabled = layoutRedoStack.length === 0;
}

function layoutHistoryRecord(snapshot) {
  layoutUndoStack.push(snapshot);
  if (layoutUndoStack.length > LAYOUT_HISTORY_LIMIT) layoutUndoStack.shift();
  layoutRedoStack = [];
  layoutMerge = null;
  syncLayoutHistoryButtons();
}

function layoutHistoryPush() {
  layoutHistoryRecord(layoutSnapshot());
}

function layoutHistoryTouch(field) {
  const key = `${state.layoutPageKey}|${state.layoutSelectedId}|${field}`;
  const now = Date.now();
  if (layoutMerge && layoutMerge.key === key && now - layoutMerge.at < LAYOUT_HISTORY_MERGE_MS) {
    layoutMerge.at = now;
    return;
  }
  layoutHistoryRecord(layoutSnapshot());
  layoutMerge = { key, at: now };
}

function layoutHistoryRestore(snapshot) {
  state.layoutPageKey = snapshot.pageKey;
  setLayoutPageElements(snapshot.pageKey, JSON.parse(JSON.stringify(snapshot.elements)));
  state.layoutSelectedId = snapshot.selectedId || '';
  renderLayoutEditor();
  setLayoutSideTab(state.layoutSelectedId ? 'props' : 'list');
}

function layoutHistoryUndo() {
  if (layoutGestureActive || layoutUndoStack.length === 0) return;
  const current = layoutSnapshot();
  const target = layoutUndoStack.pop();
  layoutRedoStack.push(current);
  if (layoutRedoStack.length > LAYOUT_HISTORY_LIMIT) layoutRedoStack.shift();
  layoutMerge = null;
  layoutHistoryRestore(target);
}

function layoutHistoryRedo() {
  if (layoutGestureActive || layoutRedoStack.length === 0) return;
  const current = layoutSnapshot();
  const target = layoutRedoStack.pop();
  layoutUndoStack.push(current);
  if (layoutUndoStack.length > LAYOUT_HISTORY_LIMIT) layoutUndoStack.shift();
  layoutMerge = null;
  layoutHistoryRestore(target);
}

function layoutHistoryReset() {
  layoutUndoStack = [];
  layoutRedoStack = [];
  layoutMerge = null;
  syncLayoutHistoryButtons();
}

function layoutPageElements(key = state.layoutPageKey) {
  const page = state.themeDraft && state.themeDraft.layout && state.themeDraft.layout[key];
  return page && Array.isArray(page.elements) ? page.elements : [];
}

function setLayoutPageElements(key, elements) {
  if (!state.themeDraft) return;
  if (!state.themeDraft.layout) state.themeDraft.layout = {};
  if (elements.length > 0) state.themeDraft.layout[key] = { elements };
  else delete state.themeDraft.layout[key];
}

function selectedLayoutElement() {
  return layoutPageElements().find(item => item.id === state.layoutSelectedId) || null;
}

const LINE_BREAK_TOKEN = /\{\{\s*\\n\s*\}\}/g;

function applyLineBreaks(value) {
  return String(value == null ? '' : value).replace(LINE_BREAK_TOKEN, '\n');
}

const MESSAGE_RIGHT = /^\s*\{\{\s*right\s*\}\}/;

function appendMessageBlocks(container, text) {
  const source = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  if (!/\{\{\s*right\s*\}\}/.test(source)) {
    container.textContent = source;
    return;
  }
  container.textContent = '';
  let buffer = [];
  const flush = () => {
    if (buffer.length === 0) return;
    container.append(document.createTextNode(buffer.join('\n')));
    buffer = [];
  };
  for (const line of source.split('\n')) {
    const matched = MESSAGE_RIGHT.exec(line);
    if (!matched) { buffer.push(line); continue; }
    flush();
    const block = document.createElement('span');
    block.className = 'message-right';
    block.style.display = 'block';
    block.style.textAlign = 'right';
    block.textContent = line.slice(matched[0].length).replace(/^\s+/, '');
    container.append(block);
  }
  flush();
}

function layoutSubstitute(text, sample) {
  const raw = String(text || '');
  if (/^\s*\{\{\s*name\s*\}\}\s*·\s*\{\{\s*department\s*\}\}\s*$/.test(raw)) {
    return [sample && sample.name, sample && sample.department].filter(Boolean).join(' · ');
  }
  if (/^\s*——\s*\{\{\s*ministerSignature\s*\}\}\s*$/.test(raw)) return '';
  const result = raw.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, key) => {
    if (!LAYOUT_PLACEHOLDERS.includes(key)) return '';
    const value = key === 'defaultJoinDate'
      ? (sample && sample.defaultJoinDateText)
      : key === 'joinDate'
        ? (sample && sample.joinDateText)
        : (sample ? sample[key] : '');
    if (key === 'activities') {
      const names = Array.isArray(value) ? value.filter(Boolean) : (value ? [String(value)] : []);
      return names.length ? names.join('、') : '（活动记录待补充）';
    }
    if (value === null || value === undefined || value === '') {
      if (LAYOUT_NUMERIC.has(key)) return '—';
      return LAYOUT_FALLBACK_TEXT[key] || '';
    }
    return String(value);
  });
  return applyLineBreaks(result);
}

function layoutSample() {
  const data = state.layoutPreviewData;
  const page = currentLayoutPage();
  const story = page && (page.type === 'story' || page.type === 'timeline') ? (page.config || {}) : null;
  const term = (data && data.reportTerm) || state.reportTerm || '';
  const year = (data && data.reportYear) || state.reportYear || '';
  const defaultText = (data && data.defaultJoinDateText) || state.defaultJoinDateText || '';
  const actualJoinText = (data && data.joinDateText) || defaultText;
  const fill = (text) => String(text || '').replace(/\{\{\s*(reportTerm|reportYear|defaultJoinDate|joinDate)\s*\}\}/g, (_, key) => {
    if (key === 'defaultJoinDate') return defaultText;
    if (key === 'joinDate') return actualJoinText;
    return key === 'reportTerm' ? term : year;
  });
  let storySample = { defaultJoinDateText: defaultText, joinDateText: actualJoinText };
  if (story) {
    const oldDate = String(story.date || '');
    const oldTexts = [...new Set([oldDate, joinDateText(oldDate)].filter(Boolean))];
    const applyFixedDate = page.key === '02-story-start' && actualJoinText;
    const withDate = (text) => {
      let value = String(text || '');
      if (applyFixedDate) value = oldTexts.reduce((current, old) => current.split(old).join(actualJoinText), value);
      return spaceDigitChinese(fill(value));
    };
    storySample = {
      storyKicker: withDate(story.kicker),
      storyTitle: withDate(story.title || (page.title || '').split('｜').pop()),
      storyDate: applyFixedDate ? actualJoinText : spaceDigitChinese(fill(story.date)),
      storyBody: Array.isArray(story.paragraphs) ? story.paragraphs.map(withDate).join('\n\n') : '',
      storyFooter: withDate(story.footer),
      defaultJoinDateText: defaultText,
      joinDateText: actualJoinText,
    };
  }
  if (!data) return { ...LAYOUT_FALLBACK_SAMPLE, ...storySample };
  return {
    ...storySample,
    name: data.name,
    department: data.department,
    joinDays: data.joinDays,
    volunteerHours: data.volunteerHours,
    activityCount: data.activityCount,
    activities: data.activities,
    activity1Name: data.activity1Name ?? (data.activity1 && data.activity1.name),
    activity1Date: data.activity1Date ?? (data.activity1 && data.activity1.date),
    activity1Work: data.activity1Work ?? (data.activity1 && data.activity1.work),
    activity2Name: data.activity2Name ?? (data.activity2 && data.activity2.name),
    activity2Date: data.activity2Date ?? (data.activity2 && data.activity2.date),
    activity2Work: data.activity2Work ?? (data.activity2 && data.activity2.work),
    partnerCount: data.partnerCount,
    partnerLine: data.partnerLine,
    partnerCaption: data.partnerCaption,
    keyword: data.keyword,
    message: data.message,
    reportYear: data.reportYear,
    reportTerm: data.reportTerm || state.reportTerm,
    extras: data.extras || {},
  };
}

const layoutDefaults = (typeof window !== 'undefined' && window.DefaultLayouts) || {
  defaultLayoutTemplate: () => [],
  defaultExtraSlots: () => [],
};

function defaultLayoutTemplate(page) {
  return layoutDefaults.defaultLayoutTemplate(page);
}

function defaultExtraSlots(page, elements = []) {
  return layoutDefaults.defaultExtraSlots(page, elements);
}

function currentLayoutPage() {
  return (state.meta.pages || []).find(page => page.key === state.layoutPageKey) || null;
}

function makeExtraElement(slot, fallback) {
  return {
    id: layoutId(), type: 'extra', slot,
    x: fallback ? fallback.x : 95, y: fallback ? fallback.y : 340,
    w: fallback ? fallback.w : 200, h: fallback ? fallback.h : 140,
    fit: 'cover', radius: fallback && fallback.radius !== undefined ? fallback.radius : 12,
    opacity: 1, z: 1, zoom: true, animate: '',
  };
}

function addLayoutExtra() {
  if (!state.themeDraft) return;
  const elements = layoutPageElements();
  const used = new Set(elements.filter(element => element.type === 'extra').map(element => element.slot));
  if (used.size >= 6) return toast('一页最多 6 个图片槽位', { type: 'info' });
  let slot = 1;
  while (used.has(slot)) slot += 1;
  const defaults = defaultExtraSlots(currentLayoutPage(), elements);
  const element = makeExtraElement(slot, defaults.find(item => item.slot === slot));
  layoutHistoryPush();
  elements.push(element);
  state.layoutSelectedId = element.id;
  renderLayoutEditor();
  setLayoutSideTab('props');
  toast(`已添加图片槽位 ${slot}，可拖动或缩放`);
}

function fillLayoutExtras() {
  if (!state.themeDraft) return;
  const elements = layoutPageElements();
  const defaults = defaultExtraSlots(currentLayoutPage(), elements);
  if (defaults.length === 0) return toast('这一页没有默认图片槽位，请用「添加图片槽位」', { type: 'info' });
  const used = new Set(elements.filter(element => element.type === 'extra').map(element => element.slot));
  const added = defaults.filter(item => !used.has(item.slot));
  if (added.length === 0) return toast('图片槽位已经齐了', { type: 'info' });
  layoutHistoryPush();
  for (const item of added) elements.push(makeExtraElement(item.slot, item));
  state.layoutSelectedId = elements[elements.length - 1].id;
  renderLayoutEditor();
  setLayoutSideTab('props');
  toast(`已补齐 ${added.length} 个图片槽位`);
}

function editorFontUrl(ref) {
  const theme = state.themeDraft;
  if (!theme || !ref) return null;
  const presets = (state.themeFonts && state.themeFonts.presets) || [];
  const uploads = uploadedFonts();
  const resolve = (id) => {
    if (!id) return null;
    const preset = presets.find(item => item.id === id);
    if (preset) return preset.url;
    const upload = uploads.find(item => item.id === id);
    return upload ? upload.url : null;
  };
  if (ref === 'display' || ref === 'body') {
    const choice = theme.fonts[ref];
    if (!choice) return null;
    if (choice === 'custom') {
      const legacy = state.themeFonts && state.themeFonts.custom && state.themeFonts.custom[ref];
      return legacy ? legacy.url : null;
    }
    return resolve(choice);
  }
  return resolve(ref);
}

function ensureEditorFont(url, family) {
  if (!url || typeof FontFace === 'undefined') return;
  const key = `${family}|${url}`;
  if (editorFontPromises.has(key)) return;
  editorFontPromises.set(key, (async () => {
    try {
      const face = new FontFace(family, `url("${url}")`);
      await Promise.race([
        face.load(),
        new Promise((resolve, reject) => setTimeout(() => reject(new Error('timeout')), 2000)),
      ]);
      document.fonts.add(face);
    } catch {
      // 回退系统字体
    }
  })());
}

function adminFontFamily(ref) {
  const url = editorFontUrl(ref);
  if (!url) return FALLBACK_FONT;
  const family = ref === 'display' ? 'EditorDisplay'
    : ref === 'body' ? 'EditorBody'
      : `EditorPreset-${ref}`;
  ensureEditorFont(url, family);
  return `"${family}", ${FALLBACK_FONT}`;
}

function renderLayoutPageSelect() {
  const select = $('#layoutPage');
  if (!select || !state.meta) return;
  const keys = state.meta.pageKeys;
  const current = state.layoutPageKey;
  select.textContent = '';
  for (const key of keys) select.append(new Option(pageName(key), key));
  if (keys.includes(current)) select.value = current;
  else {
    state.layoutPageKey = keys[0] || '';
    select.value = state.layoutPageKey;
  }
}

function applyEditorScale() {
  const wrap = $('#layoutCanvasWrap');
  const canvas = $('#layoutCanvas');
  if (!wrap || !canvas) return;
  const maxHeight = Math.min(window.innerHeight * 0.72, LAYOUT_H);
  const scale = Math.min(wrap.clientWidth / LAYOUT_W, maxHeight / LAYOUT_H) || 1;
  state.layoutScale = scale;
  wrap.style.height = `${Math.round(LAYOUT_H * scale)}px`;
  canvas.style.transform = `scale(${scale})`;
}

function layoutResizeHandle(element, node) {
  const handle = document.createElement('span');
  handle.className = 'layout-resize-handle';
  handle.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    startLayoutResize(event, element, node, handle);
  });
  return handle;
}

function layoutEditorNode(element, sample) {
  const node = document.createElement('div');
  node.className = `layout-editor-el layout-${element.type}`;
  node.dataset.id = element.id;
  node.style.left = `${element.x}px`;
  node.style.top = `${element.y}px`;
  node.style.width = `${element.w}px`;
  node.style.opacity = String(element.opacity);
  node.style.zIndex = String(element.z);

  if (element.type === 'timeline') {
    node.style.height = `${element.h}px`;
    const style = adminTimelineStyleFor(element);
    applyAdminTimelineStyle(node, style);
    const page = currentLayoutPage();
    const part = timelinePartOf(page && page.config && page.config.part);
    const items = adminTimelineItems(part);
    const stage = document.createElement('div');
    stage.className = 'layout-timeline-stage';
    stage.style.width = '390px';
    stage.style.height = `${ADMIN_TIMELINE_HEIGHT}px`;
    const scale = Math.min(element.w / 390, element.h / ADMIN_TIMELINE_HEIGHT);
    stage.style.transform = `translateX(-50%) scale(${scale})`;
    const body = document.createElement('div');
    body.className = 'timeline-body';
    body.style.top = '0';
    body.style.left = '0';
    body.style.width = '390px';
    body.style.height = `${ADMIN_TIMELINE_HEIGHT}px`;
    fillAdminTimelineBody(body, items, ADMIN_TIMELINE_HEIGHT, style);
    stage.append(body);
    if (items.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'timeline-empty';
      if (adminTimelineHasSource()) empty.textContent = `第 ${part} 页暂无活动`;
      else if (timelinePreviewFailed) empty.textContent = '活动预览加载失败';
      else empty.textContent = '正在加载活动预览…';
      stage.append(empty);
    }
    node.append(stage);
  } else if (element.type === 'image' || element.type === 'extra') {
    node.style.height = `${element.h}px`;
    let src = element.src;
    if (element.type === 'extra') {
      const photos = (sample && sample.extras && sample.extras[state.layoutPageKey]) || [];
      const photo = photos[Math.max(0, (element.slot || 1) - 1)];
      src = photo ? photo.url : '';
    }
    if (src) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = '';
      img.draggable = false;
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.objectFit = element.fit;
      if (element.radius) img.style.borderRadius = `${element.radius}px`;
      node.append(img);
    } else {
      const placeholder = document.createElement('div');
      placeholder.className = 'layout-photo-placeholder';
      placeholder.textContent = `图片槽位 ${element.slot || 1}（预览成员暂无）`;
      node.append(placeholder);
    }
  } else {
    const themeText = (state.themeDraft && state.themeDraft.base && state.themeDraft.base.text) || '#f4f7ff';
    node.style.color = String(element.color || '').toLowerCase() === '#f4f7ff' ? themeText : element.color;
    node.style.fontSize = `${element.size}px`;
    node.style.fontWeight = String(element.weight);
    node.style.textAlign = element.align;
    node.style.lineHeight = String(element.lineHeight);
    node.style.fontFamily = adminFontFamily(element.font);
    const activityOnly = /^\{\{\s*activities\s*\}\}$/.test(String(element.text || '').trim());
    if (activityOnly) {
      node.classList.add('layout-activity-list');
      const names = sample && Array.isArray(sample.activities) ? sample.activities.filter(Boolean) : [];
      if (names.length === 0) {
        node.textContent = '（活动记录待补充）';
      } else {
        for (const name of names) {
          const tag = document.createElement('span');
          tag.className = 'activity-tag';
          tag.textContent = name;
          node.append(tag);
        }
      }
    } else if (String(element.text || '').includes('{{message}}')) {
      appendMessageBlocks(node, layoutSubstitute(element.text, sample));
    } else {
      node.textContent = layoutSubstitute(element.text, sample);
    }
    if (element.unit) {
      const unit = document.createElement('small');
      unit.textContent = element.unit;
      unit.style.fontSize = '0.24em';
      unit.style.marginLeft = '0.2em';
      unit.style.opacity = '0.72';
      node.append(unit);
    }
  }

  node.addEventListener('pointerdown', (event) => startLayoutDrag(event, element, node));
  if (element.id === state.layoutSelectedId) {
    node.classList.add('is-selected');
    node.append(layoutResizeHandle(element, node));
  }
  return node;
}

function startLayoutDrag(event, element, node) {
  if (event.button !== undefined && event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  state.layoutSelectedId = element.id;
  for (const other of document.querySelectorAll('.layout-editor-el')) {
    other.classList.toggle('is-selected', other === node);
  }
  if (!node.querySelector('.layout-resize-handle')) node.append(layoutResizeHandle(element, node));
  renderLayoutProperties();
  setLayoutSideTab('props');

  const before = layoutSnapshot();
  layoutGestureActive = true;
  const rect = $('#layoutCanvas').getBoundingClientRect();
  const scale = rect.width / LAYOUT_W || 1;
  const startX = event.clientX;
  const startY = event.clientY;
  const originX = element.x;
  const originY = element.y;
  let moved = false;

  node.setPointerCapture(event.pointerId);
  const onMove = (moveEvent) => {
    moved = true;
    element.x = Math.round(clampLayout(originX + (moveEvent.clientX - startX) / scale, 0, LAYOUT_W - element.w));
    element.y = Math.round(clampLayout(originY + (moveEvent.clientY - startY) / scale, 0, LAYOUT_H - 20));
    node.style.left = `${element.x}px`;
    node.style.top = `${element.y}px`;
  };
  const onEnd = () => {
    node.removeEventListener('pointermove', onMove);
    node.removeEventListener('pointerup', onEnd);
    node.removeEventListener('pointercancel', onEnd);
    layoutGestureActive = false;
    if (moved && JSON.stringify(before.elements) !== JSON.stringify(layoutPageElements())) layoutHistoryRecord(before);
    if (moved) renderLayoutEditor();
  };
  node.addEventListener('pointermove', onMove);
  node.addEventListener('pointerup', onEnd);
  node.addEventListener('pointercancel', onEnd);
}

function startLayoutResize(event, element, node, handle) {
  const before = layoutSnapshot();
  layoutGestureActive = true;
  const rect = $('#layoutCanvas').getBoundingClientRect();
  const scale = rect.width / LAYOUT_W || 1;
  const startX = event.clientX;
  const startY = event.clientY;
  const originW = element.w;
  const originH = element.h;
  let moved = false;

  handle.setPointerCapture(event.pointerId);
  const onMove = (moveEvent) => {
    moved = true;
    element.w = Math.round(clampLayout(originW + (moveEvent.clientX - startX) / scale, 40, LAYOUT_W - element.x));
    node.style.width = `${element.w}px`;
    if (element.type === 'image' || element.type === 'extra' || element.type === 'timeline') {
      element.h = Math.round(clampLayout(originH + (moveEvent.clientY - startY) / scale, 20, LAYOUT_H - element.y));
      node.style.height = `${element.h}px`;
    }
  };
  const onEnd = () => {
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onEnd);
    handle.removeEventListener('pointercancel', onEnd);
    layoutGestureActive = false;
    if (moved && JSON.stringify(before.elements) !== JSON.stringify(layoutPageElements())) layoutHistoryRecord(before);
    if (moved) renderLayoutEditor();
  };
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onEnd);
  handle.addEventListener('pointercancel', onEnd);
}

function renderLayoutCanvas() {
  const canvas = $('#layoutCanvas');
  if (!canvas || !state.themeDraft) return;
  canvas.querySelectorAll('.layout-editor-el').forEach(node => node.remove());
  const key = state.layoutPageKey;
  const theme = state.themeDraft;
  const bg = $('#layoutBg');
  const url = state.layoutPreviewData && state.layoutPreviewData.backgrounds && state.layoutPreviewData.backgrounds[key];
  bg.style.backgroundImage = url ? `url("${url}")` : 'linear-gradient(165deg, #0d1b3e 0%, #16255c 55%, #233a86 100%)';
  const override = (theme.pages && theme.pages[key]) || {};
  const scrimColor = override.scrimColor || theme.base.scrimColor;
  const scrim = typeof override.scrim === 'number' ? override.scrim : theme.base.scrim;
  canvas.style.setProperty('--scrim-rgb', hexToRgb(scrimColor) || '6, 10, 20');
  canvas.style.setProperty('--scrim-alpha', String(scrim));
  const themeText = theme.base.text || '#f4f7ff';
  const themeTextRgb = hexToRgb(themeText);
  canvas.style.setProperty('--text', themeText);
  if (themeTextRgb) {
    canvas.style.setProperty('--text-rgb', themeTextRgb);
    canvas.style.setProperty('--text-dim', `rgba(${themeTextRgb}, 0.72)`);
    canvas.style.setProperty('--text-faint', `rgba(${themeTextRgb}, 0.5)`);
  }
  canvas.style.setProperty('--pill-bg', pillCssColor(override.pillBg || theme.base.pillBg || override.pill || theme.base.pill, PILL_SOFT_BG));
  canvas.style.setProperty('--pill-border', pillCssColor(override.pillBorder || theme.base.pillBorder || override.pill || theme.base.pill, PILL_SOFT_BORDER));
  canvas.style.setProperty('--pill-text', pillCssColor(override.pillText || theme.base.pillText || override.pill || theme.base.pill, PILL_SOFT_TEXT));
  const sample = layoutSample();
  for (const element of layoutPageElements(key)) canvas.append(layoutEditorNode(element, sample));
  applyEditorScale();
  const page = currentLayoutPage();
  if (page && page.type === 'timeline'
    && !adminTimelineHasSource() && !timelinePreviewLoading && !timelinePreviewFailed) {
    ensureTimelinePreviewActivities();
  }
}

function renderLayoutElementList() {
  const box = $('#layoutElementList');
  if (!box) return;
  box.textContent = '';
  const elements = layoutPageElements();
  if (elements.length === 0) {
    box.append(el('p', 'muted', '还没有元素'));
    return;
  }
  for (const element of elements) {
    const row = el('div', `row${element.id === state.layoutSelectedId ? ' is-selected' : ''}`);
    const main = el('div', 'row-main');
    const isExtra = element.type === 'extra';
    const isTimeline = element.type === 'timeline';
    const label = isExtra
      ? `图片槽位 ${element.slot || 1}`
      : isTimeline
        ? '活动时间轴'
        : element.type === 'image'
          ? '装饰图片'
          : (element.text || '（空文字）');
    const kind = isExtra ? '图片槽位' : isTimeline ? '活动时间轴' : element.type === 'image' ? '装饰图片' : '文字';
    main.append(el('strong', null, String(label).slice(0, 24)));
    main.append(el('span', 'muted', `${kind} · x ${Math.round(element.x)} · y ${Math.round(element.y)} · 宽 ${Math.round(element.w)}`));
    row.append(main);
    row.addEventListener('click', () => {
      state.layoutSelectedId = element.id;
      renderLayoutEditor();
      setLayoutSideTab('props');
    });
    box.append(row);
  }
}

function renderLayoutProperties() {
  const panel = $('#layoutProps');
  if (!panel) return;
  const element = selectedLayoutElement();
  const empty = $('#layoutPropsEmpty');
  const selectedLabel = $('#layoutSelectedLabel');
  if (!element) {
    panel.hidden = true;
    if (empty) empty.hidden = false;
    if (selectedLabel) selectedLabel.textContent = '';
    return;
  }
  if (empty) empty.hidden = true;
  if (selectedLabel) {
    const name = element.type === 'extra'
      ? `图片槽位 ${element.slot || 1}`
      : element.type === 'timeline'
        ? '活动时间轴'
        : element.type === 'image' ? '装饰图片' : String(element.text || '（空文字）').slice(0, 20);
    selectedLabel.textContent = `当前：${name}`;
  }
  const isText = element.type === 'text';
  const isExtra = element.type === 'extra';
  const isTimeline = element.type === 'timeline';
  panel.hidden = false;

  for (const id of ['layoutTextRow', 'layoutUnitRow']) {
    const row = $(`#${id}`);
    if (row) row.hidden = !isText;
  }
  if (!isText) $('#layoutStoryBodyRow').hidden = true;
  for (const id of ['layoutFont', 'layoutSize', 'layoutWeight', 'layoutColor', 'layoutAlign']) {
    const input = $(`#${id}`);
    const label = input && input.closest('label');
    if (label) label.hidden = !isText;
  }
  const imageProps = $('#layoutImageProps');
  if (imageProps) imageProps.hidden = isText || isTimeline;
  const timelineProps = $('#layoutTimelineProps');
  if (timelineProps) timelineProps.hidden = !isTimeline;
  const animationRow = $('#layoutAnimationRow');
  if (animationRow) animationRow.hidden = isTimeline;
  const animationHint = $('#layoutAnimationHint');
  if (animationHint) animationHint.hidden = isTimeline;
  const slotRow = $('#layoutSlotRow');
  if (slotRow) slotRow.hidden = !isExtra;

  if (isText) {
    $('#layoutText').value = element.text || '';
    $('#layoutUnit').value = element.unit || '';
    const storyBody = /\{\{\s*storyBody\s*\}\}/.test(String(element.text || ''));
    const storyBodyRow = $('#layoutStoryBodyRow');
    if (storyBodyRow) storyBodyRow.hidden = !storyBody;
    if (storyBody) {
      const page = currentLayoutPage();
      const paragraphs = page && page.config && Array.isArray(page.config.paragraphs) ? page.config.paragraphs : [];
      $('#layoutStoryBody').value = paragraphs.join('\n\n');
    }
    const fontSelect = $('#layoutFont');
    fontSelect.textContent = '';
    fontSelect.append(new Option('系统默认', ''));
    fontSelect.append(new Option('主题标题字体', 'display'));
    fontSelect.append(new Option('主题正文字体', 'body'));
    for (const preset of (state.themeFonts && state.themeFonts.presets) || []) {
      fontSelect.append(new Option(preset.name, preset.id));
    }
    const uploads = uploadedFonts();
    if (uploads.length > 0) {
      const group = document.createElement('optgroup');
      group.label = '上传字体';
      for (const font of uploads) group.append(new Option(font.name, font.id));
      fontSelect.append(group);
    }
    fontSelect.value = element.font || '';
    $('#layoutSize').value = String(element.size);
    $('#layoutWeight').value = String(element.weight);
    $('#layoutColor').value = element.color;
    $('#layoutColorHex').value = element.color.toUpperCase();
    $('#layoutAlign').value = element.align;
  } else if (isTimeline) {
    const tl = { ...TIMELINE_STYLE_DEFAULT, ...(element.timeline || {}) };
    const fillColor = (id, value) => {
      const picker = $(`#${id}`);
      const hex = $(`#${id}Hex`);
      if (!picker || !hex) return;
      picker.value = value || '#f4f7ff';
      hex.value = value ? value.toUpperCase() : '';
    };
    fillColor('layoutTlCurveColor', tl.curveColor);
    fillColor('layoutTlBorderColor', tl.photoBorderColor);
    fillColor('layoutTlDateColor', tl.dateColor);
    fillColor('layoutTlNameColor', tl.nameColor);
    $('#layoutTlCurveWidth').value = String(tl.curveWidth);
    $('#layoutTlPhotoW').value = String(tl.photoW);
    $('#layoutTlPhotoH').value = String(tl.photoH);
    $('#layoutTlPhotoRadius').value = String(tl.photoRadius);
    $('#layoutTlBorderWidth').value = String(tl.photoBorderWidth);
    $('#layoutTlPhotoFit').value = tl.photoFit;
    $('#layoutTlDateSize').value = String(tl.dateSize);
    $('#layoutTlNameSize').value = String(tl.nameSize);
    $('#layoutTlPhotoAnimate').checked = Boolean(tl.photoAnimate);
    $('#layoutTlPhotoZoom').checked = Boolean(tl.photoZoom);
  } else {
    $('#layoutImageInfo').textContent = isExtra
      ? `图片槽位 ${element.slot || 1}（按归属页面从该成员上传的附加图片里取第 ${element.slot || 1} 张）`
      : element.src;
    if (isExtra) $('#layoutSlot').value = String(element.slot || 1);
    $('#layoutFit').value = element.fit;
    $('#layoutRadius').value = String(element.radius || 0);
    $('#layoutZoomable').checked = element.zoom !== false;
  }
  if (!isTimeline) $('#layoutAnimation').value = element.animate || '';
  $('#layoutX').value = String(Math.round(element.x));
  $('#layoutY').value = String(Math.round(element.y));
  $('#layoutW').value = String(Math.round(element.w));
  $('#layoutHRow').hidden = isText;
  if (!isText) $('#layoutH').value = String(Math.round(element.h));
  $('#layoutOpacity').value = String(element.opacity);
  $('#layoutZ').value = String(element.z);
}

function updateSelectedLayoutElement(patch) {
  const element = selectedLayoutElement();
  if (!element) return;
  const changed = {};
  for (const [key, value] of Object.entries(patch)) {
    if (element[key] !== value) changed[key] = value;
  }
  const fields = Object.keys(changed).sort();
  if (fields.length === 0) return;
  layoutHistoryTouch(fields.join('+'));
  Object.assign(element, changed);
  renderLayoutCanvas();
  renderLayoutElementList();
}

function updateTimelineStyle(patch) {
  const element = selectedLayoutElement();
  if (!element || element.type !== 'timeline') return;
  const next = { ...TIMELINE_STYLE_DEFAULT, ...(element.timeline || {}), ...patch };
  updateSelectedLayoutElement({ timeline: next });
}

function renderLayoutEditor() {
  if (!isLayoutMode() || !state.themeDraft) return;
  renderLayoutPageSelect();
  const page = currentLayoutPage();
  if (page && layoutPageElements().length === 0) {
    setLayoutPageElements(state.layoutPageKey, defaultLayoutTemplate(page));
  }
  const isUnifiedPage = Boolean(page && (page.type === 'story' || page.type === 'timeline'));
  $('#layoutAddExtra').hidden = isUnifiedPage;
  $('#layoutFillExtras').hidden = isUnifiedPage;
  if (!layoutPageElements().some(element => element.id === state.layoutSelectedId)) state.layoutSelectedId = '';
  renderLayoutCanvas();
  const key = state.layoutPageKey;
  const count = layoutPageElements(key).length;
  const source = state.layoutPreviewData ? '背景与示例数据来自预览成员' : '暂无预览成员，使用示例数据';
  $('#layoutMeta').textContent = `${pageName(key)} · ${count} 个元素（${source}）`;
  renderLayoutElementList();
  renderLayoutProperties();
  if (state.meta && state.meta.pageKeys) {
    $('#layoutMeta').textContent += ` · 占位符：${LAYOUT_PLACEHOLDERS.map(key => `{{${key}}}`).join(' ')}`;
  }
  syncLayoutHistoryButtons();
}

async function loadLayoutPreview(force = false) {
  if (!isLayoutMode()) return;
  const studentId = ($('#previewStudent') && $('#previewStudent').value) || state.previewStudentId || (state.students[0] && state.students[0].studentId);
  if (!studentId) {
    state.layoutPreviewData = null;
    state.layoutPreviewFor = '';
    renderLayoutEditor();
    return;
  }
  if (!force && state.layoutPreviewFor === studentId && state.layoutPreviewData) {
    renderLayoutEditor();
    return;
  }
  try {
    const data = await request(`/students/${encodeURIComponent(studentId)}/report`);
    state.layoutPreviewData = data;
    state.layoutPreviewFor = studentId;
  } catch (error) {
    state.layoutPreviewData = null;
    state.layoutPreviewFor = '';
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
  renderLayoutEditor();
}

async function resetLayout() {
  if (!state.themeDraft) return;
  const page = currentLayoutPage();
  if (!page) return;
  if (!await confirmDialog('恢复默认排版会丢弃这一页的自定义调整，回到当前默认样式（保存主题后生效）。', { title: '恢复默认排版', confirmText: '恢复', danger: true })) return;
  layoutHistoryPush();
  setLayoutPageElements(state.layoutPageKey, defaultLayoutTemplate(page));
  state.layoutSelectedId = '';
  renderLayoutEditor();
  setLayoutSideTab('list');
  toast('已恢复默认排版，记得保存主题');
}

function addLayoutText() {
  if (!state.themeDraft) return;
  const element = {
    id: layoutId(), type: 'text', x: 95, y: 380, w: 200,
    text: '新文字', unit: '', font: 'body', size: 20, weight: 400,
    color: '#f4f7ff', align: 'center', lineHeight: 1.4, opacity: 1, z: 1,
  };
  const elements = layoutPageElements();
  layoutHistoryPush();
  elements.push(element);
  setLayoutPageElements(state.layoutPageKey, elements);
  state.layoutSelectedId = element.id;
  renderLayoutEditor();
  setLayoutSideTab('props');
}

async function addLayoutImage(file) {
  if (!file) return;
  const extensions = (state.meta && state.meta.extensions && state.meta.extensions.image) || ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (!extensions.includes(ext)) return alertDialog(`只支持 ${extensions.join(' / ')} 格式`);
  const limit = (state.meta && state.meta.limits && state.meta.limits.image) || 5 * 1024 * 1024;
  if (file.size > limit) return alertDialog(`图片不能超过 ${Math.round(limit / 1024 / 1024)}MB`);
  const name = `decor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${ext}`;
  try {
    const result = await upload({ kind: 'decor', dir: '', name, file });
    const src = (result.file && result.file.url ? result.file.url : `/images/decor/${name}`).split('?')[0];
    const element = {
      id: layoutId(), type: 'image', x: 135, y: 360, w: 120, h: 120,
      src, fit: 'contain', radius: 0, opacity: 1, z: 1, zoom: true, animate: '',
    };
    const elements = layoutPageElements();
    layoutHistoryPush();
    elements.push(element);
    setLayoutPageElements(state.layoutPageKey, elements);
    state.layoutSelectedId = element.id;
    renderLayoutEditor();
    setLayoutSideTab('props');
    toast('图片已添加，可拖动调整位置');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

function setLayoutSideTab(tab) {
  const showList = tab !== 'props';
  const listPane = $('#layoutListPane');
  const propsPane = $('#layoutPropsPane');
  if (!listPane || !propsPane) return;
  listPane.hidden = !showList;
  propsPane.hidden = showList;
  $('#layoutTabList').classList.toggle('is-active', showList);
  $('#layoutTabProps').classList.toggle('is-active', !showList);
}

function selectThemeMode(mode) {
  state.themeMode = mode;
  $('#themeStylePanel').hidden = mode !== 'style';
  $('#themeLayoutPanel').hidden = mode !== 'layout';
  $('#themeModeStyle').classList.toggle('is-active', mode === 'style');
  $('#themeModeLayout').classList.toggle('is-active', mode === 'layout');
  if (mode === 'layout') {
    setLayoutSideTab('list');
    renderLayoutPageSelect();
    loadLayoutPreview();
  }
}

$('#themeModeStyle').addEventListener('click', () => selectThemeMode('style'));
$('#themeModeLayout').addEventListener('click', () => selectThemeMode('layout'));
$('#layoutTabList').addEventListener('click', () => setLayoutSideTab('list'));
$('#layoutTabProps').addEventListener('click', () => setLayoutSideTab('props'));
$('#layoutBackToList').addEventListener('click', () => setLayoutSideTab('list'));

$('#layoutPage').addEventListener('change', (event) => {
  state.layoutPageKey = event.target.value;
  state.layoutSelectedId = '';
  setLayoutSideTab('list');
  renderLayoutEditor();
});
$('#layoutResetBtn').addEventListener('click', resetLayout);
$('#layoutUndo').addEventListener('click', layoutHistoryUndo);
$('#layoutRedo').addEventListener('click', layoutHistoryRedo);
$('#layoutAddText').addEventListener('click', addLayoutText);
$('#layoutAddExtra').addEventListener('click', addLayoutExtra);
$('#layoutFillExtras').addEventListener('click', fillLayoutExtras);
$('#layoutSlot').addEventListener('change', (event) => {
  updateSelectedLayoutElement({ slot: Number(event.target.value) || 1 });
  renderLayoutProperties();
});
$('#layoutAddImage').addEventListener('change', (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  addLayoutImage(file);
});
$('#layoutDelete').addEventListener('click', () => {
  const element = selectedLayoutElement();
  if (!element) return;
  layoutHistoryPush();
  setLayoutPageElements(state.layoutPageKey, layoutPageElements().filter(item => item.id !== element.id));
  state.layoutSelectedId = '';
  renderLayoutEditor();
  setLayoutSideTab('list');
});
$('#layoutDuplicate').addEventListener('click', () => {
  const element = selectedLayoutElement();
  if (!element) return;
  layoutHistoryPush();
  const copy = { ...element, id: layoutId(), x: element.x + 12, y: element.y + 12 };
  const elements = layoutPageElements();
  elements.push(copy);
  setLayoutPageElements(state.layoutPageKey, elements);
  state.layoutSelectedId = copy.id;
  renderLayoutEditor();
  setLayoutSideTab('props');
});
$('#layoutSaveTheme').addEventListener('click', () => saveTheme(false));
$('#layoutPreviewTheme').addEventListener('click', () => saveTheme(true));

$('#layoutText').addEventListener('input', (event) => updateSelectedLayoutElement({ text: event.target.value }));
$('#layoutStoryBodySave').addEventListener('click', async () => {
  const page = currentLayoutPage();
  if (!page || page.type !== 'story') return;
  const paragraphs = $('#layoutStoryBody').value.split(/\n\s*\n/).map(item => item.trim()).filter(Boolean);
  const config = { ...(page.config || {}), paragraphs };
  try {
    const result = await request(`/pages/${encodeURIComponent(page.key)}`, {
      method: 'PUT',
      body: { type: 'story', title: page.title, config },
    });
    if (result.page) {
      page.config = result.page.config;
      const saved = (page.config && page.config.paragraphs) || [];
      $('#layoutStoryBody').value = saved.join('\n\n');
    }
    renderLayoutCanvas();
    toast('统一页正文已保存');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});
$('#layoutUnit').addEventListener('input', (event) => updateSelectedLayoutElement({ unit: event.target.value }));
$('#layoutFont').addEventListener('change', (event) => updateSelectedLayoutElement({ font: event.target.value || null }));
$('#layoutSize').addEventListener('input', (event) => updateSelectedLayoutElement({ size: Math.round(clampLayout(Number(event.target.value) || 16, 8, 160)) }));
$('#layoutWeight').addEventListener('change', (event) => updateSelectedLayoutElement({ weight: Number(event.target.value) }));
$('#layoutColor').addEventListener('input', (event) => {
  $('#layoutColorHex').value = event.target.value.toUpperCase();
  updateSelectedLayoutElement({ color: event.target.value });
});
$('#layoutColorHex').addEventListener('input', (event) => {
  const value = event.target.value.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) return;
  $('#layoutColor').value = value;
  updateSelectedLayoutElement({ color: value.toLowerCase() });
});
$('#layoutAlign').addEventListener('change', (event) => updateSelectedLayoutElement({ align: event.target.value }));
$('#layoutOpacity').addEventListener('input', (event) => updateSelectedLayoutElement({ opacity: Number(event.target.value) }));
$('#layoutZ').addEventListener('input', (event) => updateSelectedLayoutElement({ z: Math.round(clampLayout(Number(event.target.value) || 0, 0, 20)) }));
$('#layoutFit').addEventListener('change', (event) => updateSelectedLayoutElement({ fit: event.target.value }));
$('#layoutRadius').addEventListener('input', (event) => updateSelectedLayoutElement({ radius: Math.round(clampLayout(Number(event.target.value) || 0, 0, 100)) }));
$('#layoutZoomable').addEventListener('change', (event) => updateSelectedLayoutElement({ zoom: event.target.checked }));
$('#layoutAnimation').addEventListener('change', (event) => updateSelectedLayoutElement({ animate: event.target.value }));

function bindTimelineColor(id, key) {
  const picker = $(`#${id}`);
  const hex = $(`#${id}Hex`);
  if (!picker || !hex) return;
  picker.addEventListener('input', (event) => {
    hex.value = event.target.value.toUpperCase();
    updateTimelineStyle({ [key]: event.target.value });
  });
  hex.addEventListener('input', (event) => {
    const value = event.target.value.trim();
    if (!value) {
      picker.value = '#f4f7ff';
      updateTimelineStyle({ [key]: '' });
      return;
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(value)) return;
    picker.value = value;
    updateTimelineStyle({ [key]: value.toLowerCase() });
  });
}

function bindTimelineNumber(id, key, min, max, integer) {
  const input = $(`#${id}`);
  if (!input) return;
  input.addEventListener('input', (event) => {
    const raw = Number(event.target.value);
    if (!Number.isFinite(raw)) return;
    const clamped = Math.min(Math.max(raw, min), max);
    const value = integer ? Math.round(clamped) : Math.round(clamped * 10) / 10;
    updateTimelineStyle({ [key]: value });
  });
}

bindTimelineColor('layoutTlCurveColor', 'curveColor');
bindTimelineColor('layoutTlBorderColor', 'photoBorderColor');
bindTimelineColor('layoutTlDateColor', 'dateColor');
bindTimelineColor('layoutTlNameColor', 'nameColor');
bindTimelineNumber('layoutTlCurveWidth', 'curveWidth', 0.5, 6, false);
bindTimelineNumber('layoutTlPhotoW', 'photoW', 24, 200, true);
bindTimelineNumber('layoutTlPhotoH', 'photoH', 24, 200, true);
bindTimelineNumber('layoutTlPhotoRadius', 'photoRadius', 0, 50, true);
bindTimelineNumber('layoutTlBorderWidth', 'photoBorderWidth', 0, 6, false);
bindTimelineNumber('layoutTlDateSize', 'dateSize', 8, 20, false);
bindTimelineNumber('layoutTlNameSize', 'nameSize', 8, 20, false);
$('#layoutTlPhotoFit').addEventListener('change', (event) => updateTimelineStyle({ photoFit: event.target.value }));
$('#layoutTlPhotoAnimate').addEventListener('change', (event) => updateTimelineStyle({ photoAnimate: event.target.checked }));
$('#layoutTlPhotoZoom').addEventListener('change', (event) => updateTimelineStyle({ photoZoom: event.target.checked }));

function commitLayoutBox(key, raw) {
  const element = selectedLayoutElement();
  if (!element) return;
  const number = Number(raw);
  if (!Number.isFinite(number)) return renderLayoutProperties();
  let value = Math.round(number);
  if (key === 'x') value = Math.round(clampLayout(value, 0, LAYOUT_W - element.w));
  if (key === 'y') value = Math.round(clampLayout(value, 0, LAYOUT_H - 20));
  if (key === 'w') value = Math.round(clampLayout(value, 40, LAYOUT_W - element.x));
  if (key === 'h') value = Math.round(clampLayout(value, 20, LAYOUT_H - element.y));
  updateSelectedLayoutElement({ [key]: value });
  renderLayoutProperties();
}

$('#layoutX').addEventListener('change', (event) => commitLayoutBox('x', event.target.value));
$('#layoutY').addEventListener('change', (event) => commitLayoutBox('y', event.target.value));
$('#layoutW').addEventListener('change', (event) => commitLayoutBox('w', event.target.value));
$('#layoutH').addEventListener('change', (event) => commitLayoutBox('h', event.target.value));

document.addEventListener('keydown', (event) => {
  if (!isLayoutMode()) return;
  if (event.isComposing || event.altKey) return;
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = String(event.key || '').toLowerCase();
  const code = String(event.code || '');
  const isRedoKey = key === 'y' || code === 'KeyY';
  if (key !== 'z' && code !== 'KeyZ' && !isRedoKey) return;
  if (!$('#dialogOverlay').hidden) return;
  if (event.target && event.target.id === 'layoutStoryBody') return;
  event.preventDefault();
  if (isRedoKey || event.shiftKey) layoutHistoryRedo();
  else layoutHistoryUndo();
});

$('#previewStudent').addEventListener('change', () => {
  state.previewStudentId = $('#previewStudent').value;
  if (isLayoutMode()) loadLayoutPreview(true);
});

window.addEventListener('resize', () => {
  if (isLayoutMode()) applyEditorScale();
});

/* ---------- 页面注册表 ---------- */

function renderPages() {
  const box = $('#pageList');
  if (!box) return;
  box.textContent = '';
  if (!state.pages.length) {
    box.append(el('p', 'muted', '还没有页面'));
    return;
  }
  for (const page of state.pages) {
    const row = el('div', 'row');
    const head = el('div', 'row-head');
    const checkbox = el('input');
    checkbox.type = 'checkbox';
    checkbox.checked = page.enabled;
    checkbox.addEventListener('change', () => togglePage(page, checkbox.checked));
    const main = el('div', 'row-main');
    main.append(el('strong', null, page.title));
    main.append(el('span', 'muted', `${page.key} · ${page.typeLabel || page.type} · 第 ${page.position} 位${page.type === 'story' ? ' · 统一页' : ''}${page.enabled ? '' : ' · 已停用'}`));
    head.append(checkbox, main);
    row.append(head);

    const actions = el('div', 'row-actions');
    actions.append(button('上移', 'ghost', () => movePage(page, 'up')));
    actions.append(button('下移', 'ghost', () => movePage(page, 'down')));
    actions.append(button('编辑', 'ghost', () => openPageEditor(page)));
    actions.append(button('改 key', 'ghost', () => renamePage(page)));
    actions.append(button('删除', 'danger', () => deletePage(page)));
    row.append(actions);
    box.append(row);
  }
}

function syncPageConfigRows() {
  const type = $('#p_type').value;
  $('#p_statRow').hidden = type !== 'stat';
  $('#p_memoryRow').hidden = type !== 'memory';
  $('#p_timelineRow').hidden = type !== 'timeline';
  $('#p_storyRows').hidden = type !== 'story' && type !== 'timeline';
  const fixedDate = type === 'story' && state.editingPageKey === '02-story-start';
  $('#p_storyDateRow').hidden = type === 'timeline' || fixedDate;
  $('#p_storyDateNote').hidden = !fixedDate;
}

function fillTimelinePartOptions(page) {
  const select = $('#p_timelinePart');
  const options = timelinePageOptions();
  const raw = page && page.config ? Number(page.config.part) : NaN;
  const existing = Number.isInteger(raw) && raw >= 1 && raw <= 99 ? raw : null;
  select.textContent = '';
  for (const option of options) select.append(new Option(option.label, String(option.part)));
  if (existing !== null) {
    if (!options.some(option => option.part === existing)) {
      select.append(new Option(`第 ${existing} 页`, String(existing)));
    }
    select.value = String(existing);
    return;
  }
  const maxPart = options.reduce((max, option) => Math.max(max, option.part), 0);
  const next = maxPart + 1;
  select.append(new Option(`第 ${next} 页（新）`, String(next)));
  select.value = String(next);
}

function openPageEditor(page) {
  state.editingPageKey = page ? page.key : null;
  $('#pageEditorTitle').textContent = page ? `编辑页面：${page.title}` : '新增页面';
  $('#p_type').value = page ? page.type : 'cover';
  $('#p_title').value = page ? page.title : '';
  const config = (page && page.config) || {};
  $('#p_statField').value = config.field === 'activityCount' ? 'activityCount' : 'volunteerHours';
  $('#p_memoryIndex').value = String(config.index === 2 ? 2 : 1);
  fillTimelinePartOptions(page);
  $('#p_storyKicker').value = config.kicker || '';
  $('#p_storyTitle').value = config.title || '';
  $('#p_storyDate').value = config.date || '';
  $('#p_storyParagraphs').value = Array.isArray(config.paragraphs) ? config.paragraphs.join('\n\n') : '';
  $('#p_storyFooter').value = config.footer || '';
  $('#pageFormMessage').hidden = true;
  syncPageConfigRows();
  $('#pageEditorOverlay').hidden = false;
}

function closePageEditor() {
  $('#pageEditorOverlay').hidden = true;
  state.editingPageKey = null;
}

async function refreshAfterPages() {
  state.meta = await request('/meta');
  state.pages = state.meta.pages || [];
  state.reportYear = state.meta.reportYear || '';
  state.reportTerm = state.meta.reportTerm || '';
  state.reportSeason = state.meta.reportSeason || 'fall';
  state.defaultJoinDate = state.meta.defaultJoinDate || '';
  state.defaultJoinDateText = state.meta.defaultJoinDateText || '';
  state.loginStyle = (state.meta.loginCopy && state.meta.loginCopy.style) || { ...DEFAULT_LOGIN_STYLE };
  renderLoginStyleForm();
  state.loaderStyle = state.meta.loaderStyle || { ...DEFAULT_LOADER_STYLE };
  renderLoaderStyleForm();
  $('#reportYearInput').value = state.reportYear;
  $('#reportSeason').value = state.reportSeason;
  $('#defaultJoinDateInput').value = state.defaultJoinDate;
  $('#archiveYear').value = state.reportYear;
  $('#archiveSeason').value = state.reportSeason;
  const memberKeys = memberPageKeyList();
    const storyKeys = storyPageKeyList();
    $('#batchKeys').textContent = `成员页：${memberKeys.join('、')}${storyKeys.length ? `；统一页（仅默认套/共享）：${storyKeys.join('、')}` : ''}`;
  if (!(state.meta.pageKeys || []).includes(state.layoutPageKey)) {
    state.layoutPageKey = (state.meta.pageKeys || [])[0] || '';
    state.layoutSelectedId = '';
  }
  renderPages();
  renderThemePageOptions();
  if (state.themeMode === 'layout') {
    renderLayoutPageSelect();
    renderLayoutEditor();
  }
  if (state.media) await loadMedia();
  await loadExtras();
  await loadStudents();
}

async function togglePage(page, enabled) {
  try {
    await request(`/pages/${encodeURIComponent(page.key)}`, { method: 'PUT', body: { enabled } });
    await refreshAfterPages();
    toast(enabled ? '页面已启用' : '页面已停用');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

async function movePage(page, direction) {
  try {
    await request(`/pages/${encodeURIComponent(page.key)}/move`, { method: 'POST', body: { direction } });
    await refreshAfterPages();
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

async function deletePage(page) {
  if (!await confirmDialog(`确定删除页面「${page.title}」吗？背景图和主题里对应的设置不会删除，但报告不再显示这一页。`, { title: '删除页面', confirmText: '删除', danger: true })) return;
  try {
    await request(`/pages/${encodeURIComponent(page.key)}`, { method: 'DELETE' });
    await refreshAfterPages();
    toast('页面已删除');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

async function renamePage(page) {
  const input = await promptDialog(`把页面「${page.title}」的 key 改为：`, page.key);
  if (input === null) return;
  const key = String(input).trim();
  if (!key || key === page.key) return;
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(key)) return alertDialog('key 只能包含字母、数字、下划线和短横线（1–40 位）');
  if (!await confirmDialog(
    `改为 ${key} 会同时搬迁 default 套、各背景套、成员目录、附加图片目录和主题排版里的旧 key；旧文件名和链接会失效。继续吗？`,
    { title: '修改页面 key', confirmText: '继续改 key', danger: true }
  )) return;
  try {
    await request(`/pages/${encodeURIComponent(page.key)}/rename`, { method: 'POST', body: { key } });
    await refreshAfterPages();
    toast(`页面 key 已改为 ${key}`);
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
}

$('#addPageBtn').addEventListener('click', () => openPageEditor(null));
$('#refreshPagesBtn').addEventListener('click', () => {
  refreshAfterPages().then(() => toast('页面已刷新')).catch(showError);
});
$('#pageCancel').addEventListener('click', closePageEditor);
$('#p_type').addEventListener('change', syncPageConfigRows);
$('#saveTermBtn').addEventListener('click', async () => {
  const year = $('#reportYearInput').value.trim();
  const season = $('#reportSeason').value;
  if (!/^\d{4}$/.test(year)) return alertDialog('年份需为 4 位数字');
  try {
    const data = await request('/settings', { method: 'PUT', body: { reportYear: year, reportSeason: season } });
    state.reportYear = data.reportYear || year;
    state.reportSeason = data.reportSeason || season;
    state.reportTerm = data.reportTerm || state.reportTerm;
    $('#reportYearInput').value = state.reportYear;
    $('#reportSeason').value = state.reportSeason;
    $('#archiveYear').value = state.reportYear;
    $('#archiveSeason').value = state.reportSeason;
    toast('学期已更新');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});
$('#defaultJoinDateForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const data = await request('/settings', {
      method: 'PUT',
      body: { defaultJoinDate: $('#defaultJoinDateInput').value },
    });
    state.defaultJoinDate = data.defaultJoinDate || '';
    state.defaultJoinDateText = data.defaultJoinDateText || '';
    $('#defaultJoinDateInput').value = state.defaultJoinDate;
    if (isLayoutMode()) renderLayoutEditor();
    toast(state.defaultJoinDateText ? `默认入会日期已设为 ${state.defaultJoinDateText}` : '已清除默认入会日期');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});
$('#resetLoginPreface').addEventListener('click', () => {
  const copy = (state.meta && state.meta.loginCopy) || {};
  $('#loginPrefaceInput').value = copy.defaultPreface || '';
});

/* ---------- 登录页样式 ---------- */

const LOGIN_COLOR_FIELDS = [
  ['loginBgStart', 'bgStart'],
  ['loginBgEnd', 'bgEnd'],
  ['loginAccent', 'accent'],
  ['loginButtonStart', 'buttonStart'],
  ['loginText', 'text'],
  ['loginScrimColor', 'scrimColor'],
  ['loginInputBg', 'inputBg'],
  ['loginInputBorder', 'inputBorder'],
  ['loginInputPlaceholder', 'inputPlaceholder'],
];

function currentLoginStyle() {
  return { ...DEFAULT_LOGIN_STYLE, ...(state.loginStyle || {}) };
}

function fillLoginFontSelect(select, current, key) {
  const fonts = state.themeFonts;
  const presets = (fonts && fonts.presets) || (state.meta && state.meta.fontPresets) || [];
  const uploads = (fonts && fonts.uploads) || [];
  select.textContent = '';
  select.append(new Option('系统默认', ''));
  for (const preset of presets) select.append(new Option(preset.name, preset.id));
  if (uploads.length > 0) {
    const group = document.createElement('optgroup');
    group.label = '上传字体';
    for (const font of uploads) group.append(new Option(font.name, font.id));
    select.append(group);
  }
  select.value = current;
  if (select.value !== current) {
    if (!fonts && current) {
      // 字体库还没加载完，先保留当前选择，等加载完成再校验
      select.append(new Option('当前字体', current));
      select.value = current;
    } else {
      select.value = '';
      if (state.loginStyle) state.loginStyle[key] = null;
    }
  }
}

function renderLoginFontOptions() {
  if (!state.loginStyle) return;
  fillLoginFontSelect($('#t_loginFont'), state.loginStyle.font || '', 'font');
  fillLoginFontSelect($('#t_loginInputFont'), state.loginStyle.inputFont || '', 'inputFont');
}

function renderLoginStyleForm() {
  const style = currentLoginStyle();
  for (const [name, key] of LOGIN_COLOR_FIELDS) setColorInputs(name, style[key]);
  $('#t_loginScrim').value = String(style.scrim);
  $('#t_loginScrimValue').textContent = Number(style.scrim).toFixed(2);
  $('#loginBgName').textContent = style.bgImage
    ? `当前背景图：${style.bgImage.split('/').pop()}`
    : '未设置背景图';
  $('#t_loginBgFade').value = String(style.bgFade ?? 5);
  $('#t_loginBgFadeValue').textContent = `${style.bgFade ?? 5}%`;
  renderLoginFontOptions();
}

function readLoginStyleForm() {
  const style = currentLoginStyle();
  for (const [name, key] of LOGIN_COLOR_FIELDS) {
    style[key] = ($(`#t_${name}Hex`).value.trim() || $(`#t_${name}`).value || style[key]).toLowerCase();
  }
  style.scrim = Number($('#t_loginScrim').value);
  style.font = $('#t_loginFont').value || null;
  style.inputFont = $('#t_loginInputFont').value || null;
  style.bgFade = Number($('#t_loginBgFade').value);
  return style;
}

for (const [name] of LOGIN_COLOR_FIELDS) {
  $(`#t_${name}`).addEventListener('input', (event) => {
    $(`#t_${name}Hex`).value = event.target.value.toUpperCase();
  });
  $(`#t_${name}Hex`).addEventListener('input', (event) => {
    const value = event.target.value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(value)) $(`#t_${name}`).value = value;
  });
}

$('#t_loginScrim').addEventListener('input', (event) => {
  $('#t_loginScrimValue').textContent = Number(event.target.value).toFixed(2);
});
$('#t_loginBgFade').addEventListener('input', (event) => {
  $('#t_loginBgFadeValue').textContent = `${event.target.value}%`;
});

$('#loginStyleForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const style = readLoginStyleForm();
  try {
    const data = await request('/settings', { method: 'PUT', body: { loginStyle: style } });
    state.loginStyle = data.loginStyle;
    renderLoginStyleForm();
    toast('登录页样式已保存');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

$('#loginBgFile').addEventListener('change', async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const extensions = (state.meta && state.meta.extensions && state.meta.extensions.image) || ['.jpg', '.jpeg', '.png', '.webp'];
  const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  if (!extensions.includes(ext)) return alertDialog(`只支持 ${extensions.join(' / ')} 格式`);
  const limit = (state.meta && state.meta.limits && state.meta.limits.image) || 5 * 1024 * 1024;
  if (file.size > limit) return alertDialog(`背景图不能超过 ${Math.round(limit / 1024 / 1024)}MB`);
  try {
    const name = `login-bg-${Date.now()}${ext}`;
    const result = await upload({ kind: 'decor', dir: '', name, file });
    const url = (result.file && result.file.url ? result.file.url : `/images/decor/${name}`).split('?')[0];
    state.loginStyle = { ...readLoginStyleForm(), bgImage: url };
    renderLoginStyleForm();
    toast('背景图已上传，点击「保存登录页样式」后生效');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});

$('#loginBgClear').addEventListener('click', () => {
  state.loginStyle = { ...readLoginStyleForm(), bgImage: '' };
  renderLoginStyleForm();
  toast('背景图已清除，保存样式后生效', { type: 'info' });
});

$('#loginStylePreview').addEventListener('click', () => {
  window.open('/', '_blank', 'noopener');
});

/* ---------- 加载遮罩样式 ---------- */

const LOADER_COLOR_FIELDS = [
  ['loaderMask', 'maskColor', false],
  ['loaderCard', 'cardColor', false],
  ['loaderBarFrom', 'barFrom', true],
  ['loaderBarTo', 'barTo', true],
  ['loaderTrack', 'trackColor', true],
  ['loaderText', 'textColor', true],
];

const LOADER_OPACITY_FIELDS = [
  ['t_loaderMaskOpacity', 'maskOpacity'],
  ['t_loaderCardOpacity', 'cardOpacity'],
  ['t_loaderTrackOpacity', 'trackOpacity'],
];

function currentLoaderStyle() {
  return { ...DEFAULT_LOADER_STYLE, ...(state.loaderStyle || {}) };
}

function setLoaderColorInputs(name, value, optional, fallback) {
  const valid = /^#[0-9a-fA-F]{6}$/.test(value || '');
  $(`#t_${name}Hex`).value = valid ? value.toUpperCase() : '';
  $(`#t_${name}`).value = valid ? value : (optional ? '#000000' : fallback);
}

function renderLoaderStyleForm() {
  if (!$('#loaderStyleForm')) return;
  const style = currentLoaderStyle();
  $('#t_loaderTitle').value = style.title || '';
  for (const [name, key, optional] of LOADER_COLOR_FIELDS) {
    setLoaderColorInputs(name, style[key], optional, DEFAULT_LOADER_STYLE[key]);
  }
  for (const [id, key] of LOADER_OPACITY_FIELDS) {
    $(`#${id}`).value = String(style[key]);
    $(`#${id}Value`).textContent = Number(style[key]).toFixed(2);
  }
  $('#t_loaderBarHeight').value = String(style.barHeight);
  $('#t_loaderBarRadius').value = String(style.barRadius);
  $('#t_loaderBarWidth').value = String(style.barWidth);
  $('#t_loaderShowPercent').checked = style.showPercent !== false;
  $('#t_loaderShowBytes').checked = style.showBytes !== false;
}

function readLoaderStyleForm() {
  const colorOf = (name, fallback) => {
    const value = $(`#t_${name}Hex`).value.trim().toLowerCase();
    return value || fallback;
  };
  return {
    title: $('#t_loaderTitle').value.trim(),
    maskColor: colorOf('loaderMask', DEFAULT_LOADER_STYLE.maskColor),
    cardColor: colorOf('loaderCard', DEFAULT_LOADER_STYLE.cardColor),
    barFrom: colorOf('loaderBarFrom', ''),
    barTo: colorOf('loaderBarTo', ''),
    trackColor: colorOf('loaderTrack', ''),
    textColor: colorOf('loaderText', ''),
    maskOpacity: Number($('#t_loaderMaskOpacity').value),
    cardOpacity: Number($('#t_loaderCardOpacity').value),
    trackOpacity: Number($('#t_loaderTrackOpacity').value),
    barHeight: Number($('#t_loaderBarHeight').value),
    barRadius: Number($('#t_loaderBarRadius').value),
    barWidth: Number($('#t_loaderBarWidth').value),
    showPercent: $('#t_loaderShowPercent').checked,
    showBytes: $('#t_loaderShowBytes').checked,
  };
}

for (const [name] of LOADER_COLOR_FIELDS) {
  $(`#t_${name}`).addEventListener('input', (event) => {
    $(`#t_${name}Hex`).value = event.target.value.toUpperCase();
  });
  $(`#t_${name}Hex`).addEventListener('input', (event) => {
    const value = event.target.value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(value)) $(`#t_${name}`).value = value;
  });
}
for (const [id] of LOADER_OPACITY_FIELDS) {
  $(`#${id}`).addEventListener('input', (event) => {
    $(`#${id}Value`).textContent = Number(event.target.value).toFixed(2);
  });
}

$('#loaderStyleForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const style = readLoaderStyleForm();
  try {
    const data = await request('/settings', { method: 'PUT', body: { loaderStyle: style } });
    state.loaderStyle = data.loaderStyle;
    renderLoaderStyleForm();
    toast('加载遮罩样式已保存，成员刷新报告时生效');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});
$('#loginCopyForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const data = await request('/settings', { method: 'PUT', body: { loginPreface: $('#loginPrefaceInput').value } });
    state.meta.loginCopy = { ...(state.meta.loginCopy || {}), preface: data.loginPreface };
    $('#loginPrefaceInput').value = data.loginPreface;
    toast(data.loginPreface ? '登录页前言已更新' : '登录页前言已清空，登录页将不再显示');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    showError(error);
  }
});
$('#pageForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const type = $('#p_type').value;
  const title = $('#p_title').value.trim();
  if (!title) {
    $('#pageFormMessage').textContent = '请填写页面标题';
    $('#pageFormMessage').hidden = false;
    return;
  }
  const config = type === 'stat'
    ? { field: $('#p_statField').value }
    : type === 'memory'
      ? { index: Number($('#p_memoryIndex').value) }
      : (type === 'story' || type === 'timeline')
        ? {
          kicker: $('#p_storyKicker').value.trim(),
          title: $('#p_storyTitle').value.trim(),
          date: type === 'timeline' ? '' : $('#p_storyDate').value.trim(),
          paragraphs: $('#p_storyParagraphs').value.split(/\n\s*\n/).map(item => item.trim()).filter(Boolean),
          footer: $('#p_storyFooter').value.trim(),
          ...(type === 'timeline' ? { part: timelinePartOf($('#p_timelinePart').value) } : {}),
        }
        : {};
  try {
    if (state.editingPageKey) {
      await request(`/pages/${encodeURIComponent(state.editingPageKey)}`, { method: 'PUT', body: { type, title, config } });
    } else {
      await request('/pages', { method: 'POST', body: { type, title, config } });
    }
    closePageEditor();
    await refreshAfterPages();
    toast('页面已保存');
  } catch (error) {
    if (error.status === 401) return showLogin('登录已过期，请重新登录');
    $('#pageFormMessage').textContent = error.message;
    $('#pageFormMessage').hidden = false;
  }
});

/* ---------- 全体活动一览 ---------- */

let timelineActivities = [];
let timelineActivitiesReady = false;
let timelinePreviewLoading = false;
let timelinePreviewFailed = false;

async function loadTimelineActivities() {
  const data = await request('/timeline/activities');
  timelineActivities = data.items || [];
  timelineActivitiesReady = true;
  timelinePreviewFailed = false;
  renderTimelineActivities(data.maxPerPage || 10);
}

async function ensureTimelinePreviewActivities() {
  if (adminTimelineHasSource() || timelinePreviewLoading || timelinePreviewFailed) return;
  timelinePreviewLoading = true;
  try {
    await loadTimelineActivities();
  } catch (error) {
    timelinePreviewFailed = true;
    if (error.status === 401) showLogin('登录已过期，请重新登录');
  } finally {
    timelinePreviewLoading = false;
    if (isLayoutMode()) renderLayoutCanvas();
  }
}

function timelineField(labelText, node) {
  const label = document.createElement('label');
  label.append(labelText, node);
  return label;
}

// 刷新活动列表前先收集各行未保存的输入，按活动 id 回填，避免保存一条把其他行还原
function collectTimelineDrafts() {
  const drafts = new Map();
  document.querySelectorAll('#timelineList .row[data-activity-id]').forEach(row => {
    const inputs = row.querySelectorAll('input.field');
    const select = row.querySelector('select.field');
    if (inputs.length < 2 || !select) return;
    drafts.set(row.dataset.activityId, {
      dateLabel: inputs[0].value,
      title: inputs[1].value,
      part: select.value,
    });
  });
  return drafts;
}

function renderTimelineActivities(maxPerPage) {
  const box = $('#timelineList');
  if (!box) return;
  const drafts = collectTimelineDrafts();
  box.textContent = '';
  const counts = new Map();
  for (const item of timelineActivities) {
    const part = timelinePartOf(item.part);
    counts.set(part, (counts.get(part) || 0) + 1);
  }
  const options = timelinePageOptions();
  const parts = [...new Set([...options.map(option => option.part), ...counts.keys()])].sort((a, b) => a - b);
  const summary = parts.map(part => `第 ${part} 页 ${counts.get(part) || 0} 场`).join('，');
  $('#timelineHint').textContent = `共 ${timelineActivities.length} 场；${summary}（建议每页不超过 ${maxPerPage} 场）`;
  if (timelineActivities.length === 0) {
    box.append(el('p', 'muted', '还没有活动，点「添加活动」'));
    return;
  }
  for (const item of timelineActivities) {
    const row = el('div', 'row');
    row.dataset.activityId = item.id;
    const main = el('div', 'row-main timeline-row-main');
    const thumb = document.createElement('button');
    thumb.type = 'button';
    thumb.className = 'timeline-thumb';
    if (item.photoUrl) {
      const img = document.createElement('img');
      img.src = item.photoUrl;
      img.alt = item.title || '活动照片';
      img.loading = 'lazy';
      img.draggable = false;
      img.addEventListener('error', () => {
        img.remove();
        thumb.classList.add('is-empty');
        thumb.textContent = '照片加载失败';
        thumb.disabled = true;
      });
      thumb.append(img);
      thumb.title = '查看照片';
      thumb.setAttribute('aria-label', `预览${item.title || '活动'}照片`);
      thumb.addEventListener('click', () => openPhotoLightbox(item.photoUrl, `${item.id} · ${item.title}`));
    } else {
      thumb.classList.add('is-empty');
      thumb.textContent = '无图';
      thumb.disabled = true;
    }

    const grid = el('div', 'grid');
    const dateInput = document.createElement('input');
    dateInput.className = 'field';
    dateInput.value = item.dateLabel || '';
    dateInput.placeholder = '如：10月18日、23—24日';
    const titleInput = document.createElement('input');
    titleInput.className = 'field';
    titleInput.value = item.title || '';
    titleInput.maxLength = 80;
    titleInput.placeholder = '名称较长可在断点输入 {{\\n}}';
    const partSelect = document.createElement('select');
    partSelect.className = 'field';
    for (const option of options) partSelect.append(new Option(option.label, String(option.part)));
    partSelect.value = String(timelinePartOf(item.part));
    const draft = drafts.get(item.id);
    if (draft) {
      dateInput.value = draft.dateLabel;
      titleInput.value = draft.title;
      if ([...partSelect.options].some(option => option.value === draft.part)) {
        partSelect.value = draft.part;
      }
    }
    grid.append(timelineField('日期', dateInput), timelineField('活动名称', titleInput), timelineField('分页', partSelect));

    const actions = el('div', 'row-actions');
    actions.append(el('span', 'muted', `${item.id} · 第 ${item.position || '-'} 位`));
    actions.append(button('保存', 'ghost', async () => {
      try {
        await request(`/timeline/activities/${encodeURIComponent(item.id)}`, {
          method: 'PUT',
          body: { title: titleInput.value.trim(), dateLabel: dateInput.value.trim(), part: Number(partSelect.value) },
        });
        toast('活动已保存');
        await loadTimelineActivities();
      } catch (error) {
        showError(error);
      }
    }));
    actions.append(button('上移', 'ghost', () => moveTimeline(item.id, 'up')));
    actions.append(button('下移', 'ghost', () => moveTimeline(item.id, 'down')));

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.hidden = true;
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (file) await uploadTimelinePhoto(item.id, file);
    });
    const picker = el('label', 'ghost file-picker', '上传照片');
    picker.append(fileInput);
    actions.append(picker);

    if (item.photoUrl) {
      actions.append(button('删照片', 'ghost', async () => {
        if (!await confirmDialog('删除这张活动照片？删除后不可恢复。', { title: '删除照片', confirmText: '删除', danger: true })) return;
        try {
          await request(`/timeline/activities/${encodeURIComponent(item.id)}/photo`, { method: 'DELETE' });
          toast('照片已删除');
          await loadTimelineActivities();
        } catch (error) {
          showError(error);
        }
      }));
    }
    actions.append(button('删除', 'danger', async () => {
      if (!await confirmDialog(`删除活动「${item.title}」？照片也会一并删除。`, { title: '删除活动', confirmText: '删除', danger: true })) return;
      try {
        await request(`/timeline/activities/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
        toast('活动已删除');
        await loadTimelineActivities();
      } catch (error) {
        showError(error);
      }
    }));

    main.append(thumb, grid, actions);
    row.append(main);
    box.append(row);
  }
}

async function moveTimeline(id, direction) {
  try {
    await request(`/timeline/activities/${encodeURIComponent(id)}/move`, { method: 'POST', body: { direction } });
    await loadTimelineActivities();
  } catch (error) {
    showError(error);
  }
}

const TIMELINE_PHOTO_EXT = ['.jpg', '.jpeg', '.png', '.webp'];

function timelinePhotoExt(file) {
  return (String(file && file.name).match(/\.[^.]+$/) || [''])[0].toLowerCase();
}

function timelinePhotoProblem(file) {
  if (!TIMELINE_PHOTO_EXT.includes(timelinePhotoExt(file))) {
    return '只支持 jpg / jpeg / png / webp（HEIC 请先转 JPG）';
  }
  const limit = (state.meta && state.meta.limits && state.meta.limits.image) || 5 * 1024 * 1024;
  if (file.size > limit) return `图片不能超过 ${Math.round(limit / 1024 / 1024)}MB`;
  return '';
}

async function postTimelinePhoto(id, file) {
  const ext = timelinePhotoExt(file);
  await request(`/timeline/activities/${encodeURIComponent(id)}/photo?ext=${encodeURIComponent(ext)}`, {
    method: 'POST',
    raw: true,
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  });
}

async function uploadTimelinePhoto(id, file) {
  const problem = timelinePhotoProblem(file);
  if (problem) return alertDialog(problem);
  try {
    await postTimelinePhoto(id, file);
    toast('照片已上传');
    await loadTimelineActivities();
  } catch (error) {
    showError(error);
  }
}

let timelineBatchFiles = [];
let timelineBatchPlan = [];
let timelineBatchBusy = false;

function parseTimelineBatch(files) {
  const byId = new Map(timelineActivities.map(item => [item.id, item]));
  const byPosition = new Map(timelineActivities.map(item => [Number(item.position), item]));
  const overwrite = Boolean($('#timelineBatchOverwrite') && $('#timelineBatchOverwrite').checked);
  const plan = [];
  for (const file of files) {
    const entry = { file, ext: timelinePhotoExt(file), activity: null, status: 'ready', message: '' };
    plan.push(entry);
    const problem = timelinePhotoProblem(file);
    if (problem) {
      entry.status = 'error';
      entry.message = problem;
      continue;
    }
    const stem = String(file.name).replace(/\.[^.]+$/, '');
    const match = /^(act-)?0*(\d+)$/i.exec(stem);
    if (!match) {
      entry.status = 'error';
      entry.message = '文件名无法识别';
      continue;
    }
    const num = Number(match[2]);
    if (match[1]) {
      const id = `act-${String(num).padStart(2, '0')}`;
      entry.activity = byId.get(id) || null;
      if (!entry.activity) {
        entry.status = 'error';
        entry.message = `未找到活动 ${id}（act- 前缀只按 id 匹配）`;
        continue;
      }
    } else {
      entry.activity = byPosition.get(num) || null;
      if (!entry.activity) {
        entry.status = 'error';
        entry.message = `第 ${num} 位没有活动`;
        continue;
      }
    }
    if (entry.activity.photoUrl && !overwrite) {
      entry.status = 'skip';
      entry.message = '已有照片（勾选覆盖后上传）';
    }
  }
  const groups = new Map();
  for (const entry of plan) {
    if (entry.status !== 'ready') continue;
    if (!groups.has(entry.activity.id)) groups.set(entry.activity.id, []);
    groups.get(entry.activity.id).push(entry);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => TIMELINE_PHOTO_EXT.indexOf(a.ext) - TIMELINE_PHOTO_EXT.indexOf(b.ext)
      || a.file.name.localeCompare(b.file.name));
    const chosen = group[0];
    for (const extra of group.slice(1)) {
      extra.status = 'skip';
      extra.message = `同一活动已有 ${chosen.file.name}，跳过`;
    }
  }
  return plan;
}

function renderTimelineBatch() {
  const box = $('#timelineBatchPlan');
  const progress = $('#timelineBatchProgress');
  const actions = $('#timelineBatchActions');
  if (!box || !progress || !actions) return;
  box.textContent = '';
  const hasFiles = timelineBatchFiles.length > 0;
  box.hidden = !hasFiles;
  actions.hidden = !hasFiles;
  progress.hidden = !hasFiles;
  if (!hasFiles) {
    progress.textContent = '';
    return;
  }
  const counts = { ready: 0, skip: 0, error: 0, done: 0, failed: 0 };
  for (const entry of timelineBatchPlan) counts[entry.status] = (counts[entry.status] || 0) + 1;
  if (!timelineBatchBusy) {
    progress.textContent = `计划：${counts.ready} 张待上传，${counts.skip} 张跳过，${counts.error} 个问题`
      + `${counts.done ? `，已完成 ${counts.done} 张` : ''}${counts.failed ? `，失败 ${counts.failed} 张` : ''}`;
  }
  for (const entry of timelineBatchPlan) {
    const row = el('div', 'row');
    const main = el('div', 'row-main');
    main.append(el('strong', null, entry.file.name));
    const target = entry.activity
      ? `${entry.activity.id} · 第 ${entry.activity.position || '-'} 位 · ${entry.activity.title}`
      : '未匹配';
    const statusText = entry.status === 'ready' ? '待上传'
      : entry.status === 'skip' ? '跳过'
        : entry.status === 'done' ? '已上传'
          : entry.status === 'failed' ? '失败' : '问题';
    main.append(el('span', 'muted', `${target} · ${statusText}${entry.message ? ` · ${entry.message}` : ''}`));
    row.append(main);
    box.append(row);
  }
  const confirm = $('#timelineBatchConfirm');
  if (confirm) {
    confirm.disabled = timelineBatchBusy || counts.ready === 0;
    confirm.textContent = timelineBatchBusy ? '上传中…' : '开始上传';
  }
}

function clearTimelineBatch() {
  timelineBatchFiles = [];
  timelineBatchPlan = [];
  const input = $('#timelineBatchInput');
  if (input) input.value = '';
  renderTimelineBatch();
}

$('#timelineBatchInput').addEventListener('change', (event) => {
  timelineBatchFiles = [...(event.target.files || [])];
  timelineBatchPlan = parseTimelineBatch(timelineBatchFiles);
  renderTimelineBatch();
});

$('#timelineBatchOverwrite').addEventListener('change', () => {
  if (timelineBatchFiles.length === 0) return;
  timelineBatchPlan = parseTimelineBatch(timelineBatchFiles);
  renderTimelineBatch();
});

$('#timelineBatchCancel').addEventListener('click', () => {
  if (timelineBatchBusy) return;
  clearTimelineBatch();
});

$('#timelineBatchConfirm').addEventListener('click', async () => {
  if (timelineBatchBusy) return;
  const pending = timelineBatchPlan.filter(entry => entry.status === 'ready');
  if (pending.length === 0) return;
  timelineBatchBusy = true;
  const progress = $('#timelineBatchProgress');
  if (progress) progress.hidden = false;
  let done = 0;
  let failed = 0;
  for (let index = 0; index < pending.length; index += 1) {
    const entry = pending[index];
    if (progress) progress.textContent = `正在上传 ${index + 1}/${pending.length}：${entry.file.name}`;
    try {
      await postTimelinePhoto(entry.activity.id, entry.file);
      entry.status = 'done';
      done += 1;
    } catch (error) {
      entry.status = 'failed';
      entry.message = (error && error.message) || '上传失败';
      failed += 1;
    }
  }
  timelineBatchBusy = false;
  timelineBatchPlan = timelineBatchPlan.filter(entry => entry.status !== 'done');
  timelineBatchFiles = timelineBatchPlan.map(entry => entry.file);
  renderTimelineBatch();
  await loadTimelineActivities();
  if (progress) progress.textContent = `完成：上传 ${done} 张${failed ? `，失败 ${failed} 张（可重新选择失败文件重试）` : ''}`;
  if (failed === 0) toast(`活动照片已上传 ${done} 张`);
  else showError({ message: `有 ${failed} 张照片上传失败，详见列表` });
});

$('#timelineAdd').addEventListener('click', async () => {
  try {
    const firstPart = timelinePageOptions()[0].part;
    await request('/timeline/activities', { method: 'POST', body: { title: '新活动', dateLabel: '', part: firstPart } });
    toast('已添加活动，请编辑日期和名称');
    await loadTimelineActivities();
  } catch (error) {
    showError(error);
  }
});

/* ---------- 启动 ---------- */

(async function start() {
  try {
    const session = await request('/session');
    $('#whoami').textContent = `已登录：${session.username}`;
    await enterPanel();
  } catch (error) {
    if (error.status !== 401) showLogin('无法连接服务器，请刷新重试');
  }
})();
