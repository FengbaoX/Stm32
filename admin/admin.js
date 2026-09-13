const TOKEN_KEY = "labRecruitmentAdminToken";
const CYCLE_KEY = "labRecruitmentAdminCycle";

const TRACK_LABELS = {
  mechanical: "机械组",
  hardware: "硬件组",
  embedded: "电控组",
  vision: "视觉组",
  promotion: "宣传组",
};

const STATUS_CLASSES = {
  已提交: "status-badge--new",
  审核中: "status-badge--review",
  进入沟通: "status-badge--talk",
  已通过: "status-badge--pass",
  候补: "status-badge--hold",
  未通过: "status-badge--fail",
};

const RECOMMENDATION_LABELS = {
  strong_yes: "强烈推荐",
  yes: "推荐",
  hold: "待定",
  no: "不推荐",
};

const SCORE_FIELDS = [
  ["score_technical", "技术基础"],
  ["score_project", "项目经历"],
  ["score_problem_solving", "解决问题"],
  ["score_communication", "沟通表达"],
  ["score_motivation", "积极性"],
  ["score_overall", "综合评价"],
];

const ERROR_MESSAGES = {
  admin_not_configured: "后台尚未配置完成，请检查 Cloudflare 环境变量。",
  authentication_required: "登录已失效，请重新获取验证码。",
  staff_access_denied: "这个邮箱不在工作人员名单中。",
  insufficient_role: "当前账号没有执行这个操作的权限。",
  invalid_email: "邮箱格式不正确。",
  invalid_code: "验证码无效或已过期。",
  email_rate_limited: "验证码发送过于频繁，请稍后再试。",
  email_send_failed: "验证码邮件发送失败，请检查 Supabase 邮件配置。",
  database_unavailable: "数据库暂时不可用，请稍后重试。",
  network_error: "网络连接失败，请检查网络后重试。",
  invalid_application: "候选人参数无效。",
  invalid_selection: "请选择至少一名候选人后再导出。",
  application_not_found: "没有找到该报名记录。",
  invalid_status: "报名状态无效。",
  invalid_interviewer: "选择的工作人员无效或已停用。",
  too_many_interviewers: "一次最多分配 30 名面试官。",
  invalid_display_name: "请填写工作人员显示名称。",
  invalid_role: "工作人员角色无效。",
  invalid_recommendation: "面试结论无效。",
  cannot_disable_self: "不能停用自己的管理员账号或降低自己的权限。",
  last_admin: "至少需要保留一名启用的管理员。",
  not_assigned: "这条报名还没有分配给你。",
  review_locked: "评价已提交，只能由管理员继续修改。",
  review_incomplete: "请完成全部评分、综合结论后再提交。",
  invalid_score: "评分必须是 1 到 5 的整数。",
  method_not_allowed: "请求方式无效。",
  request_failed: "请求失败，请稍后重试。",
  internal_error: "服务端发生错误，请稍后重试。",
};

const state = {
  accessToken: "",
  profile: null,
  applications: [],
  staff: [],
  cycle: localStorage.getItem(CYCLE_KEY) || "",
  selectedId: "",
  selectedCandidateIds: new Set(),
  exporting: false,
  activeTab: "candidates",
};

const elements = {
  loginView: document.getElementById("login-view"),
  adminView: document.getElementById("admin-view"),
  loginMessage: document.getElementById("login-message"),
  emailForm: document.getElementById("email-form"),
  emailInput: document.getElementById("login-email"),
  sendCodeButton: document.getElementById("send-code-button"),
  codeForm: document.getElementById("code-form"),
  codeInput: document.getElementById("login-code"),
  verifyCodeButton: document.getElementById("verify-code-button"),
  changeEmailButton: document.getElementById("change-email-button"),
  userAvatar: document.getElementById("user-avatar"),
  userName: document.getElementById("user-name"),
  userRole: document.getElementById("user-role"),
  cycleLabel: document.getElementById("cycle-label"),
  refreshButton: document.getElementById("refresh-button"),
  logoutButton: document.getElementById("logout-button"),
  candidateHeading: document.getElementById("candidate-heading"),
  candidateSubtitle: document.getElementById("candidate-subtitle"),
  exportButton: document.getElementById("export-button"),
  selectionSummary: document.getElementById("selection-summary"),
  clearSelectionButton: document.getElementById("clear-selection-button"),
  selectionColumn: document.getElementById("selection-column"),
  selectAllCandidates: document.getElementById("select-all-candidates"),
  statTotal: document.getElementById("stat-total"),
  statPending: document.getElementById("stat-pending"),
  statAssigned: document.getElementById("stat-assigned"),
  statReviewed: document.getElementById("stat-reviewed"),
  searchInput: document.getElementById("search-input"),
  trackFilter: document.getElementById("track-filter"),
  statusFilter: document.getElementById("status-filter"),
  assignmentFilter: document.getElementById("assignment-filter"),
  cycleField: document.getElementById("cycle-field"),
  cycleInput: document.getElementById("cycle-input"),
  cycleApplyButton: document.getElementById("cycle-apply-button"),
  tableBody: document.getElementById("candidate-table-body"),
  candidateEmpty: document.getElementById("candidate-empty"),
  staffTabButton: document.getElementById("staff-tab-button"),
  candidatesTab: document.getElementById("candidates-tab"),
  staffTab: document.getElementById("staff-tab"),
  staffForm: document.getElementById("staff-form"),
  staffFormTitle: document.getElementById("staff-form-title"),
  staffEmail: document.getElementById("staff-email"),
  staffName: document.getElementById("staff-name"),
  staffRole: document.getElementById("staff-role"),
  staffActive: document.getElementById("staff-active"),
  staffMessage: document.getElementById("staff-message"),
  staffCancelButton: document.getElementById("staff-cancel-button"),
  staffList: document.getElementById("staff-list"),
  drawer: document.getElementById("candidate-drawer"),
  drawerTitle: document.getElementById("drawer-title"),
  drawerSubtitle: document.getElementById("drawer-subtitle"),
  drawerBody: document.getElementById("drawer-body"),
  toast: document.getElementById("toast"),
};

class ApiError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function errorMessage(error) {
  return ERROR_MESSAGES[error?.code] || error?.message || "操作失败，请稍后重试。";
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function trackLabel(track) {
  return TRACK_LABELS[track] || track || "—";
}

function recommendationLabel(value) {
  return RECOMMENDATION_LABELS[value] || "尚未判断";
}

function roleLabel(role) {
  if (role === "admin") return "管理员";
  if (role === "full_interviewer") return "全职面试官";
  return "面试官";
}

function statusBadge(status) {
  return `<span class="status-badge ${STATUS_CLASSES[status] || "status-badge--new"}">${escapeHtml(status || "已提交")}</span>`;
}

function recommendationBadge(value) {
  const className = value === "hold" ? "recommendation-badge--hold" : value === "no" ? "recommendation-badge--no" : "";
  return `<span class="recommendation-badge ${className}">${escapeHtml(recommendationLabel(value))}</span>`;
}

function toast(message, type = "success") {
  clearTimeout(toast.timer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle("is-error", type === "error");
  elements.toast.classList.add("is-show");
  toast.timer = setTimeout(() => elements.toast.classList.remove("is-show"), 3200);
}

function setButtonLoading(button, loading, loadingText) {
  if (!button) return;
  if (loading) {
    button.dataset.originalText = button.textContent;
    button.textContent = loadingText || "处理中...";
    button.disabled = true;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
  }
}

async function adminApi(path, options = {}) {
  const { method = "GET", body, auth = true, responseType = "json" } = options;
  const headers = { Accept: responseType === "json" ? "application/json" : "*/*" };
  if (auth && state.accessToken) headers.Authorization = `Bearer ${state.accessToken}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("network_error");
  }

  if (responseType === "raw") {
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new ApiError(payload.error || "request_failed", response.status);
    }
    return response;
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(payload.error || "request_failed", response.status);
  return payload;
}

function setLoginMessage(message, type = "") {
  elements.loginMessage.textContent = message;
  elements.loginMessage.classList.toggle("is-error", type === "error");
  elements.loginMessage.classList.toggle("is-success", type === "success");
}

function setStaffMessage(message, type = "") {
  elements.staffMessage.textContent = message;
  elements.staffMessage.classList.toggle("is-error", type === "error");
  elements.staffMessage.classList.toggle("is-success", type === "success");
}

function showLogin() {
  elements.adminView.hidden = true;
  elements.loginView.hidden = false;
}

function showAdmin() {
  elements.loginView.hidden = true;
  elements.adminView.hidden = false;
}

function clearSession() {
  state.accessToken = "";
  state.profile = null;
  state.applications = [];
  state.staff = [];
  state.selectedId = "";
  state.selectedCandidateIds.clear();
  state.exporting = false;
  localStorage.removeItem(TOKEN_KEY);
  closeDrawer();
}

async function loadData(options = {}) {
  const { showLoading = false } = options;
  const params = new URLSearchParams();
  if (state.cycle) params.set("cycle", state.cycle);
  if (showLoading) elements.refreshButton.disabled = true;

  try {
    const data = await adminApi(`/api/admin/data${params.size ? `?${params}` : ""}`);
    state.profile = data.profile;
    state.applications = Array.isArray(data.applications) ? data.applications : [];
    state.staff = Array.isArray(data.staff) ? data.staff : [];
    state.cycle = data.cycle || state.cycle || "2026-autumn";
    localStorage.setItem(CYCLE_KEY, state.cycle);
    if (state.profile.role !== "admin") {
      state.selectedCandidateIds.clear();
    } else {
      const availableIds = new Set(state.applications.map((candidate) => candidate.id));
      state.selectedCandidateIds.forEach((id) => {
        if (!availableIds.has(id)) state.selectedCandidateIds.delete(id);
      });
    }
    renderShell();
    if (state.selectedId) {
      const selected = findCandidate(state.selectedId);
      if (selected) renderDrawer(selected);
      else closeDrawer();
    }
  } finally {
    if (showLoading) elements.refreshButton.disabled = false;
  }
}

function renderShell() {
  if (!state.profile) return;
  showAdmin();

  const isAdmin = state.profile.role === "admin";
  const isFullInterviewer = state.profile.role === "full_interviewer";
  const canViewAll = isAdmin || isFullInterviewer;
  elements.userAvatar.textContent = state.profile.display_name.slice(0, 1);
  elements.userName.textContent = state.profile.display_name;
  elements.userRole.textContent = roleLabel(state.profile.role);
  elements.cycleLabel.textContent = state.cycle;
  elements.cycleInput.value = state.cycle;
  elements.staffTabButton.hidden = !isAdmin;
  elements.exportButton.hidden = !isAdmin;
  elements.cycleField.hidden = !isAdmin;
  elements.candidateHeading.textContent = isAdmin
    ? "候选人审核"
    : isFullInterviewer
      ? "全职面试官工作台"
      : "我的面试候选人";
  elements.candidateSubtitle.textContent = isAdmin
    ? "查看本届报名信息、分配面试官并跟进审批状态。"
    : isFullInterviewer
      ? "可以查看全部候选人并提交面试评价，联系方式已自动脱敏。"
      : "这里只会显示分配给你的候选人，联系方式已自动脱敏。";
  elements.assignmentFilter.querySelector('option[value="reviewed"]').textContent = canViewAll
    ? "已有正式评价"
    : "我已评价";

  if (!isAdmin && state.activeTab === "staff") switchTab("candidates");
  renderStats();
  renderCandidateTable();
  renderStaff();
}

function renderStats() {
  const applications = state.applications;
  const pending = applications.filter((item) => ["已提交", "审核中"].includes(item.status)).length;
  const assigned = applications.filter((item) => item.assignments?.length).length;
  const reviewed = applications.filter((item) => {
    if (["admin", "full_interviewer"].includes(state.profile?.role)) {
      return (item.reviews || []).some((review) => review.submitted_at);
    }
    return Boolean(item.my_review?.submitted_at);
  }).length;

  elements.statTotal.textContent = applications.length;
  elements.statPending.textContent = pending;
  elements.statAssigned.textContent = assigned;
  elements.statReviewed.textContent = reviewed;
}

function filteredCandidates() {
  const query = elements.searchInput.value.trim().toLowerCase();
  const track = elements.trackFilter.value;
  const status = elements.statusFilter.value;
  const assignment = elements.assignmentFilter.value;

  return state.applications.filter((candidate) => {
    if (track && candidate.track !== track && candidate.second_track !== track) return false;
    if (status && candidate.status !== status) return false;
    if (assignment === "assigned" && !candidate.assignments?.length) return false;
    if (assignment === "unassigned" && candidate.assignments?.length) return false;
    if (assignment === "reviewed") {
      const hasReview = ["admin", "full_interviewer"].includes(state.profile?.role)
        ? (candidate.reviews || []).some((review) => review.submitted_at)
        : Boolean(candidate.my_review?.submitted_at);
      if (!hasReview) return false;
    }
    if (!query) return true;
    return [candidate.name, candidate.email, candidate.phone].some((value) =>
      String(value || "").toLowerCase().includes(query),
    );
  });
}

function renderCandidateTable() {
  const candidates = filteredCandidates();
  const isAdmin = state.profile?.role === "admin";
  elements.candidateEmpty.hidden = candidates.length > 0;
  elements.selectionColumn.hidden = !isAdmin;

  elements.tableBody.innerHTML = candidates.map((candidate) => {
    const secondTrack = candidate.second_track
      ? `<span class="tag tag--blue">二：${escapeHtml(trackLabel(candidate.second_track))}</span>`
      : "";
    const assignments = candidate.assignments?.length
      ? `<div class="assignment-stack">${candidate.assignments
          .map((item) => `<span>${escapeHtml(item.display_name)}</span>`)
          .join("")}</div>`
      : `<span class="muted-line">尚未分配</span>`;

    let reviewContent = "";
    if (["admin", "full_interviewer"].includes(state.profile?.role)) {
      const submitted = (candidate.reviews || []).filter((review) => review.submitted_at).length;
      reviewContent = `<div class="review-count"><strong>${submitted}</strong><small>份正式评价</small></div>`;
    } else {
      reviewContent = candidate.my_review?.submitted_at
        ? recommendationBadge(candidate.my_review.recommendation)
        : `<span class="tag">待评价</span>`;
    }

    const selectionCell = isAdmin
      ? `<td class="selection-cell">
          <input
            class="selection-checkbox"
            type="checkbox"
            data-select-candidate="${escapeHtml(candidate.id)}"
            aria-label="选择 ${escapeHtml(candidate.name)}"
            ${state.selectedCandidateIds.has(candidate.id) ? "checked" : ""}
            ${state.exporting ? "disabled" : ""}
          />
        </td>`
      : "";

    return `
      <tr>
        ${selectionCell}
        <td>
          <div class="candidate-cell">
            <span class="candidate-avatar">${escapeHtml(candidate.name.slice(0, 1))}</span>
            <span>
              <strong>${escapeHtml(candidate.name)}</strong>
              <small>${escapeHtml(candidate.email)}</small>
            </span>
          </div>
        </td>
        <td>
          <div class="tag-list">
            <span class="tag tag--green">${escapeHtml(trackLabel(candidate.track))}</span>
            ${secondTrack}
            ${candidate.accept_adjustment ? `<span class="tag">服从调剂</span>` : ""}
          </div>
        </td>
        <td>
          <strong>${escapeHtml(candidate.grade)}</strong>
          <span class="muted-line">每天 ${escapeHtml(candidate.hours)} 小时</span>
        </td>
        <td>
          <div class="contact-cell">
            <span>${escapeHtml(candidate.phone)}</span>
            <small>${escapeHtml(candidate.email)}</small>
          </div>
        </td>
        <td>${assignments}</td>
        <td>${reviewContent}</td>
        <td>${statusBadge(candidate.status)}</td>
        <td><span class="muted-line">${escapeHtml(formatDateTime(candidate.created_at))}</span></td>
        <td><button class="button button--ghost button--small" data-open-candidate="${escapeHtml(candidate.id)}" type="button">查看</button></td>
      </tr>
    `;
  }).join("");

  updateExportSelection(candidates);
}

function updateExportSelection(candidates = filteredCandidates()) {
  const isAdmin = state.profile?.role === "admin";
  const selectedCount = state.selectedCandidateIds.size;
  const selectedVisibleCount = candidates.filter((candidate) => state.selectedCandidateIds.has(candidate.id)).length;

  elements.selectionColumn.hidden = !isAdmin;
  elements.selectAllCandidates.checked = candidates.length > 0 && selectedVisibleCount === candidates.length;
  elements.selectAllCandidates.indeterminate = selectedVisibleCount > 0 && selectedVisibleCount < candidates.length;
  elements.selectAllCandidates.disabled = !isAdmin || candidates.length === 0 || state.exporting;

  elements.selectionSummary.hidden = !isAdmin || selectedCount === 0;
  elements.selectionSummary.textContent = `已选 ${selectedCount} 人`;
  elements.clearSelectionButton.hidden = !isAdmin || selectedCount === 0;
  elements.clearSelectionButton.disabled = state.exporting;
  elements.exportButton.hidden = !isAdmin;
  elements.exportButton.disabled = !isAdmin || selectedCount === 0 || state.exporting;
  elements.exportButton.textContent = state.exporting ? "导出中..." : selectedCount ? `导出所选 CSV (${selectedCount})` : "导出所选 CSV";
}

function findCandidate(id) {
  return state.applications.find((item) => item.id === id);
}

function scoreSelect(field, label, value, disabled = false) {
  const options = [1, 2, 3, 4, 5]
    .map((score) => `<option value="${score}" ${Number(value) === score ? "selected" : ""}>${score} 分</option>`)
    .join("");
  return `
    <label class="score-row">
      <span>${escapeHtml(label)}</span>
      <select name="${escapeHtml(field)}" ${disabled ? "disabled" : ""}>
        <option value="">未评分</option>
        ${options}
      </select>
    </label>
  `;
}

function renderReviewCard(review) {
  const scores = SCORE_FIELDS
    .filter(([field]) => review[field] !== null && review[field] !== undefined)
    .map(([field, label]) => `${label} ${review[field]}`)
    .join(" · ");
  return `
    <article class="review-card">
      <div class="review-card__head">
        <div>
          <h4>${escapeHtml(review.reviewer_name)} <small>${escapeHtml(roleLabel(review.reviewer_role))}</small></h4>
          <small>${review.submitted_at ? `提交于 ${escapeHtml(formatDateTime(review.submitted_at))}` : `草稿 · 更新于 ${escapeHtml(formatDateTime(review.updated_at))}`}</small>
        </div>
        ${recommendationBadge(review.recommendation)}
      </div>
      <div class="tag-list">
        ${scores ? `<span class="tag">${escapeHtml(scores)}</span>` : `<span class="tag">尚未评分</span>`}
      </div>
      ${review.notes ? `<p class="review-note">${escapeHtml(review.notes)}</p>` : ""}
    </article>
  `;
}

function renderDrawer(candidate) {
  const isAdmin = state.profile?.role === "admin";
  const isFullInterviewer = state.profile?.role === "full_interviewer";
  const canViewAllReviews = isAdmin || isFullInterviewer;
  const canReviewAll = isAdmin || isFullInterviewer;
  const reviews = candidate.reviews || [];
  const isAssignedToMe = canReviewAll || candidate.assignments?.some((item) => item.email === state.profile.email);
  const myReview = candidate.my_review || reviews.find((review) => review.reviewer_email === state.profile.email) || null;
  const reviewLocked = Boolean(myReview?.submitted_at && !isAdmin);

  elements.drawerTitle.textContent = candidate.name;
  elements.drawerSubtitle.textContent = `${trackLabel(candidate.track)} · ${candidate.grade} · 提交于 ${formatDateTime(candidate.created_at)}`;

  const assignmentBlock = isAdmin ? `
    <section class="detail-block">
      <h3>分配面试官</h3>
      <p class="section-help">可以分配多名面试官。面试官登录后只会看到分配给自己的候选人。</p>
      <form id="assignment-form">
        <div class="assignment-grid">
          ${state.staff.filter((member) => member.active && member.role === "interviewer").map((member) => `
            <label class="assignment-option">
              <input type="checkbox" name="interviewer" value="${escapeHtml(member.email)}" ${candidate.assignments.some((item) => item.email === member.email) ? "checked" : ""} />
              <span>
                <strong>${escapeHtml(member.display_name)}</strong>
                <small>${escapeHtml(member.email)} · ${escapeHtml(roleLabel(member.role))}</small>
              </span>
            </label>
          `).join("") || `<p class="section-help">还没有可用工作人员，请先到“工作人员”页面添加。</p>`}
        </div>
        <div class="form-actions" style="margin-top: 12px">
          <button class="button button--primary button--small" type="submit">保存分配</button>
        </div>
      </form>
    </section>
  ` : `
    <section class="detail-block detail-block--soft">
      <h3>面试分配</h3>
      <div class="tag-list">
        ${candidate.assignments.map((item) => `<span class="tag tag--green">${escapeHtml(item.display_name)}</span>`).join("") || `<span class="tag">尚未分配</span>`}
      </div>
    </section>
  `;

  const statusBlock = isAdmin ? `
    <section class="detail-block">
      <h3>最终报名状态</h3>
      <form id="status-form">
        <div class="status-row">
          <label class="form-field">
            <span>状态</span>
            <select name="status">
              ${["已提交", "审核中", "进入沟通", "已通过", "候补", "未通过"]
                .map((status) => `<option value="${status}" ${candidate.status === status ? "selected" : ""}>${status}</option>`)
                .join("")}
            </select>
          </label>
          <label class="form-field" style="flex: 2">
            <span>备注（可选）</span>
            <input name="note" maxlength="500" placeholder="例如：面试完成，等待组内确认" />
          </label>
          <button class="button button--primary" type="submit">更新状态</button>
        </div>
      </form>
    </section>
  ` : "";

  const reviewListBlock = canViewAllReviews ? `
    <section class="detail-block">
      <h3>面试评价 <span class="tag">${reviews.filter((review) => review.submitted_at).length} 份已提交</span></h3>
      <div class="review-list">
        ${reviews.length ? reviews.map(renderReviewCard).join("") : `<p class="section-help">还没有面试官填写评价。</p>`}
      </div>
    </section>
  ` : "";

  const reviewFormBlock = isAssignedToMe ? `
    <section class="detail-block detail-block--soft">
      <h3>${reviewLocked ? "我的评价" : myReview ? "继续填写评价" : "填写面试评价"}</h3>
      ${reviewLocked ? `<p class="review-submit-note">评价已于 ${escapeHtml(formatDateTime(myReview.submitted_at))} 提交。如需修改，请联系管理员。</p>` : ""}
      <form id="review-form">
        <div class="score-grid">
          ${SCORE_FIELDS.map(([field, label]) => scoreSelect(field, label, myReview?.[field], reviewLocked)).join("")}
        </div>
        <div class="form-grid" style="margin-top: 12px">
          <label class="form-field">
            <span>综合结论</span>
            <select name="recommendation" ${reviewLocked ? "disabled" : ""}>
              <option value="">请选择</option>
              ${Object.entries(RECOMMENDATION_LABELS)
                .map(([value, label]) => `<option value="${value}" ${myReview?.recommendation === value ? "selected" : ""}>${label}</option>`)
                .join("")}
            </select>
          </label>
          <label class="form-field form-field--full">
            <span>评语与待确认问题</span>
            <textarea name="notes" maxlength="2000" ${reviewLocked ? "disabled" : ""} placeholder="记录项目经历、技术基础、沟通表现和后续需要确认的问题。">${escapeHtml(myReview?.notes || "")}</textarea>
          </label>
        </div>
        ${reviewLocked ? "" : `
          <div class="form-actions" style="margin-top: 12px">
            <button class="button button--ghost" type="submit" name="action" value="draft">保存草稿</button>
            <button class="button button--primary" type="submit" name="action" value="submit">提交评价</button>
          </div>
        `}
      </form>
    </section>
  ` : `
    <section class="detail-block">
      <h3>面试评价</h3>
      <p class="section-help">${isAdmin ? "先将面试官本人分配到该候选人，才能填写评价。" : "这条报名没有分配给你，因此不能填写评价。"}</p>
    </section>
  `;

  elements.drawerBody.innerHTML = `
    <section class="detail-block">
      <div class="detail-grid">
        <div class="detail-item"><span>手机号</span><strong>${escapeHtml(candidate.phone)}</strong></div>
        <div class="detail-item"><span>邮箱</span><strong>${escapeHtml(candidate.email)}</strong></div>
        <div class="detail-item"><span>每天可投入</span><strong>${escapeHtml(candidate.hours)} 小时</strong></div>
        <div class="detail-item"><span>第一志愿</span><strong>${escapeHtml(trackLabel(candidate.track))}</strong></div>
        <div class="detail-item"><span>第二志愿</span><strong>${escapeHtml(candidate.second_track ? trackLabel(candidate.second_track) : "无")}</strong></div>
        <div class="detail-item"><span>服从调剂</span><strong>${candidate.accept_adjustment ? "是" : "否"}</strong></div>
        <div class="detail-item"><span>当前状态</span><strong>${statusBadge(candidate.status)}</strong></div>
        <div class="detail-item"><span>报名更新时间</span><strong>${escapeHtml(formatDateTime(candidate.updated_at))}</strong></div>
        <div class="detail-item"><span>信息修改次数</span><strong>${escapeHtml(candidate.edit_count)}</strong></div>
        <div class="detail-item"><span>隐私声明版本</span><strong>${escapeHtml(candidate.privacy_consent_version || "历史数据未记录")}</strong></div>
        <div class="detail-item"><span>隐私授权时间</span><strong>${escapeHtml(formatDateTime(candidate.privacy_consent_at))}</strong></div>
        <div class="detail-item"><span>跨境声明版本</span><strong>${escapeHtml(candidate.cross_border_consent_version || "历史数据未记录")}</strong></div>
        <div class="detail-item"><span>跨境授权时间</span><strong>${escapeHtml(formatDateTime(candidate.cross_border_consent_at))}</strong></div>
      </div>
    </section>
    <section class="detail-block detail-block--soft">
      <h3>报名陈述</h3>
      <p class="message-copy">${escapeHtml(candidate.message || "未填写补充信息。")}</p>
    </section>
    ${assignmentBlock}
    ${statusBlock}
    ${reviewListBlock}
    ${reviewFormBlock}
  `;

  bindDrawerForms(candidate);
}

function bindDrawerForms(candidate) {
  const assignmentForm = document.getElementById("assignment-form");
  assignmentForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    const interviewerEmails = Array.from(assignmentForm.querySelectorAll('input[name="interviewer"]:checked')).map(
      (input) => input.value,
    );
    setButtonLoading(button, true, "保存中...");
    try {
      await adminApi("/api/admin/assignments", {
        method: "POST",
        body: { applicationId: candidate.id, interviewerEmails },
      });
      toast("面试官分配已更新");
      await loadData();
    } catch (error) {
      toast(errorMessage(error), "error");
    } finally {
      setButtonLoading(button, false);
    }
  });

  const statusForm = document.getElementById("status-form");
  statusForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    const formData = new FormData(statusForm);
    setButtonLoading(button, true, "更新中...");
    try {
      await adminApi("/api/admin/status", {
        method: "POST",
        body: {
          applicationId: candidate.id,
          status: formData.get("status"),
          note: formData.get("note"),
        },
      });
      toast("报名状态已更新");
      await loadData();
    } catch (error) {
      toast(errorMessage(error), "error");
    } finally {
      setButtonLoading(button, false);
    }
  });

  const reviewForm = document.getElementById("review-form");
  reviewForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    const formData = new FormData(reviewForm);
    const payload = {
      applicationId: candidate.id,
      action: button?.value === "submit" ? "submit" : "draft",
    };
    for (const [field] of SCORE_FIELDS) payload[field] = formData.get(field);
    payload.recommendation = formData.get("recommendation");
    payload.notes = formData.get("notes");

    setButtonLoading(button, true, payload.action === "submit" ? "提交中..." : "保存中...");
    try {
      await adminApi("/api/admin/review", { method: "POST", body: payload });
      toast(payload.action === "submit" ? "面试评价已提交" : "评价草稿已保存");
      await loadData();
    } catch (error) {
      toast(errorMessage(error), "error");
    } finally {
      setButtonLoading(button, false);
    }
  });
}

function openDrawer(candidateId) {
  const candidate = findCandidate(candidateId);
  if (!candidate) return;
  state.selectedId = candidateId;
  renderDrawer(candidate);
  elements.drawer.classList.add("is-open");
  elements.drawer.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function closeDrawer() {
  state.selectedId = "";
  elements.drawer.classList.remove("is-open");
  elements.drawer.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

function renderStaff() {
  if (state.profile?.role !== "admin") return;
  if (!state.staff.length) {
    elements.staffList.innerHTML = `<div class="empty-state"><strong>还没有工作人员</strong><span>先添加一名管理员或面试官。</span></div>`;
    return;
  }

  elements.staffList.innerHTML = state.staff.map((member) => `
    <article class="staff-row">
      <div class="staff-row__identity">
        <strong>${escapeHtml(member.display_name)}</strong>
        <small>${escapeHtml(member.email)}</small>
      </div>
      <div class="staff-row__meta">
        <span class="tag">${escapeHtml(roleLabel(member.role))}</span>
        <small>${member.assignment_count} 个分配 · ${member.active ? "已启用" : "已停用"}</small>
      </div>
      <button class="button button--ghost button--small" data-edit-staff="${escapeHtml(member.email)}" type="button">编辑</button>
    </article>
  `).join("");
}

function editStaff(email) {
  const member = state.staff.find((item) => item.email === email);
  if (!member) return;
  elements.staffFormTitle.textContent = "编辑工作人员";
  elements.staffEmail.value = member.email;
  elements.staffEmail.disabled = true;
  elements.staffName.value = member.display_name;
  elements.staffRole.value = member.role;
  elements.staffActive.checked = member.active;
  elements.staffCancelButton.hidden = false;
  setStaffMessage("");
  elements.staffName.focus();
}

function resetStaffForm() {
  elements.staffForm.reset();
  elements.staffEmail.disabled = false;
  elements.staffRole.value = "interviewer";
  elements.staffActive.checked = true;
  elements.staffFormTitle.textContent = "添加工作人员";
  elements.staffCancelButton.hidden = true;
  setStaffMessage("");
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".tab").forEach((button) => button.classList.toggle("is-active", button.dataset.tab === tab));
  elements.candidatesTab.hidden = tab !== "candidates";
  elements.staffTab.hidden = tab !== "staff";
}

async function downloadCsv() {
  const applicationIds = Array.from(state.selectedCandidateIds);
  if (!applicationIds.length) return;

  state.exporting = true;
  updateExportSelection();
  try {
    const response = await adminApi("/api/admin/export", {
      method: "POST",
      responseType: "raw",
      body: { cycle: state.cycle, applicationIds },
    });
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `applications-${state.cycle.replace(/[^a-zA-Z0-9_-]/g, "_")}-selected-${applicationIds.length}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast(`已导出 ${applicationIds.length} 名候选人的 CSV`);
  } catch (error) {
    toast(errorMessage(error), "error");
  } finally {
    state.exporting = false;
    updateExportSelection();
  }
}

elements.emailForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = elements.emailInput.value.trim().toLowerCase();
  setButtonLoading(elements.sendCodeButton, true, "发送中...");
  setLoginMessage("");
  try {
    await adminApi("/api/admin/send-code", { method: "POST", auth: false, body: { email } });
    elements.codeForm.hidden = false;
    elements.codeInput.focus();
    setLoginMessage("如果该邮箱已在工作人员名单中，验证码已经发送。", "success");
  } catch (error) {
    setLoginMessage(errorMessage(error), "error");
  } finally {
    setButtonLoading(elements.sendCodeButton, false);
  }
});

elements.codeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = elements.emailInput.value.trim().toLowerCase();
  const token = elements.codeInput.value.trim();
  setButtonLoading(elements.verifyCodeButton, true, "验证中...");
  setLoginMessage("");
  try {
    const result = await adminApi("/api/admin/verify-code", {
      method: "POST",
      auth: false,
      body: { email, token },
    });
    state.accessToken = result.accessToken;
    state.profile = result.profile;
    localStorage.setItem(TOKEN_KEY, state.accessToken);
    setLoginMessage("");
    await loadData();
  } catch (error) {
    setLoginMessage(errorMessage(error), "error");
  } finally {
    setButtonLoading(elements.verifyCodeButton, false);
  }
});

elements.changeEmailButton.addEventListener("click", () => {
  elements.codeForm.hidden = true;
  elements.codeInput.value = "";
  setLoginMessage("");
  elements.emailInput.focus();
});

elements.logoutButton.addEventListener("click", () => {
  clearSession();
  showLogin();
  setLoginMessage("已退出后台。");
});

elements.refreshButton.addEventListener("click", async () => {
  try {
    await loadData({ showLoading: true });
    toast("数据已刷新");
  } catch (error) {
    if ([401, 403].includes(error.status)) {
      clearSession();
      showLogin();
    }
    toast(errorMessage(error), "error");
  }
});

elements.cycleApplyButton.addEventListener("click", async () => {
  const nextCycle = elements.cycleInput.value.trim();
  if (!nextCycle) return;
  state.cycle = nextCycle;
  state.selectedCandidateIds.clear();
  try {
    await loadData({ showLoading: true });
    toast(`已切换到 ${state.cycle}`);
  } catch (error) {
    toast(errorMessage(error), "error");
  }
});

[elements.searchInput, elements.trackFilter, elements.statusFilter, elements.assignmentFilter].forEach((element) => {
  element.addEventListener("input", renderCandidateTable);
  element.addEventListener("change", renderCandidateTable);
});

elements.selectAllCandidates.addEventListener("change", () => {
  const candidates = filteredCandidates();
  candidates.forEach((candidate) => {
    if (elements.selectAllCandidates.checked) state.selectedCandidateIds.add(candidate.id);
    else state.selectedCandidateIds.delete(candidate.id);
  });
  renderCandidateTable();
});

elements.clearSelectionButton.addEventListener("click", () => {
  state.selectedCandidateIds.clear();
  renderCandidateTable();
});

elements.tableBody.addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-select-candidate]");
  if (!checkbox) return;
  if (checkbox.checked) state.selectedCandidateIds.add(checkbox.dataset.selectCandidate);
  else state.selectedCandidateIds.delete(checkbox.dataset.selectCandidate);
  updateExportSelection();
});

elements.tableBody.addEventListener("click", (event) => {
  const button = event.target.closest("[data-open-candidate]");
  if (button) openDrawer(button.dataset.openCandidate);
});

document.querySelectorAll("[data-close-drawer]").forEach((button) => button.addEventListener("click", closeDrawer));

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && elements.drawer.classList.contains("is-open")) closeDrawer();
});

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => switchTab(button.dataset.tab));
});

elements.staffForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.submitter;
  setButtonLoading(button, true, "保存中...");
  setStaffMessage("");
  try {
    await adminApi("/api/admin/staff", {
      method: "POST",
      body: {
        email: elements.staffEmail.value.trim().toLowerCase(),
        displayName: elements.staffName.value.trim(),
        role: elements.staffRole.value,
        active: elements.staffActive.checked,
      },
    });
    toast("工作人员信息已保存");
    resetStaffForm();
    await loadData();
  } catch (error) {
    setStaffMessage(errorMessage(error), "error");
  } finally {
    setButtonLoading(button, false);
  }
});

elements.staffCancelButton.addEventListener("click", resetStaffForm);

elements.staffList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-edit-staff]");
  if (button) editStaff(button.dataset.editStaff);
});

elements.exportButton.addEventListener("click", downloadCsv);

async function boot() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) {
    showLogin();
    return;
  }

  state.accessToken = token;
  try {
    await loadData();
  } catch (error) {
    clearSession();
    showLogin();
    setLoginMessage(errorMessage(error), "error");
  }
}

boot();
