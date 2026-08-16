# Change Log

All notable changes to the "openocd-live-watch" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

### 波形刷新速度可调
- 新增设置项 `openocdLiveWatch.rtt.waveformRefreshMs`（默认 100ms，范围 16~1000ms），控制扩展端向 WebView 推送波形数据的间隔，越小显示越流畅（受实际数据到达率限制）。
- 波形窗口工具栏新增「刷新」下拉框（16/33/50/100/200/500ms），可实时切换推送间隔，无需重载窗口。


### 普通文本（Telnet）模式修复
- 支持 64 位变量：`uint64_t`/`int64_t`/`long long`/`double` 现在能正确读取（跨两个 32 位字组装）与修改（拆两次 `mww` 写入）。
- `char`/`signed char` 显示为 `数值 '字符'`；`bool`/`_Bool` 显示为 `true`/`false`。
- 修复修改负数值（如 `-5`）时生成 `0x-5` 非法命令的问题，按变量宽度正确掩码。
- 修复 OpenOCD `mdw` 输出值带 `0x` 前缀时解析失败的问题（两种格式均兼容）。
- 树视图描述中过长的类型字符串自动截断，避免整行被撑开。
- 统一用"字缓存 + 按字节组装"的方式读取变量，修复 8 字节变量被截成 32 位显示为 0 的问题。

### 波形显示修复
- 波形画布改为按实际剩余高度绘制（flex 撑满），修复工具栏换行后 X 轴刻度被窗口裁掉的问题。
- X 轴刻度文字不再与右下角 PPS 框重叠，"时间 (ms)" 标签移至底部居中。

### 波形显示对齐 SerialWork 上位机
- 重写波形 WebView 绘图/显示：采用 SerialWork（QCustomPlot）的深色主题（网格/坐标配色、5% 自动缩放边距）。
- X 轴改为 `时间 (ms)`，新增自动跟随滚动窗口（宽度可调），Y 轴自动缩放可开关。
- 新增红色虚线十字光标 tracer（X/Y 读数，鼠标移出隐藏）、右下角 PPS 速率显示。
- 通道采用 SerialWork HSV 调色板；通道标签可点击显示/隐藏，并显示实时值（3 位小数）。
- 新增双击打点标记与清除标记、清除数据按钮（扩展端同步清缓冲）。
- CSV 导出首列改为 `Time(ms)`，与 SerialWork 一致。
- 修复 HiDPI（高分屏）下波形坐标错位的问题。

### RTT 波形稳定性修复
- 调试启动（Start Live Watch）时自动重新导出 RTT 变量表，固件重编译后变量地址变化也能立即同步。
- `exportRTTConfig` 改为直接对当前 ELF 逐个解析波形变量的地址/大小/类型，不再依赖树视图缓存（避免读到旧地址导致波形数值错误）。
- 重复点击 `Start RTT` 时若 RTT 已在运行，只清缓存刷新面板，不再重复执行 `rtt setup/server start`。
- `rtt server start` 前先执行 `rtt server stop`，清理残留 RTT server，避免 `Address already in use`。
- 连接成功但 3 秒无数据时自动重新初始化 RTT 通道一次（自愈），并给出更完整的排查提示（烧录、BUFFER_SIZE_UP、SWD 频率）。
- 建议固件 `SEGGER_RTT_Conf.h` 将 `BUFFER_SIZE_UP` 调大（如 8192），避免 1ms 高频推送时缓冲溢出丢数据。

### RTT 波形修复
- 修复波形窗口首次打开时 `init` 消息可能丢失导致"只显示提示、不绘图"的问题（WebView 就绪握手 + 补发 init）。
- 修复暂停/继续后波形数据错位、出现断档或旧数据混入的问题（恢复时强制全量刷新，前端按 `start` 对齐增量）。
- 修复 WebView 加载期间数据消息被丢弃但推送计数仍推进、导致就绪后缺数据的问题。
- 增加 RTT TCP server 连接重试与断线自动重连，OpenOCD 启动慢时不再一次失败即放弃。
- 读取并输出 OpenOCD 的 `rtt setup/start/server` 命令回显，初始化失败时可直接看到原因。
- 时间轴/鼠标游标/CSV 改为相对时间显示（MCU 时间戳为开机毫秒数，不再显示无意义的 1970 时间）。
- 未知 RTT 变量每个连接只提示一次，避免高频推送刷屏。
- 生成的 `rtt_watch_service.c` 不再强制依赖 `bsp_dwt.h`，默认时间戳恢复为 `HAL_GetTick()`（毫秒），保持可移植。

## [0.0.1] - Initial release