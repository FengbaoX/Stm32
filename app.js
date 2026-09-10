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

  // Cloudflare Pages 可填写 "/api/submit"；未配置时仅为浏览器本地演示。
  formEndpoint: "/api/submit",
};

const PHONE_PATTERN = /^1[3-9]\d{9}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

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
    label: "机械硬件组",
    description: "负责结构设计、加工装配、PCB 与基础电子硬件，让设计在实物中可靠落地。",
    weeks: [
      { title: "CAD 与设计表达", desc: "建立规范建模习惯和工程表达能力。", tasks: ["完成零件草图与特征建模", "输出标准三视图", "建立可编辑的装配体"] },
      { title: "材料与机构入门", desc: "理解不同材料与机构形式的适用边界。", tasks: ["比较常用金属与工程塑料", "分析四连杆运动关系", "完成一个简易夹持机构"] },
      { title: "驱动与电源硬件", desc: "认识电机驱动、电源和基础电路设计。", tasks: ["读懂电机驱动原理图", "完成电源需求与线径计算", "绘制一块最小系统板"] },
      { title: "公差与装配", desc: "让图纸上的零件在现实里装得上、转得顺。", tasks: ["标注孔轴配合公差", "设计轴承定位方式", "输出装配顺序说明"] },
      { title: "强度与仿真", desc: "用工程分析验证关键结构，而非凭感觉加厚。", tasks: ["完成静力学仿真", "识别应力集中位置", "优化结构并对比结果"] },
      { title: "云台与执行机构", desc: "围绕运动性能设计完整子系统。", tasks: ["设计两轴云台布局", "校核关键机构受力", "制作机构运动简图"] },
      { title: "完整子系统设计", desc: "独立完成从需求到可制造图纸的闭环。", tasks: ["完成子系统三维装配", "输出加工件与标准件清单", "进行一次设计评审"] },
      { title: "样机装配与答辩", desc: "通过实物验证设计，并诚实记录偏差。", tasks: ["完成样机装配调试", "记录干涉与装配问题", "提交设计改进方案答辩"] },
    ],
  },
  vision: {
    label: "视觉组",
    description: "建立数据处理、图像感知和系统部署能力，完成一个可运行的目标识别 Demo。",
    weeks: [
      { title: "Python 与 NumPy", desc: "掌握数据处理和科学计算的基本工具。", tasks: ["完成 Python 环境配置", "熟练使用数组切片与广播", "实现图像像素级操作"] },
      { title: "图像处理基础", desc: "理解颜色、滤波、边缘和形态学运算。", tasks: ["完成颜色空间转换", "实现滤波与边缘检测", "分析不同光照下的阈值"] },
      { title: "OpenCV 实战", desc: "从图像中提取真正有用的信息。", tasks: ["完成轮廓检测与筛选", "拟合目标中心与角度", "搭建实时视频处理管线"] },
      { title: "相机模型与标定", desc: "建立像素坐标到物理空间的联系。", tasks: ["理解针孔相机模型", "完成相机内参标定", "评估畸变校正效果"] },
      { title: "目标检测入门", desc: "训练并部署一个轻量视觉模型。", tasks: ["整理标注数据集", "训练 YOLO 基线模型", "评估精度与推理速度"] },
      { title: "ROS 2 与系统通信", desc: "让算法成为机器人系统中的可靠节点。", tasks: ["创建发布与订阅节点", "同步图像与传感器时间戳", "录制并回放调试数据"] },
      { title: "自瞄 Demo 联调", desc: "综合坐标变换、预测和串口通信完成闭环。", tasks: ["完成目标坐标变换", "实现运动目标预测", "与主控完成协议联调"] },
      { title: "性能测试与答辩", desc: "用可复现数据说明算法表现。", tasks: ["统计帧率、延迟与准确率", "完成典型场景压力测试", "提交技术报告与答辩"] },
    ],
  },
  promotion: {
    label: "宣运组",
    description: "负责品牌宣传、内容运营、视觉设计和赞助外联，让中心成果被看见、被理解。",
    weeks: [
      { title: "项目拆解与协作", desc: "把模糊目标变为可执行、可追踪的计划。", tasks: ["建立项目任务树", "明确负责人和验收标准", "完成一份周会纪要"] },
      { title: "用户与需求分析", desc: "先理解对象，再决定要做什么内容。", tasks: ["访谈三位目标同学", "整理需求优先级", "输出一页受众画像"] },
      { title: "内容策划", desc: "围绕目标组织信息与叙事节奏。", tasks: ["完成招新内容排期", "撰写一篇中心报道", "设计三组标题和封面"] },
      { title: "视觉设计基础", desc: "建立一致、清楚且有辨识度的视觉表达。", tasks: ["整理品牌色彩与字体规范", "完成一张活动海报", "输出一套社媒模板"] },
      { title: "数据与复盘", desc: "用数据判断内容效果，而不是只凭感觉。", tasks: ["搭建核心指标看板", "分析一次内容数据", "提出下一轮优化假设"] },
      { title: "品牌与赞助方案", desc: "把团队价值转化为主办方和赞助方听得懂的语言。", tasks: ["梳理中心核心资产", "制作赞助权益方案", "完成一次模拟提案"] },
      { title: "活动策划与执行", desc: "从方案到现场，控制流程、风险与体验。", tasks: ["输出活动执行手册", "建立物料和人员清单", "完成一次全流程彩排"] },
      { title: "宣传项目与答辩", desc: "独立策划并交付一个完整传播项目。", tasks: ["上线一组传播内容", "汇总曝光与转化数据", "提交项目复盘并答辩"] },
    ],
  },
  support: {
    label: "非技术组",
    description: "负责队伍事务、项目协同、财务物资和赛务支持，保障团队稳定高效运转。",
    weeks: [
      { title: "团队认知与协作", desc: "了解中心组织结构、工作方式和协作规则。", tasks: ["绘制组织与工作关系图", "掌握常用协同工具", "完成一次跨组沟通"] },
      { title: "项目计划与跟进", desc: "把长期目标拆成可执行、可追踪的任务。", tasks: ["编写一份项目排期", "建立任务与风险清单", "主持一次项目例会"] },
      { title: "财务与采购", desc: "建立规范、透明、可追溯的财务管理意识。", tasks: ["整理一份采购流程", "完成预算与报价对比", "制作报销材料清单"] },
      { title: "物资与资产管理", desc: "让工具、备件和固定资产随时可查、可用。", tasks: ["建立物资台账", "完成工具借还流程", "设计库存预警规则"] },
      { title: "活动组织与保障", desc: "统筹人员、场地、物料和现场节奏。", tasks: ["输出活动执行表", "完成人员分工与彩排", "记录现场问题和改进项"] },
      { title: "赛务与后勤支持", desc: "围绕赛事节点做好报名、行程与后勤保障。", tasks: ["整理赛事时间节点", "完成出行与住宿预案", "建立应急联络表"] },
      { title: "制度与知识沉淀", desc: "把经验变成下一届可以复用的资料。", tasks: ["整理一套中心制度", "维护培训资料索引", "完成一次流程优化"] },
      { title: "综合考核与答辩", desc: "通过真实任务证明统筹与执行能力。", tasks: ["完成一个完整支持项目", "提交过程记录与复盘", "进行 5 分钟述职答辩"] },
    ],
  },
};

const STORAGE_KEY = "lab-training-progress-v1";
const APPLICATION_KEY = "lab-demo-applications-v1";
const progress = loadProgress();
let activeTrack = "embedded";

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

  const phone = form.elements.phone;
  const email = form.elements.email;
  phone.setCustomValidity(PHONE_PATTERN.test(phone.value.trim()) ? "" : "请输入有效的 11 位手机号");
  email.setCustomValidity(EMAIL_PATTERN.test(email.value.trim()) ? "" : "请输入格式正确的邮箱地址");

  form.querySelectorAll("[required]").forEach((input) => {
    const valid = input.checkValidity();
    if (!valid) {
      const field = input.closest(".field");
      if (field) field.classList.add("is-invalid");
      if (!firstInvalid) firstInvalid = input;
    }
  });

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
  });

  form.addEventListener("change", (event) => {
    const field = event.target.closest(".field");
    if (field) field.classList.remove("is-invalid");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!validateForm(form)) return;

    const data = Object.fromEntries(new FormData(form).entries());
    delete data.consent;
    data.name = data.name.trim();
    data.phone = data.phone.replace(/[\s-]/g, "");
    data.email = data.email.trim().toLowerCase();
    data.message = data.message.trim();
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
          showToast("信息未通过校验", "请检查手机号、邮箱和报名方向后重新提交。", "error");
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
        showToast("报名申请已提交", "我们会通过邮件或短信发送后续安排，请保持联系方式畅通。", "success");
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
    } catch (error) {
      console.error(error);
      showToast("提交失败", "请检查网络后重试，或直接通过邮件联系我们。", "error");
    } finally {
      submitButton.disabled = false;
      submitLabel.textContent = "提交报名申请";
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
setupForm();
setupFaq();
document.getElementById("current-year").textContent = String(new Date().getFullYear());
