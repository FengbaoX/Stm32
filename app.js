const siteConfig = {
  labName: "大学生创新创业中心",
  season: "2026 招新季",
  applicationPeriodText: "2026 年 9 月 11 日—10 月 1 日",
  deadlineText: "2026 年 10 月 1 日 24:00",
  email: "recruit@example.com",
  groupUrl: "",
  groupText: "点击加入咨询群",
  location: "以群内通知为准",
  recruitmentCycle: "2026-autumn",
  // 在 Cloudflare Turnstile 创建站点后，把公开的 Site Key 填在这里。
  turnstileSiteKey: "",

  // Cloudflare Workers 使用 "/api/submit"；未配置时仅为浏览器本地演示。
  formEndpoint: "/api/submit",
};

const PHONE_PATTERN = /^1[3-9]\d{9}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const SENSITIVE_TEXT_PATTERNS = [
  /(?:\d[ -]?){16,19}/,
  /[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx]/,
  /(身份证|银行卡|信用卡|社保卡|医保卡|护照号|病历|诊断书|医疗记录|家庭住址|详细住址)/i,
];

const tracks = {
  embedded: {
    label: "电控组",
    description: "以主控、通信和执行器为核心，完成从底层外设到闭环系统的工程训练。",
    weeks: [
      { title: "开发环境与 C 基础", desc: "建立规范的代码、编译与调试工作流。", tasks: ["完成工具链与调试器配置", "掌握指针、结构体与模块化", "点亮首块开发板并提交日志"] },
      { title: "GPIO、中断与定时器", desc: "理解微控制器如何响应真实世界。", tasks: ["完成按键与状态机实验", "配置外部中断与消抖", "用定时器输出可控 PWM"] },
      { title: "串口与 CAN 通信", desc: "让不同模块之间可靠地交换数据。", tasks: ["解析一帧串口数据", "完成 CAN 收发实验", "设计带校验的通信协议"] },
      { title: "电机与编码器", desc: "建立执行器、反馈与安全边界意识。", tasks: ["读取编码器速度与角度", "驱动直流无刷电机", "完成堵转与限幅保护"] },
      { title: "PID 闭环控制", desc: "从开环到闭环，让系统稳定达到目标。", tasks: ["理解 P、I、D 的独立作用", "完成速度环参数整定", "输出参数调整与问题复盘"] },
      { title: "FreeRTOS 任务设计", desc: "用实时系统组织复杂机器人功能。", tasks: ["创建多任务与优先级", "使用队列传递传感器数据", "定位一次任务阻塞问题"] },
      { title: "整车联调", desc: "把分散模块整合为稳定运行的系统。", tasks: ["完成遥控控制链路", "联调底盘、云台与安全逻辑", "记录并修复三个系统问题"] },
      { title: "综合考核与答辩", desc: "用作品、数据和复盘证明你的成长。", tasks: ["完成规定动作与稳定性测试", "提交工程代码和接线图", "进行 5 分钟技术答辩"] },
    ],
  },
  mechanical: {
    label: "机械组",
    description: "负责机器人结构、机构、传动与装配，让机械方案在真实工况下可靠工作。",
    weeks: [
      { title: "CAD 与设计表达", desc: "建立规范建模习惯和工程表达能力。", tasks: ["完成零件草图与特征建模", "输出标准三视图", "建立可编辑的装配体"] },
      { title: "材料与机构入门", desc: "理解不同材料与机构形式的适用边界。", tasks: ["比较常用金属与工程塑料", "分析四连杆运动关系", "完成一个简易夹持机构"] },
      { title: "传动与减速设计", desc: "在速度、扭矩和空间之间做工程取舍。", tasks: ["计算齿轮传动比", "完成同步带布局", "校核电机输出需求"] },
      { title: "公差与装配", desc: "让图纸上的零件在现实里装得上、转得顺。", tasks: ["标注孔轴配合公差", "设计轴承定位方式", "输出装配顺序说明"] },
      { title: "强度与仿真", desc: "用工程分析验证关键结构，而非凭感觉加厚。", tasks: ["完成静力学仿真", "识别应力集中位置", "优化结构并对比结果"] },
      { title: "云台与执行机构", desc: "围绕运动性能设计完整机械子系统。", tasks: ["设计两轴云台布局", "校核关键机构受力", "制作机构运动简图"] },
      { title: "完整子系统设计", desc: "独立完成从需求到可制造图纸的闭环。", tasks: ["完成子系统三维装配", "输出加工件与标准件清单", "进行一次设计评审"] },
      { title: "样机装配与答辩", desc: "通过实物验证设计，并诚实记录偏差。", tasks: ["完成样机装配调试", "记录干涉与装配问题", "提交设计改进方案答辩"] },
    ],
  },
  hardware: {
    label: "硬件组",
    description: "负责电路原理图、PCB、电源、驱动与电子硬件调试，为机器人提供可靠硬件基础。",
    weeks: [
      { title: "电路基础与仪器使用", desc: "掌握电压、电流、电阻和基础测量方法。", tasks: ["理解基本电路定律", "正确使用万用表与电源", "完成基础测量记录"] },
      { title: "元器件与焊接", desc: "认识常用元器件并完成规范焊接。", tasks: ["识别常用电子元器件", "完成通孔与贴片焊接", "排查一处虚焊问题"] },
      { title: "原理图与 PCB 设计", desc: "把功能需求转化为可制造电路板。", tasks: ["完成最小系统原理图", "掌握布局与走线原则", "导出可打样 Gerber 文件"] },
      { title: "电源与保护电路", desc: "设计电压转换、滤波和基础保护。", tasks: ["计算电源功率余量", "完成降压与滤波方案", "加入过流和反接保护"] },
      { title: "电机驱动硬件", desc: "理解功率器件与电机驱动电路。", tasks: ["读懂半桥与全桥驱动", "完成驱动板原理图", "验证 PWM 驱动波形"] },
      { title: "传感器与接口", desc: "让传感器、主控和外部设备可靠连接。", tasks: ["设计常用接口电路", "处理电平与滤波问题", "完成传感器联调"] },
      { title: "PCB 上电与调试", desc: "从空板到稳定工作的完整硬件验证。", tasks: ["完成上电前检查清单", "分阶段上电并测量关键点", "定位并修复一个硬件问题"] },
      { title: "综合硬件与答辩", desc: "交付一块能够稳定工作的功能板。", tasks: ["完成功能板焊接调试", "整理原理图与物料清单", "进行 5 分钟硬件答辩"] },
    ],
  },
  vision: {
    label: "视觉组",
    description: "以 C++ 为主线，建立工程编程、OpenCV、相机标定和实时视觉项目能力。",
    weeks: [
      { title: "C++ 环境与基础语法", desc: "搭建 C++ 开发环境并掌握程序基本结构。", tasks: ["完成编译器与调试器配置", "掌握变量、循环、函数与数组", "独立编译并调试一个 C++ 程序"] },
      { title: "类、对象与 STL", desc: "使用面向对象和标准库组织工程代码。", tasks: ["完成类与对象的综合练习", "使用 vector、string 与 map", "掌握迭代器和常用算法"] },
      { title: "指针、引用与内存管理", desc: "理解 C++ 的核心内存模型和资源管理。", tasks: ["掌握指针与引用的区别", "实现 RAII 资源管理", "使用智能指针重构代码"] },
      { title: "C++ 工程化与 CMake", desc: "建立规范的多文件 C++ 工程和构建流程。", tasks: ["拆分头文件与源文件", "使用 CMake 构建多目标工程", "使用 Git 管理版本和排查编译问题"] },
      { title: "OpenCV C++ 图像基础", desc: "使用 C++ 完成图像读取、显示和基础处理。", tasks: ["理解 cv::Mat 内存布局", "完成图像读取、显示与 ROI", "实现颜色空间转换与像素操作"] },
      { title: "OpenCV C++ 图像处理", desc: "掌握滤波、阈值、轮廓和特征提取。", tasks: ["实现滤波与边缘检测", "完成阈值分割和轮廓筛选", "拟合目标中心与角度"] },
      { title: "相机标定与坐标变换", desc: "建立像素坐标到机器人坐标系的转换。", tasks: ["完成相机内参标定", "理解针孔相机与畸变模型", "使用 solvePnP 完成坐标变换"] },
      { title: "C++ 实时视觉项目", desc: "综合工程、视觉和通信能力完成实时 Demo。", tasks: ["实现视频流目标识别与跟踪", "完成多线程与性能优化", "与电控完成串口协议联调"] },
    ],
  },  promotion: {
    label: "宣传组",
    description: "宣传组是非技术组，负责品牌宣传、内容运营、视觉设计与赞助外联。",
    weeks: [
      { title: "团队认知与项目协作", desc: "了解中心结构、工作方式与跨组协作规则。", tasks: ["绘制组织与工作关系图", "掌握常用协同工具", "完成一次跨组沟通"] },
      { title: "用户与需求分析", desc: "先理解对象，再决定要做什么内容。", tasks: ["访谈三位目标同学", "整理需求优先级", "输出一页受众画像"] },
      { title: "内容策划", desc: "围绕目标组织信息与叙事节奏。", tasks: ["完成招新内容排期", "撰写一篇中心报道", "设计三组标题和封面"] },
      { title: "视觉设计基础", desc: "建立一致、清楚且有辨识度的视觉表达。", tasks: ["整理品牌色彩与字体规范", "完成一张活动海报", "输出一套社媒模板"] },
      { title: "数据与复盘", desc: "用数据判断内容效果，而不是只凭感觉。", tasks: ["搭建核心指标看板", "分析一次内容数据", "提出下一轮优化假设"] },
      { title: "品牌与赞助方案", desc: "把团队价值转化为主办方和赞助方听得懂的语言。", tasks: ["梳理中心核心资产", "制作赞助权益方案", "完成一次模拟提案"] },
      { title: "活动策划与执行", desc: "从方案到现场，控制流程、风险与体验。", tasks: ["输出活动执行手册", "建立物料和人员清单", "完成一次全流程彩排"] },
      { title: "宣传项目与答辩", desc: "独立策划并交付一个完整传播项目。", tasks: ["上线一组传播内容", "汇总曝光与转化数据", "提交项目复盘并答辩"] },
    ],
  },};

const STORAGE_KEY = "lab-training-progress-v1";
const APPLICATION_KEY = "lab-demo-applications-v1";
const progress = loadProgress();
let activeTrack = "mechanical";
let emailOtpEnabled = false;
let resetEmailVerification = () => {};
let turnstileWidgetId = null;
let turnstileRequired = true;

function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // The site remains usable when storage is unavailable.
  }
}

function applyConfig() {
  document.querySelectorAll("[data-config]").forEach((element) => {
    const key = element.dataset.config;
    if (siteConfig[key] !== undefined) element.textContent = siteConfig[key];
  });

  document.querySelectorAll('[data-config-link="email"]').forEach((link) => {
    link.href = `mailto:${siteConfig.email}`;
  });

  document.querySelectorAll('[data-config-link="groupUrl"]').forEach((link) => {
    link.href = siteConfig.groupUrl || "#register";
    if (!siteConfig.groupUrl) link.removeAttribute("target");
  });

  const formNote = document.getElementById("form-note");
  if (formNote && siteConfig.formEndpoint) {
    formNote.textContent = "提交后会通过安全接口发送报名信息，请留意后续通知。";
  }

  document.title = `${siteConfig.labName}｜招新与培训`;
}

function setupNavigation() {
  const header = document.getElementById("site-header");
  const nav = document.getElementById("site-nav");
  const toggle = document.querySelector(".nav-toggle");

  const closeNav = () => {
    nav.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
    document.body.classList.remove("nav-open");
  };

  toggle.addEventListener("click", () => {
    const isOpen = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!isOpen));
    nav.classList.toggle("is-open", !isOpen);
    document.body.classList.toggle("nav-open", !isOpen);
  });

  nav.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeNav));

  const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 900) closeNav();
  });
}

function setupReveal() {
  const elements = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) {
    elements.forEach((element) => element.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -40px" },
  );

  elements.forEach((element, index) => {
    element.style.transitionDelay = `${Math.min(index % 4, 3) * 55}ms`;
    observer.observe(element);
  });
}

function setupActiveSection() {
  const sections = [...document.querySelectorAll("main section[id]")];
  const links = [...document.querySelectorAll(".site-nav a[href^='#']")];

  if (!("IntersectionObserver" in window)) return;

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;

      links.forEach((link) => {
        link.classList.toggle("is-active", link.getAttribute("href") === `#${visible.target.id}`);
      });
    },
    { rootMargin: "-38% 0px -54%", threshold: [0, 0.15, 0.35] },
  );

  sections.forEach((section) => observer.observe(section));
}

function renderTrack() {
  const panel = document.getElementById("week-panel");
  const current = tracks[activeTrack];
  const completed = new Set(progress[activeTrack] || []);

  document.querySelectorAll(".track-tabs [role='tab']").forEach((tab) => {
    const selected = tab.dataset.track === activeTrack;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });

  panel.innerHTML = current.weeks
    .map((week, weekIndex) => {
      const checkedCount = week.tasks.filter((_, taskIndex) => completed.has(taskId(activeTrack, weekIndex, taskIndex))).length;
      const isComplete = checkedCount === week.tasks.length;

      return `
        <article class="week-card${isComplete ? " is-complete" : ""}">
          <div class="week-card__head">
            <span>WEEK ${String(weekIndex + 1).padStart(2, "0")}</span>
            <span>${checkedCount}/${week.tasks.length} DONE</span>
          </div>
          <h3>${week.title}</h3>
          <p>${week.desc}</p>
          <ul class="task-list">
            ${week.tasks
              .map((task, taskIndex) => {
                const id = taskId(activeTrack, weekIndex, taskIndex);
                return `
                  <li>
                    <label>
                      <input type="checkbox" data-task-id="${id}" ${completed.has(id) ? "checked" : ""} />
                      <span>${task}</span>
                    </label>
                  </li>`;
              })
              .join("")}
          </ul>
        </article>`;
    })
    .join("");

  panel.querySelectorAll("input[type='checkbox']").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      const values = new Set(progress[activeTrack] || []);
      if (checkbox.checked) values.add(checkbox.dataset.taskId);
      else values.delete(checkbox.dataset.taskId);
      progress[activeTrack] = [...values];
      saveProgress();

      const card = checkbox.closest(".week-card");
      const allTasks = card.querySelectorAll("input[type='checkbox']");
      const checkedTasks = card.querySelectorAll("input[type='checkbox']:checked");
      card.classList.toggle("is-complete", checkedTasks.length === allTasks.length);
      card.querySelector(".week-card__head span:last-child").textContent = `${checkedTasks.length}/${allTasks.length} DONE`;
      updateProgress();
    });
  });

  updateProgress();
}

function taskId(track, weekIndex, taskIndex) {
  return `${track}-w${weekIndex + 1}-t${taskIndex + 1}`;
}

function updateProgress() {
  const total = tracks[activeTrack].weeks.reduce((sum, week) => sum + week.tasks.length, 0);
  const completed = new Set(progress[activeTrack] || []).size;
  const percent = total ? Math.round((completed / total) * 100) : 0;

  document.getElementById("overall-ring").style.setProperty("--progress", percent);
  document.getElementById("overall-percent").textContent = `${percent}%`;
  document.getElementById("overall-label").textContent = tracks[activeTrack].label;
  document.getElementById("overall-count").textContent = `${completed} / ${total} 项任务已完成`;
}

function setupTabs() {
  const tabs = [...document.querySelectorAll(".track-tabs [role='tab']")];

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      activeTrack = tab.dataset.track;
      renderTrack();
    });

    tab.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const offset = event.key === "ArrowRight" ? 1 : -1;
      const nextIndex = (tabs.indexOf(tab) + offset + tabs.length) % tabs.length;
      tabs[nextIndex].focus();
      tabs[nextIndex].click();
    });
  });

  document.querySelectorAll("[data-track-link]").forEach((link) => {
    link.addEventListener("click", () => {
      activeTrack = link.dataset.trackLink;
      renderTrack();
    });
  });

  document.getElementById("reset-progress").addEventListener("click", () => {
    if (!progress[activeTrack]?.length) return;
    if (!window.confirm(`确定清空“${tracks[activeTrack].label}”的训练进度吗？`)) return;
    progress[activeTrack] = [];
    saveProgress();
    renderTrack();
  });
}

function validateForm(form) {
  let firstInvalid = null;

  form.querySelectorAll(".field").forEach((field) => field.classList.remove("is-invalid"));
  form.querySelector(".consent-error").style.display = "none";
  form.querySelector(".accuracy-error").style.display = "none";
  form.querySelector(".cross-border-error").style.display = "none";

  const phone = form.elements.phone;
  const email = form.elements.email;
  const track = form.elements.track;
  const secondTrack = form.elements.second_track;
  const motivation = form.elements.message;
  phone.setCustomValidity(PHONE_PATTERN.test(phone.value.trim()) ? "" : "请输入有效的 11 位手机号");
  email.setCustomValidity(EMAIL_PATTERN.test(email.value.trim()) ? "" : "请输入格式正确的邮箱地址");
  secondTrack.setCustomValidity(secondTrack.value && secondTrack.value === track.value ? "第二志愿不能与第一志愿相同" : "");
  motivation.setCustomValidity(
    SENSITIVE_TEXT_PATTERNS.some((pattern) => pattern.test(motivation.value)) ? "请勿填写身份证号、银行卡号或医疗健康信息" : "",
  );

  form.querySelectorAll("[required]").forEach((input) => {
    const valid = input.checkValidity();
    if (!valid) {
      const field = input.closest(".field");
      if (field) field.classList.add("is-invalid");
      if (!firstInvalid) firstInvalid = input;
    }
  });

  if (SENSITIVE_TEXT_PATTERNS.some((pattern) => pattern.test(motivation.value))) {
    motivation.closest(".field")?.classList.add("is-invalid");
    if (!firstInvalid) firstInvalid = motivation;
  }

  if (secondTrack.value && secondTrack.value === track.value) {
    secondTrack.closest(".field")?.classList.add("is-invalid");
    if (!firstInvalid) firstInvalid = secondTrack;
  }

  if (emailOtpEnabled && !form.elements.emailVerificationToken.value) {
    const verificationField = document.getElementById("email-verification-field");
    verificationField.classList.add("is-invalid");
    setEmailCodeStatus("请先获取并验证邮箱验证码。", "error");
    if (!firstInvalid) firstInvalid = form.elements.emailCode;
  }

  const confirmAccuracy = form.elements.confirmAccuracy;
  if (!confirmAccuracy.checked) {
    form.querySelector(".accuracy-error").style.display = "block";
    if (!firstInvalid) firstInvalid = confirmAccuracy;
  }

  const crossBorderConsent = form.elements.crossBorderConsent;
  if (!crossBorderConsent.checked) {
    form.querySelector(".cross-border-error").style.display = "block";
    if (!firstInvalid) firstInvalid = crossBorderConsent;
  }

  const consent = form.elements.consent;
  if (!consent.checked) {
    form.querySelector(".consent-error").style.display = "block";
    if (!firstInvalid) firstInvalid = consent;
  }

  if (firstInvalid) {
    firstInvalid.focus({ preventScroll: true });
    firstInvalid.closest("label, .field")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return !firstInvalid;
}

async function setupSecurityFeatures() {
  let health = {};
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    if (response.ok) health = await response.json();
  } catch {
    // Local file previews do not provide the Worker health endpoint.
  }

  turnstileRequired = health.turnstileRequired !== false;
  setupTurnstile(siteConfig.turnstileSiteKey || health.turnstileSiteKey || "");
  setupEmailOtp(Boolean(health.emailOtpConfigured));
}

function setupTurnstile(siteKey) {
  const field = document.getElementById("turnstile-field");
  const widget = document.getElementById("turnstile-widget");
  if (!field || !widget || !siteKey || document.querySelector("script[data-turnstile]")) return;

  window.onTurnstileSuccess = () => {
    if (emailOtpEnabled && !document.querySelector('input[name="emailVerificationToken"]')?.value) {
      setEmailCodeStatus("人机验证已完成。", "success");
    }
  };
  window.onTurnstileExpired = () => {
    if (emailOtpEnabled) setEmailCodeStatus("人机验证已过期，正在自动刷新。", "error");
    resetTurnstile();
  };
  window.onTurnstileError = () => {
    if (!turnstileRequired && emailOtpEnabled) {
      field.hidden = true;
      setEmailCodeStatus("人机验证暂时不可用，可继续使用邮箱验证码。");
      return;
    }
    if (emailOtpEnabled) setEmailCodeStatus("人机验证暂时不可用，请稍后重试。", "error");
  };

  field.hidden = false;
  widget.dataset.sitekey = siteKey;

  let loadTimer;
  const markUnavailable = () => {
    if (turnstileRequired || !emailOtpEnabled) return;
    field.hidden = true;
    setEmailCodeStatus("人机验证暂时不可用，可继续使用邮箱验证码。");
  };

  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.async = true;
  script.defer = true;
  script.dataset.turnstile = "true";
  script.onload = () => {
    if (loadTimer) clearTimeout(loadTimer);
    turnstileWidgetId = window.turnstile.render(widget, {
      sitekey: siteKey,
      theme: "dark",
      action: "recruitment-submit",
      callback: window.onTurnstileSuccess,
      "expired-callback": window.onTurnstileExpired,
      "error-callback": window.onTurnstileError,
      "refresh-expired": "auto",
      retry: "auto",
      "retry-interval": 2000,
    });
  };
  script.onerror = () => {
    if (loadTimer) clearTimeout(loadTimer);
    markUnavailable();
    if (turnstileRequired && emailOtpEnabled) {
      setEmailCodeStatus("人机验证加载失败，请刷新页面重试。", "error");
    }
  };
  document.head.appendChild(script);
  loadTimer = setTimeout(markUnavailable, 10000);
}

function resetTurnstile() {
  if (turnstileWidgetId !== null && window.turnstile) {
    window.turnstile.reset(turnstileWidgetId);
  }
}

function setEmailCodeStatus(message, type = "") {
  const status = document.getElementById("email-code-status");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("is-success", type === "success");
  status.classList.toggle("is-error", type === "error");
}

function setupEmailOtp(enabled) {
  emailOtpEnabled = enabled;
  if (!enabled) return;

  const form = document.getElementById("application-form");
  const field = document.getElementById("email-verification-field");
  const emailInput = form.elements.email;
  const codeInput = form.elements.emailCode;
  const tokenInput = form.elements.emailVerificationToken;
  const statusCard = document.getElementById("application-status-card");
  const statusValue = document.getElementById("application-status-value");
  const statusNote = document.getElementById("application-status-note");
  const sendButton = document.getElementById("send-email-code");
  const verifyButton = document.getElementById("verify-email-code");
  let countdownTimer;
  let countdown = 0;

  field.hidden = false;

  const resetVerification = () => {
    clearInterval(countdownTimer);
    tokenInput.value = "";
    codeInput.disabled = false;
    sendButton.disabled = false;
    verifyButton.disabled = false;
    verifyButton.textContent = "验证邮箱";
    field.classList.remove("is-invalid");
    statusCard.hidden = true;
    setEmailCodeStatus("请先获取并验证邮箱验证码。");
  };
  resetEmailVerification = resetVerification;
  emailInput.addEventListener("input", resetVerification);
  codeInput.addEventListener("input", () => setEmailCodeStatus("请输入收到的验证码。"));

  function startCountdown() {
    clearInterval(countdownTimer);
    countdown = 60;
    sendButton.disabled = true;
    sendButton.textContent = `${countdown} 秒后重发`;
    countdownTimer = setInterval(() => {
      countdown -= 1;
      if (countdown <= 0) {
        clearInterval(countdownTimer);
        sendButton.disabled = false;
        sendButton.textContent = "重新获取";
        return;
      }
      sendButton.textContent = `${countdown} 秒后重发`;
    }, 1000);
  }

  sendButton.addEventListener("click", async () => {
    const email = emailInput.value.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
      setEmailCodeStatus("请先填写格式正确的邮箱。", "error");
      emailInput.focus();
      return;
    }

    const turnstileToken = String(new FormData(form).get("cf-turnstile-response") || "");
    if (turnstileRequired && !document.getElementById("turnstile-field").hidden && !turnstileToken) {
      setEmailCodeStatus("请先完成人机验证。", "error");
      return;
    }

    sendButton.disabled = true;
    sendButton.textContent = "发送中...";
    try {
      const response = await fetch("/api/send-email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email, turnstileToken }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const messageMap = {
          email_rate_limited: "发送过于频繁，请等待 60 秒后重试。",
          captcha_failed: "人机验证失败，请重新验证。",
          email_signup_disabled: "Supabase 当前不允许新用户注册，请开启邮箱注册。",
          email_request_rejected: "Supabase 拒绝了验证码请求，请检查邮箱登录配置。",
          email_smtp_error: "Supabase 邮件发送失败，请检查 SMTP 配置。",
          email_otp_disabled: "邮箱验证码功能尚未启用。",
          supabase_not_configured: "Supabase 地址或密钥未配置。",
        };
        const message = messageMap[result.error] || "验证码发送失败，请稍后重试。";
        setEmailCodeStatus(`${message}（${result.error || "unknown"}）`, "error");
        resetTurnstile();
        sendButton.disabled = false;
        sendButton.textContent = "重新获取";
        return;
      }
      setEmailCodeStatus(`验证码已发送到 ${email}。`, "success");
      resetTurnstile();
      startCountdown();
    } catch (error) {
      console.error(error);
      setEmailCodeStatus("验证码发送失败，请检查网络后重试。", "error");
      resetTurnstile();
      sendButton.disabled = false;
      sendButton.textContent = "重新获取";
    }
  });

  verifyButton.addEventListener("click", async () => {
    const email = emailInput.value.trim().toLowerCase();
    const token = codeInput.value.trim();
    if (!EMAIL_PATTERN.test(email)) {
      setEmailCodeStatus("邮箱格式不正确。", "error");
      return;
    }
    if (!/^\d{6,10}$/.test(token)) {
      setEmailCodeStatus("请输入收到的验证码。", "error");
      return;
    }

    verifyButton.disabled = true;
    verifyButton.textContent = "验证中...";
    try {
      const response = await fetch("/api/verify-email-code", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email, token }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.accessToken) {
        setEmailCodeStatus("验证码错误或已过期，请重新获取。", "error");
        verifyButton.disabled = false;
        verifyButton.textContent = "验证邮箱";
        return;
      }

      tokenInput.value = result.accessToken;
      codeInput.disabled = true;
      sendButton.disabled = true;
      verifyButton.disabled = true;
      verifyButton.textContent = "已验证";
      field.classList.remove("is-invalid");

      if (result.application) {
        const saved = result.application;
        statusValue.textContent = saved.status || "已提交";
        statusNote.textContent = "状态由中心审核更新；修改报名信息不会改变审核状态。";
        statusCard.hidden = false;
        form.elements.name.value = saved.name || "";
        form.elements.phone.value = saved.phone || "";
        form.elements.grade.value = saved.grade || "";
        form.elements.track.value = saved.track || "";
        form.elements.second_track.value = saved.second_track || "";
        form.elements.message.value = saved.message || "";
        const adjustmentInput = form.querySelector(`input[name="accept_adjustment"][value="${saved.accept_adjustment ? "true" : "false"}"]`);
        if (adjustmentInput) adjustmentInput.checked = true;
        const hoursInput = form.querySelector(`input[name="hours"][value="${CSS.escape(saved.hours || "")}"]`);
        if (hoursInput) hoursInput.checked = true;
        setEmailCodeStatus("邮箱验证成功，已载入原报名内容，修改后重新提交即可。", "success");
      } else {
        statusValue.textContent = "尚未提交";
        statusNote.textContent = "当前邮箱没有找到本届报名记录，请填写并提交报名表。";
        statusCard.hidden = false;
        setEmailCodeStatus("邮箱验证成功，可以提交报名。", "success");
      }
    } catch (error) {
      console.error(error);
      setEmailCodeStatus("验证服务暂时不可用，请稍后重试。", "error");
      verifyButton.disabled = false;
      verifyButton.textContent = "验证邮箱";
    }
  });
}

function setupForm() {
  const form = document.getElementById("application-form");
  const toast = document.getElementById("toast");
  const submitButton = form.querySelector("button[type='submit']");
  const submitLabel = submitButton.querySelector(".submit-label");

  form.addEventListener("input", (event) => {
    const field = event.target.closest(".field");
    if (field) field.classList.remove("is-invalid");
    event.target.setCustomValidity?.("");
    if (event.target.name === "consent") form.querySelector(".consent-error").style.display = "none";
    if (event.target.name === "crossBorderConsent") form.querySelector(".cross-border-error").style.display = "none";
    if (event.target.name === "confirmAccuracy") form.querySelector(".accuracy-error").style.display = "none";
  });

  form.addEventListener("change", (event) => {
    const field = event.target.closest(".field");
    if (field) field.classList.remove("is-invalid");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!validateForm(form)) return;

    const data = Object.fromEntries(new FormData(form).entries());
    data.privacyConsent = data.consent === "on";
    data.crossBorderConsent = data.crossBorderConsent === "on";
    delete data.consent;
    delete data.confirmAccuracy;
    data.name = data.name.trim();
    data.phone = data.phone.replace(/[\s-]/g, "");
    data.email = data.email.trim().toLowerCase();
    data.message = data.message.trim();
    data.second_track = data.second_track.trim();
    data.accept_adjustment = data.accept_adjustment === "true";
    data.turnstileToken = data["cf-turnstile-response"] || "";
    delete data["cf-turnstile-response"];
    data.cycle = siteConfig.recruitmentCycle;
    data.source = window.location.href;
    data.submittedAt = new Date().toISOString();

    submitButton.disabled = true;
    submitLabel.textContent = "正在提交...";

    try {
      if (siteConfig.formEndpoint) {
        const response = await fetch(siteConfig.formEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(data),
        });
        if (response.status === 409) {
          showToast("请勿重复报名", "同一招新周期内，该手机号或邮箱已经提交过报名信息。", "error");
          return;
        }
        if (response.status === 400) {
          let errorPayload = {};
          try {
            errorPayload = await response.json();
          } catch {
            // Keep the generic message when the response is not JSON.
          }
          if (errorPayload.error === "captcha_required" || errorPayload.error === "captcha_failed") {
            showToast("人机验证失败", "请完成验证码后重新提交。", "error");
          } else if (errorPayload.error === "invalid_second_track") {
            showToast("第二志愿有误", "第二志愿不能与第一志愿相同。", "error");
          } else if (errorPayload.error === "invalid_adjustment") {
            showToast("请选择服从调剂", "请选择服从调剂或不服从调剂。", "error");
          } else if (errorPayload.error === "sensitive_information_detected") {
            showToast("请勿填写敏感信息", "请删除身份证号、银行卡号、医疗健康等敏感信息后重新提交。", "error");
          } else if (errorPayload.error === "privacy_consent_required") {
            showToast("请同意隐私政策", "请阅读并同意隐私政策后重新提交。", "error");
          } else if (errorPayload.error === "cross_border_consent_required") {
            showToast("请单独同意跨境传输", "请勾选跨境数据传输同意项后重新提交。", "error");
          } else {
            showToast("信息未通过校验", "请检查手机号、邮箱和报名方向后重新提交。", "error");
          }
          return;
        }
        if (response.status === 401) {
          showToast("邮箱尚未验证", "请重新获取并验证邮箱验证码后提交。", "error");
          resetEmailVerification();
          return;
        }
        if (response.status === 404) {
          showToast("报名接口未部署", "Cloudflare Worker 可能尚未部署最新版本，请稍后重试。", "error");
          return;
        }
        if (response.status >= 500) {
          showToast("服务器配置异常", "数据库连接或环境变量可能尚未配置，请稍后重试。", "error");
          return;
        }
        if (!response.ok) throw new Error(`Submission failed: ${response.status}`);
        const result = await response.json().catch(() => ({}));
        if (result.action === "updated") {
          showToast("报名信息已更新", "原报名记录已经更新，不会新增重复记录。", "success");
        } else {
          showToast("报名申请已提交", "我们会通过邮件或短信发送后续安排，请保持联系方式畅通。", "success");
        }
      } else {
        const saved = JSON.parse(localStorage.getItem(APPLICATION_KEY) || "[]");
        const duplicate = saved.some(
          (entry) => entry.cycle === data.cycle && (entry.phone === data.phone || entry.email === data.email),
        );
        if (duplicate) {
          showToast("请勿重复报名", "当前浏览器中已经存在相同手机号或邮箱的报名记录。", "error");
          return;
        }
        saved.push(data);
        localStorage.setItem(APPLICATION_KEY, JSON.stringify(saved));
        showToast("报名信息已暂存", "演示模式已保存到当前浏览器；正式上线前请配置表单提交接口。", "success");
      }
      form.reset();
      resetEmailVerification();
    } catch (error) {
      console.error(error);
      showToast("提交失败", "请检查网络后重试，或直接通过邮件联系我们。", "error");
    } finally {
      submitButton.disabled = false;
      submitLabel.textContent = "提交报名申请";
      resetTurnstile();
    }
  });

  toast.querySelector("button").addEventListener("click", () => toast.classList.remove("is-visible"));

  let toastTimer;
  function showToast(title, message, type) {
    clearTimeout(toastTimer);
    toast.querySelector("strong").textContent = title;
    toast.querySelector("p").textContent = message;
    toast.querySelector(".toast__icon").textContent = type === "error" ? "!" : "✓";
    toast.classList.toggle("is-error", type === "error");
    toast.classList.add("is-visible");
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 6500);
  }
}

function setupFaq() {
  const details = [...document.querySelectorAll(".faq-list details")];
  details.forEach((item) => {
    item.addEventListener("toggle", () => {
      if (!item.open) return;
      details.forEach((other) => {
        if (other !== item) other.open = false;
      });
    });
  });
}

applyConfig();
setupNavigation();
setupReveal();
setupActiveSection();
setupTabs();
renderTrack();
setupSecurityFeatures();
setupForm();
setupFaq();
document.getElementById("current-year").textContent = String(new Date().getFullYear());
