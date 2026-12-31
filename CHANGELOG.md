# Change Log

All notable changes to the "OpenOCD Live Debug" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

## [0.1.38] - 2027-01-01

- 修复 C5 烧录默认被限制在 500 kHz 的问题。独立烧录在目标初始化后应用 adapterSpeed，未指定时请求 4000 kHz。c5FlashSpeed 默认改为 0，显式设置的正数上限仍然生效。
- 复用 Telnet 时保留时钟恢复逻辑，未配置速度和上限时沿用已连接的时钟。独立烧录仍然不依赖 50002。保留完整校验，不在写入失败后自动重试。
- 新增烧录分段耗时日志及独立烧录和 Telnet 的时钟回归测试。

## [0.1.37] - 2027-01-01

- 无调试、无监控且未启动托管 OpenOCD 时直接运行单次烧录，避免依赖 50002 端口。
- 保留 Cortex-Debug 和 Live Watch 的 Telnet 复用，新增 standaloneFlashMode 供手动启动外部 OpenOCD 的用户选择。
- 单次烧录要求 program 成功、Verified OK 及正常退出，增加断网模拟和失败不重试测试。

## [0.1.36] - 2026-12-31

- 修复默认指向特定 H7 工程的问题，支持跨电脑的相对路径、固件选择与 C5 工程识别。
- 检查内置 C5 加载器，独立烧录减少端口冲突，复用调试器时检查实际 Telnet 端口及目标。
- C5 在同一连接中选择配对的 CPU、限制烧录时钟并恢复，命令状态与 Verified OK 均通过才报告成功。保留首次错误供排查。

## [0.1.35] - 2026-12-27

- 拆分 Telnet、GDB 与符号缓存、数值编解码、变量树、波形界面及 RTT 固件生成模块。提供无硬件回归测试，修复手动关闭托管 OpenOCD 后误重连。

## [0.1.34] - 2026-12-27

- RTT 与 DAP 默认并行，树按表达式、地址和宽度复用新鲜二进制样本。持续缺帧时降低 DAP 频率，稳定后逐级恢复。

## [0.1.33] - 2026-12-27

- 新增连接诊断和停止命令，支持 Telnet 心跳、退避重连、RTT 数据连接恢复、批量轮询恢复和 ELF 变更保护。

## [0.1.32] - 2026-12-27

- 波形接收端就绪后每 20 ms 检查一次 RTT 控制块签名，单次读 12 字节，同一时刻只允许一个请求。保留旧版控制块搜索和无数据恢复。
- 生成的固件服务默认先发握手，等主机清空通道 0 的启动数据后采样。期间 Update 直接返回。需重新编译烧录，详见 README。
- 二进制解析仅保留不完整帧，处理通道 31、序号回绕和分片。保留启动和运行期的序号缺口统计。
- 隐藏面板时继续缓存数据，重新显示后同步。减少重复解码、文件写入和多余日志。用参数数组启动 GDB，支持工具路径包含空格。
 
## [0.1.31] - 2026-12-27

- 从 OpenOCD 返回的命令状态确认 RTT 服务是否启动，按行拼接分段回复。端口冲突时跳过调试端口，最多尝试八个候选端口。
- 控制块未就绪或只有握手包时，保留已确认的 TCP 服务并重新检测控制块。收到有效采样后再暂停变量树轮询。
- 在已连接的会话中添加首个波形变量时，按 rtt.enabled 设置自动初始化 RTT。
 
## [0.1.30] - 2026-12-27

- Cortex-Debug 通过启动命令和会话返回的端口定位 OpenOCD，缺少端口信息时使用工作区配置。官方 OpenOCD 保留独立端口解析。
- Telnet 连通后才自动启动 RTT，重试时使用最新端口。避免自身重启 RTT 时同时触发断线重连，忽略旧会话的延迟回调。
- 新调试会话解除上次波形暂停，保留禁用的通道。
 
## [0.1.29] - 2026-12-27

- 分离内存采样和树视图刷新。连续采样时，树更新通知间隔至少 300 ms，期间合并变化并展示最新值，避免持续触发 VS Code 的 200 ms 防抖。
- SAMPLE 中的 notify 和 getLeaf 分别累计刷新通知和 VS Code 请求叶子标签的次数。
 
## [0.1.28] - 2026-12-27

- 识别配套的 STM32C5 .cpu 目标，显式用它读写变量，不切换全局目标。
- 复用树节点，按变化刷新叶子标签。批量轮询时每三秒记录一次 CPU 状态、地址、对齐原始字和解码值，便于定位数据不变的原因。

## [0.1.27] - 2026-12-27

- 复用当前 OpenOCD 目标和 Telnet 端口，按轮次、地址及字数匹配 read_memory 结果，不依赖 capture 或命令回显。
- 写入后记录 OpenOCD 执行结果，显示轮询读回的数值。64 位写入仍分两次执行，不具备原子性。
- 单个区间失败时记录地址并继续更新其余变量。全部失败或超时后回退 mdw，暂停时取消未完成的批量请求。
- 用内置 Linux OpenOCD 的 dummy 适配器和模拟内存做通信测试，尚未连接实际 CMSIS-DAP 探针验证。


## [0.1.26] - 2026-12-27

### 高适配性：调试会话抽象与官方环境兼容
- 树视图变量轮询改为 OpenOCD 批量 DAP 读取：一次 `read_memory` 读取多个地址，文本 `mdw` 仅作 OpenOCD 不支持时的回退。
- 新增 `src/debugSessionCore.ts` 会话适配层：不再只识别 `cortex-debug`，可识别官方 `stgdbtarget`、`openocdgdbtarget`、`stlinkgdbtarget`、`jlinkgdbtarget` 调试类型。
- 官方 OpenOCD 会话自动解析 `serverParameters` 中的 `telnet_port/tcl_port/gdb_port`，插件复用官方启动的 OpenOCD，而不是再启动第二套。
- 官方 ST-Link/J-Link DAP 会话不提供 OpenOCD Telnet，插件不再误连 50002，也不会自动启动 Live Watch，交由官方变量视图处理。
- 官方调试会话运行期间，插件烧录按钮会提示先结束会话，避免探针抢占。
- 工具链发现增加 STM32Cube Bundle Manager 目录（`gnu-tools-for-stm32`、`gnu-gdb-for-stm32`），官方环境无需手动填写 ARM 工具链路径。
- 原有 Cortex-Debug 路径、RTT 波形、颜色持久化和 GDB 缓存行为保持不变。

## [0.1.25] - 2026-12-26

### 波形通道自定义颜色
- 波形通道标签左侧的颜色圆点改为原生颜色选择器，点击即可为每个通道选择任意 `#RRGGBB` 颜色。
- 颜色修改后立即应用到曲线、通道边框和圆点；配置保存到 `.openocd-live-watch/waveform.json` 的 `colors` 字段，关闭或重启后继续保留。
- 清除全部通道或移除变量时同步清理对应颜色配置；旧版 `waveform.json` 没有 `colors` 字段时继续使用默认 SerialWork 配色。
- README 重写 RTT 波形开启教程：涵盖 SEGGER 官方 RTT 文件移植、CMake 加入 `.c/.h`、插件生成文件接入、`RTT_Watch_Init`/`RTT_Watch_Update` 调用以及“添加通道 → 编译 → 烧录 → 调试”的正确顺序。
- 新增 `THIRD_PARTY_NOTICES.md`，明确 MIT 自有代码、SEGGER RTT、OpenOCD GPL-2.0-or-later、STM32C5 flash loader BSD 许可证及 OpenOCD 对应源码入口；README 增加许可证与第三方声明章节。

## [0.1.24] - 2026-12-24

### 提速 STM32C5 调试下载
- STM32C5 仍使用 `stm32c5x.cfg` 的 500 kHz 完成 OpenOCD、DPIDR 和 target 初始化，避免在 `init` 前升速导致连接失败。
- GDB 成功连接后、执行 reset/download 前，通过 `preLaunchCommands` 执行 `monitor adapter speed`，让 C5 固件下载和后续调试使用 `openocdLiveWatch.adapterSpeed`（默认配置示例为 10000 kHz）。
- 输出面板新增从 Cortex-Debug 开始解析到第一个栈帧就绪的耗时日志，便于区分下载耗时和 UI/插件开销。
- 如果特殊硬件在更高速度下无法 reset/download，将 `openocdLiveWatch.adapterSpeed` 降为 `4000` 或 `0` 即可恢复安全速度。

## [0.1.23] - 2026-12-24

### STM32C5 调试启动保持安全时钟
- STM32C5 的调试启动不再注入高速 `adapter speed`；OpenOCD 始终先按 `stm32c5x.cfg` 的 500 kHz 完成目标识别、复位和固件下载，避免复位后内部时钟较低时通信失败。
- STM32C5 进入 `main` 后，Live Watch 的 Telnet 连接会再切换到 `openocdLiveWatch.adapterSpeed`（例如 10000 kHz）用于变量读取和 RTT。
- 其他 STM32 target 仍在 GDB 连接目标后通过 `preLaunchCommands`/`preAttachCommands` 应用配置的调试时钟。

## [0.1.22] - 2026-12-24

### 修复 C5 高速时钟导致的启动失败
- 0.1.21 在 OpenOCD `init` 之前注入 `adapter speed`，会覆盖 `stm32c5x.cfg` 的 500 kHz 初始连接速度，可能导致 C5 首次读取 DPIDR 失败。
- 改为在 GDB 成功连接后通过 `preLaunchCommands`/`preAttachCommands` 执行 `monitor adapter speed`：OpenOCD 先按芯片脚本的安全速度完成目标识别，再切换到用户配置的 4000~20000 kHz，用于下载和 RTT。
- 若 `launch.json` 已显式配置 `adapter speed`，插件不会重复追加，也不会覆盖手动配置。

## [0.1.21] - 2026-12-24

### 降低 Cortex-Debug 启动耗时
- 将 `openocdLiveWatch.adapterSpeed` 注入 Cortex-Debug 自己的 OpenOCD 启动命令，修复此前只有插件托管 OpenOCD 使用高速时钟、F5 调试仍按 target 默认速度下载的问题。
- 烧录结束后，若不需要恢复 Live Watch/RTT，自动停止本插件启动的 OpenOCD，避免下次调试再经历“关闭旧实例、等待探针释放、启动新实例”的额外等待；外部 OpenOCD 不会被关闭。
- 监视变量和波形变量改为一次 GDB 批量解析，并按 ELF 大小、mtime、ctime 缓存；ELF 未变化时，激活、Start Live Watch、波形导出不再重复创建 GDB 进程。
- 延后侧边栏变量元数据加载，避免 VS Code 启动时立即并行拉起多个 GDB；调试自动 Live Watch 改为等待第一个栈帧出现后启动，避免与 Cortex-Debug 下载/初始化重叠。
- Cortex-Debug 会话运行期间不再自动启动第二套插件托管 OpenOCD，防止再次抢占 CMSIS-DAP。

## [0.1.20] - 2026-12-23

### 修复调试时探针被双 OpenOCD 抢占
- Cortex-Debug 启动前自动停止插件托管的 OpenOCD，释放 CMSIS-DAP 探针，避免两个 OpenOCD 同时访问导致 `CMSIS-DAP transfer count mismatch`、`CMD_CONNECT failed` 和 `monitor reset halt` 失败。
- 仍会复用外部已有 OpenOCD，不会强制关闭非插件托管进程。

## [0.1.19] - 2026-12-23

### 中文路径烧录修复
- OpenOCD 的 Tcl 命令解析会丢弃路径中的非 ASCII 字符，导致中文目录下烧录时报 `couldn't open /home/...//...elf`。
- 烧录前自动为含非 ASCII 字符的 ELF 创建纯 ASCII 临时别名，交给 OpenOCD 使用；烧录结束后自动清理。
- 保留 H7、F4、C5 等芯片的自动 target 识别与 `adapterSpeed` 设置。

## [0.1.18] - 2026-12-23

### 多芯片自动适配
- 托管 OpenOCD 不再固定使用 STM32C5 配置，而是从 `.ioc`、CMake、`compile_commands.json`、`launch.json` 和 ELF 自动识别 STM32 target（H7、F4、G0、U5、C5 等）。
- 自动生成对应的 interface/target/transport 托管配置，并校验内置运行时是否包含该 target 脚本。
- 新增 `managedOpenOcd.targetConfig` 和 `managedOpenOcd.transport`；非 STM32 芯片或特殊板卡可使用 `managedOpenOcd.configFile` 完整覆盖。
- 修正 L0/L1 target 文件名，补充 U0、U3、WBA 自动识别。

## [0.1.17] - 2026-12-23

### 文档与常见问题
- README 最前面新增 Linux/Windows 急速入门、VS Code 扩展安装清单、CMake Tools 环境变量示例。
- 加入 RTT 波形截图预览。
- 新增常见问题：掉帧与 Adapter Speed、RAM 预留、界面卡顿与 RTT 轮询间隔、游标滞后与界面刷新间隔。

## [0.1.16] - 2026-12-23

### Marketplace 发布信息
- 设置 Publisher 为 `xchX`，扩展标识符为 `xchX.openocd-live-debug`，避开 Marketplace 全局重名。
- 显示名称更新为 `STM32 OpenOCD Live Debug`，并补充 128×128 扩展图标、简介、许可证和仓库链接。

## [0.1.15] - 2026-12-23

### Windows RTT 与 SWD 时钟优化
- RTT 数据、初始化和自动重连 TCP socket 启用 `setNoDelay(true)`，降低 Windows 小包合并造成的抖动。
- 配置了非零 `adapterSpeed` 时，插件托管 OpenOCD 启动或复用后会统一下发 `adapter speed`，不再只依赖文本监控连接。
- RTT 初始化和自动重初始化会在启动 RTT 前下发 `adapter speed`，单独启动波形时也能使用配置的高速 SWD 时钟。

## [0.1.14] - 2026-12-22

### 内置 STM32C5 OpenOCD
- 插件包内置 Linux x64 与 Windows x64 的 STM32C5 补丁版 OpenOCD 压缩包；运行时集成与打包方案借鉴 BakeSheep EmberProbe 的公开实现。
- 首次启动、生成调试配置或烧录时按需解压到 VS Code globalStorage，并以压缩包 SHA-256 区分运行时版本。
- 保留 `managedOpenOcd.executable` / `scriptsRoot` 作为外部 OpenOCD 版本覆盖入口。
- “安装独立运行时”命令调整为“检查/修复内置 STM32C5 运行时”，不再写入工作区绝对路径。
- 终端启动脚本改为解压插件自带运行时，并支持 `OPENOCD_RUNTIME_ROOT` 临时替换版本。

## [0.1.13] - 2026-12-22

### 烧录按钮图标调整
- “烧录固件”按钮改用无云的 `desktop-download` 图标，表示向下写入目标设备。

## [0.1.12] - 2026-12-22

### 烧录按钮图标
- “烧录固件”按钮改用与下载一致的下载图标，便于和普通下载/烧录操作建立直观关联。

## [0.1.11] - 2026-12-22

### 一键烧录
- Live Watch 侧边栏新增“烧录固件”和“烧录并复位”按钮。
- 烧录复用当前或插件托管的 OpenOCD Telnet 连接，执行 `program <elf> verify`，按需追加 `reset`。
- 烧录前暂停 Live Watch/RTT 轮询；烧录并复位成功且原先正在监控时，自动恢复 Live Watch。
- 输出面板显示 OpenOCD 烧录阶段，失败时显示 OpenOCD 错误并保留日志。

## [0.1.10] - 2026-12-22

### GDB 回退提示
- GDB 自动回退不再静默：配置生成完成后给出警告，并写入输出日志。
- 运行时使用回退 GDB 会提示一次并支持“打开设置”；同一配置不会重复弹窗，修改 `openocdLiveWatch.gdbPath` 后可重新检查。

## [0.1.9] - 2026-12-22

### 跨机器 GDB 路径兼容
- 共享工程中保留旧机器绝对 GDB 路径但本机文件不存在时，不再直接终止配置生成，而是自动回退到可用的 `gdb-multiarch` 或 `arm-none-eabi-gdb`。
- 内部变量、RTT 和波形地址查询使用同样的回退策略。

## [0.1.8] - 2026-12-22

### GDB 路径统一
- 配置生成器优先使用 `openocdLiveWatch.gdbPath`，配置为 `gdb-multiarch` 时不再被覆盖成 `arm-none-eabi-gdb`。
- 支持混用 `gdb-multiarch` 与 ARM 工具链的 `objdump/nm`，也可自动发现 `objdump-multiarch/nm-multiarch`。
- 内存占用分析同步支持 `objdump-multiarch`。

## [0.1.7] - 2026-12-14

### 图内双轴光标锚点缩放
- 在波形绘图区滚动滚轮时，以鼠标所在点作为 X/Y 共同锚点，同时缩放两个轴。
- 缩放过程中鼠标下的时间点和幅值点保持在原屏幕位置，波形围绕该点缩放。
- Shift/Ctrl 仍可分别限制为仅 X 或仅 Y 缩放。

## [0.1.6] - 2026-12-14

### 修复异常丢帧数
- 32 位序号回退、重复帧或目标复位时会重新同步，不再无符号下溢成约 42.9 亿丢帧。
- 输出日志增加 `resync` 计数，区分真正丢帧与序号重新同步。
- 丢帧标签使用 K/M/G 紧凑格式，并移到 X 轴刻度上方，避免裁切和遮挡。

## [0.1.5] - 2026-12-14

### 坐标轴独立缩放
- 鼠标位于 X 轴区域时，滚轮只缩放时间轴，Y 范围保持不变。
- X 轴缩放以鼠标所在时间为基准，缩放时穿过该点的竖直基准线保持不动。
- 鼠标位于 Y 轴区域时，滚轮只缩放幅值轴，并以鼠标所在幅值为水平基准。
- Shift+滚轮强制仅缩放 X，Ctrl+滚轮强制仅缩放 Y；基准位置均有虚线提示。

## [0.1.4] - 2026-12-14

### 光标时间单位固定为毫秒
- 十字光标、X1/X2 测量游标、Δt 和标记点的 X 读数统一显示为 `ms`，不再自动切换成 `s` 或 `m`。

## [0.1.3] - 2026-12-14

### 波形界面优化
- 通道标签独立成第一行并支持横向滚动，不再与窗口、刷新等控件互相挤压。
- 控制项按功能分组，窄窗口下整齐换行；导出、清空和清除标记收纳到“更多”菜单。
- X/Y 范围和最新时间统一为状态区，窄宽度下自动隐藏低优先级信息。
- 通道标签增加颜色标识和名称省略，长变量名不再撑乱工具栏。

## [0.1.2] - 2026-12-14

### 修复扩展重开后未激活
- 增加 `onView:openocdLiveWatchView` 和 `onStartupFinished`，工作区把 Live Watch 视图记为隐藏时也能正常加载扩展。
- 重新生成标准 VSIX 安装包，确保 VS Code 扩展扫描器接受性能版。

## [0.1.1] - 2026-12-14

### 修正多通道帧率统计
- PPS 不再根据各通道新增点数反推；固件序号 `seq` 现在是唯一帧计数来源。
- 后端每 500 ms 把真实 fps 和累计丢帧数发送给波形窗口，启用或关闭通道不会改变帧率。
- 波形右上角显示 `pps`，丢帧时同时显示 `L<累计丢帧>`。

## [0.1.0] - 2026-12-14

### LWB1 二进制性能协议
- 固件改为固定帧二进制推送：`LWB1 + seq + timestamp_us + channel_mask + u32 values`。
- 数据不再经过 `snprintf`、变量名文本、十六进制字符串和逐行解析；4 通道帧长从约 120～200 B 降至 32 B。
- 帧序号用于统计实际丢帧，DWT 微秒时间用于高采样率时间轴；DWT 未启用时自动回退 `HAL_GetTick()`。
- RTT 上行缓冲提升到 4096 B，波形默认刷新间隔改为 33 ms。
- 插件自动识别 LWB1；连接旧固件时继续使用原文本解析，无需手动切换协议。

### RTT 低 RAM 模式
- RTT 服务改为 128 B 单行缓冲逐行推送，移除 4 KB 汇总缓冲。
- 默认 `BUFFER_SIZE_UP` 降为 512 B，RTT 静态 RAM 总计约 0.9 KB；高频场景仍可调高。

### 项目调试配置生成器
- 将 `clangd_config.py` 的配置生成能力集成到插件，新增 `OpenOCD: Generate Project Debug Config` 命令。
- 自动发现 EmberProbe STM32C5 OpenOCD、ELF、ARM GDB/objdump/nm，并解析 `compile_commands.json` 生成 clangd 设置。
- 自动生成 Cortex-Debug `launch.json`，保留其他 launch 配置；同时写入 Live Watch 的 ELF、GDB、端口和托管策略。
- 新增 `openocdLiveWatch.generator.*` 配置项。
- 修复 `launch.json` 被删除/保留为 0 字节后无法重新生成的问题。
- 自动识别改为默认行为：支持 C0/C5/F0/F1/F2/F3/F4/F7/G0/G4/H5/H7/L0/L1/L4/L5/U5/WB/WL，并从 `.ioc`、CMake、compile_commands、现有 launch 和 ELF 路径提取具体型号。
- 自动识别失败时明确报错，不再静默回退 STM32C5。

### MCU 信息读取
- Live Watch 侧边栏新增信息按钮，可一键读取 OpenOCD 版本、DPIDR、Core、target 和 flash bank。
- 信息以独立 WebView 面板展示，同时保留完整 OpenOCD 原始输出。
- 新增 `OpenOCD: Show Memory Usage`，自动解析 ELF 与 GNU 链接脚本，按 Flash/RAM 区域显示已用、剩余、总量和百分比，并可展开查看 section 明细。
- 新增 `openocdLiveWatch.memoryUsage.linkerScript` 和 `openocdLiveWatch.memoryUsage.objdumpPath` 配置。

### 独立 STM32C5 运行时
- 新增 `OpenOCD: Install Standalone STM32C5 Runtime`，把 EmberProbe 的补丁版 OpenOCD 复制到插件 globalStorage。
- 安装后更新工作区的 `managedOpenOcd.executable/scriptsRoot`，可安全卸载 EmberProbe。
- 复制后校验 `stm32c5x.cfg` 和 `openocd --version`，并提示重新生成 Cortex-Debug 配置。
- 检测到已配置的 C5 运行时后隐藏安装按钮，避免误以为可以重复下载。

### 插件托管的 OpenOCD 启动
- 新增 `OpenOCD: Start Managed OpenOCD` / `OpenOCD: Stop Managed OpenOCD` 命令。
- `Start Live Watch` 可自动检测 Telnet 端口：已有 OpenOCD 直接复用，端口空闲时可启动插件托管的 OpenOCD。
- 默认自动发现 EmberProbe 内置的 STM32C5 补丁版运行时，并加载新的 `resources/stm32c5-managed.cfg`。
- 支持自定义可执行文件、scripts 目录、配置文件和探针序列号；调试结束时只停止插件自己启动的进程。

### 文档：README 更新 + 打包流程
- README 新增「波形窗口操作速查」表，并修正/补全实际行为描述：跟随模式以锚点为中心缩放、X 轴刻度为绝对时间并随数据滚动、`Y范围` 默认 `全量`、缩放系数按滚轮增量换算、CSV 第一列含义。
- README 新增「构建 → 打包 VSIX」完整流程：`npm run vsix`（等价 `vsce package --no-dependencies`）、`vsce ls --no-dependencies` 预演文件清单、`code --install-extension` 本地安装、版本号升级方式。
- 说明为什么必须带 `--no-dependencies`：扩展由 esbuild 全量打包，不带该参数时 vsce 会走 npm 依赖探测，离线环境会报 `Extension entrypoint(s) missing ... dist/extension.js`。
- `package.json` 新增 `npm run vsix` 脚本。

### 修复：X 轴刻度随数据滚动 + 工具栏恢复换行
- **X 轴刻度改为绝对时间**：原实现刻度文字写的是"相对左边界"的偏移（`t - tLeft`），并固定均分 6 格，于是波形在滚动、X 轴却纹丝不动。现在按 `1/2/5×10^k` 选步长、按绝对时间定位（窗口较大时自动切到秒），网格线与刻度值随数据一起滚动；光标读数与双击标记也改为显示绝对时间（与 Qt 版一致）。
- **跟随模式下缩放不再横向位移**：原实现用光标做 X 锚点，但跟随窗口由 `baselineRatio` 定义——按光标缩放会把最新数据推出视野，再 clamp 回 0~1 就必然位移。现在跟随模式改为**以锚点（最新数据的屏幕位置）为缩放中心**，比例不变即天然不跳；非跟随模式仍以光标为锚点，光标下的时间不动。
- **工具栏恢复换行**：上一版把工具栏锁成单行 32px，导致控件被裁掉。改回可换行显示全部控件；由于所有随数值变化的文本都已定宽，换行点不会在滚动/缩放时抖动，画布高度稳定（不会重新引入上下跳）。

### 修复：滚轮缩放时画面上下"翻"（与光标所在半轴无关的跳变）
- **显示窗口与交互窗口统一**：`draw()` 会把左边界夹到 0（SerialWork 规则），但缩放/拖拽用的 `curTLeft()` 没有夹，两者在"数据长度不足一个窗口宽度"时不一致，于是每次滚轮都会基于错误的基准重算窗口 → 画面跳。现在统一走 `winRange()`，`draw`/缩放/拖拽/双击标记共用同一份窗口计算，并且夹边界后保持窗口宽度不变。
- **缩放系数按滚轮增量换算**：原来每个 wheel 事件固定 1.2x，触控板平滑滚动一秒会发几十个事件，等效放大几十倍，观感就是"画面乱跳/上下翻"。现按 `deltaY` 换算（`1.0015^deltaY`，单次夹在 0.5~2x），传统滚轮一格仍约 1.16x，触控板可平滑缩放。
- **Y 自动取样默认改为"全量"**：原先默认 `Y范围:可见`，每次缩放 X 都会重算可见窗口的 min/max，Y 轴跟着重新自适应，波形看起来在上下翻（放大缩小都会发生）。默认改为 `全量`（按整个缓冲区取范围，与 Qt 版 `refreshPlotFromAllData` 一致），缩放 X 时 Y 轴完全不动；需要局部细节时仍可切回 `可见`。
- **画布几何尺寸恒定**：工具栏固定高度 `32px` 且不再换行（通道标签横向滚动），数值文本宽度固定，避免工具栏换行导致画布高度变化引起整屏跳动；补 `overscroll-behavior:none` 与 `touch-action:none`，杜绝页面级滚动/手势缩放。
- 工具栏的下拉框/输入框不再响应滚轮，避免光标停在工具栏时"滚轮把刷新间隔/窗口宽度改了"。

### 波形窗口跟随模型重写（移植 SerialWork 的"比例锚点"）
- **修复 Y 缩放随光标上下漂移**：原实现以光标为 Y 锚点，光标在上半部时视窗向数值变大方向移动、在下半部时向数值变小方向移动，观感是"跟着光标上下翻"。现改为**以当前视窗 Y 中点为锚点**（与光标位置无关），X 轴仍以光标为锚点。
- **跟随不再锁右端**：改用 `baselineRatio` 记录最新数据在视窗中的相对位置，每次绘制按 `tLeft = latestT - 宽度×比例` 重排。缩放只改宽度、**不退出跟随**；拖拽在跟随模式下改为**移动锚点比例**（clamp 0~1，最新数据始终留在视野内）；关闭跟随时把当前窗口固化为 `viewLeft/viewW`，开关切换不跳变。
- **Y 自动取样范围可选**：工具栏新增 `Y范围:可见 / Y范围:全量`。`可见` 按当前时间窗取 min/max（原行为），`全量` 取整个缓冲区（SerialWork 行为）——后者在缩放 X 时不会重排 Y，缩放观感更明显。全量范围按数据版本缓存，不逐帧遍历。
- 工具栏 `窗口` 输入框改为"时间窗宽度（X 缩放级别）"，跟随/非跟随两种模式统一使用 `viewW`；`X 跨度` 读数同步简化。

### 波形窗口交互改进
- **直接操作，无需修饰键**：滚轮直接缩放 X+Y（以光标为锚点；`Y自动` 开启时只缩放 X），拖拽直接平移 X+Y（`跟随` 开启锁定 X 平移，`Y自动` 开启锁定 Y 平移）。修饰键降级为可选精调：`Shift+滚轮`=仅缩放 X、`Ctrl/Cmd+滚轮`=仅缩放 Y。
- **修复"滚轮只移动窗口、不缩放"**：`跟随` 会把右端锁定在最新数据上，此时改窗口宽度只表现为左边界平移。现在滚轮缩放会在退出跟随后再按光标锚点缩放，得到真正的缩放效果；工具栏新增 `X 跨度` 与 Y 范围（`Y自动/Y手动 min ~ max`）读数，`↺` 复位恢复 X 跟随与 Y 自动。
- **修复通道标签点不动/隐藏不了**：原先每帧数据更新都重建通道标签的 innerHTML，元素在 mousedown 与 mouseup 之间被替换导致 click 丢失；改为仅在变量集合变化时重建，其余只更新数值与隐藏样式。
- 暂停按钮状态可见：暂停时图标由 `⏸` 变为 `▶` 并高亮，标题在「暂停/继续」间切换。

### 修复：浮点波形无数据（值为空）
- 根因：固件侧生成的 `rtt_watch_service.c` 用 `%.6g` 输出浮点，而 STM32 常见的 newlib-nano（`-specs=nano.specs`）未链接 `-u _printf_float` 时会**静默输出空串**（日志中表现为 `LW:xxx=` 后直接换行），插件 `parseFloat('')` 得 NaN，波形自然没有数据。
- 生成代码改为用整数十六进制输出 IEEE-754 位模式：`LWF:变量名=<8位hex>`，插件侧解码为 float，彻底不依赖浮点 printf（同时移除了 `memcpy`/`string.h` 依赖）。
- 插件兼容处理：`LW:` 仍按十进制解析（整数/兼容旧固件）；收到已知变量但值为空时给出一次明确提示，指向旧固件/`-u _printf_float`。
- `exportRTTConfig` 跳过 8 字节类型（`double`/64 位整数）并告警，避免错误读取低 32 位。

### 修复：调试结束后 RTT 重连风暴
- 调试停止后，旧会话遗留的重连定时器仍会重试 5 次 `ECONNREFUSED` 并弹出误导性警告。新增 `monitorGeneration` 代次号，`stopMonitoring()` 自增使旧定时器失效。

### 修复：有 RTT 数据但波形不更新
- 波形窗口是常驻面板（`retainContextWhenHidden`），但 `stopMonitoring()`（每次 `Start Live Watch`、调试结束都会调用）会清掉推送定时器；此后只在已存在的面板上补发 `init`，数据一直堆在缓冲区却没人推给前端，表现为"RTT 已连接、收到数据，但波形无输出"。
- 新增 `ensureWaveformTimer()`：在面板已存在/复用、RTT 连接成功、RTT 已在运行、`ready` 握手、切换刷新间隔等所有路径上确保推送定时器在运行。
- 修复在波形窗口已打开时再次执行 `RTT Waveform` 命令（`reveal` 分支）会顺带清掉定时器、导致波形停止刷新的问题。
- 新增诊断日志：首次收到某个波形变量时输出 `[RTT] 波形变量已接收: "name" = value`。

### 修复：首次启动偶发无波形，暂停并继续后恢复
- WebView 现在先注册 `ready` 消息监听，再加载 HTML，避免页面加载过快时丢失 ready 握手。
- 增加显式 `waveformWebviewReady` 和全量同步状态；WebView 就绪前不再推进“已发送点数”。
- WebView 就绪和波形继续时立即强制全量推送，不再依赖下一次定时器或手动暂停/继续触发恢复。

### RTT 推送通道调度
- 波形运行期间自动暂停 Telnet `mdw` 文本轮询，减少 SWD 和 RTT 带宽竞争。
- 波形暂停、所有通道隐藏或波形窗口关闭后自动恢复文本轮询。
- 生成固件新增 `rtt_watch_enabled_flags` 位图；隐藏/取消变量时同步关闭对应 RTT 推送位。
- 点击通道现在表示暂停/启用该变量，不再只是视觉隐藏。

### 变量修改改为常驻编辑框
- `Edit Value` 不再是"输入一次即关闭"的弹窗，改为常驻 `createInputBox`：回车写入后输入框保持打开并清空，可连续修改变量值；点击另一个变量的 `Edit` 直接切换编辑目标；`Esc` 关闭。
- 编辑框提示行实时显示 `变量名 (类型) 当前值`，轮询刷新时同步更新，便于边看边改。
- 写入成功后乐观回显新值（下一次轮询 ≤200ms 会用实机真实值覆盖），无需等待刷新。

### 性能与配置修复
- `exportRTTConfig` 改为单次批量 GDB 解析全部波形变量（原先每个变量各起 2~3 个 GDB 进程），变量多时启动/导出明显加快。
- `openocdLiveWatch.rtt.enabled` 现在真正生效：`Start Live Watch` 时若为 `true` 且已配置波形变量，自动检测并启动 RTT 通道（固件未链接 SEGGER_RTT 时只记录日志，不再弹错）。
- 移除空实现的 `openocd-live-watch.removeFromWaveform` 命令（波形移除由 WebView 消息处理）。
- 补齐缺失的活动栏图标 `resources/icon.svg`。

### GDB 可执行文件可配置（支持 gdb-multiarch）
- 新增设置项 `openocdLiveWatch.gdbPath`（默认 `arm-none-eabi-gdb`），可切换为 `gdb-multiarch` 或填写完整路径。
- 所有 GDB 调用（类型解析、符号地址查询、批量展开等）均改为使用该设置指定的可执行文件，修改后无需重启，下次解析变量时生效。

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
