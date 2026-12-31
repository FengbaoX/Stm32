# STM32 OpenOCD Live Debug

<div align="center">

[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.125.0-blue)](https://code.visualstudio.com/)
[![License](https://img.shields.io/badge/license-MIT-green)](https://opensource.org/licenses/MIT)

**Keil5 风格 Live Watch + RTT 实时波形 —— 嵌入式调试双通道方案**

</div>

---

## 0.1.38 · STM32C5 独立烧录与时钟

不需要先按 F5。没有调试会话、监控或托管服务时，两个烧录按钮默认直接调用一次 OpenOCD，禁用 Telnet、GDB 和 Tcl 监听。输出中应出现“一次性 OpenOCD（不使用 Telnet）”。插件同时检查校验信息、命令结果和进程退出码，写入失败后不会自动再烧一次。

使用 Cortex-Debug 的 OpenOCD 或已启动插件托管服务时，插件继续复用现有连接。如果在外部终端手动启动了 OpenOCD，请将 `openocdLiveWatch.standaloneFlashMode` 设为 `telnet`，并把 `openocdLiveWatch.port` 配置为该服务的实际 Telnet 端口。默认值为 `direct`，适用于直接点烧录的队员。

先编译工程。首次测试请结束调试会话，再点击“烧录并复位”。只点“烧录固件”时，校验通过后 CPU 会保持暂停。两个按钮均要求 OpenOCD 命令成功且出现 `Verified OK`。

- `openocdLiveWatch.elfPath` 可填写工作区相对路径，例如 `build/debug_GCC_STM32C542KCU6/kcu6.elf`。留空会搜索 build、Debug、Release、MDK-ARM、out 及工程根目录中的 ELF、AXF 和 OUT。路径失效或有多个候选时，烧录按钮会让你选择本次文件，不改工程设置。若有多个构建版本，请给 Live Watch 配置具体 ELF。
- 只有一个 CubeMX 工程时优先从 .ioc 识别芯片。若自动识别失败，可设置 `openocdLiveWatch.managedOpenOcd.targetConfig` 为 `target/stm32c5x.cfg`。默认使用内置运行时。缺少外部 C5 脚本或其引用的加载器时，尝试使用内置版本。保留用户指定的完整自定义 cfg。
- 内置 C5 脚本先以 500 kHz 建连。插件确认 CPU 后，用 `openocdLiveWatch.adapterSpeed` 指定的速度擦写和校验。若该值为 0，独立烧录默认请求 4000 kHz，复用 OpenOCD 时沿用当前时钟。复用时如果临时调整了时钟，结束后会尝试恢复原值。
- `openocdLiveWatch.c5FlashSpeed` 仅限制 C5 烧录按钮的请求速度，默认 0 表示不额外限速。若之前手动填了 500，请改为 0 以解除限制。如果调试用 10000 kHz 很稳定，但烧录报通信错误，可将此上限设为 4000，不用改 F5。
- 输出中的 `[FLASH] 耗时` 记录从选定固件到烧录完成的主机计时。准备及连接包含目标初始化和擦写前的复位，总计还包含收尾。OpenOCD 输出合并到达时分段值可能偏小，缺少阶段标记时显示“未知”。
- 复用 Cortex-Debug 的 OpenOCD 时会解析会话实际 Telnet 端口，独立烧录启动的 OpenOCD 不占用 GDB 和 Tcl 端口。若日志提示目标不匹配，检查是否有另一个工程使用同一个 Telnet 端口。自定义 C5 目标名称需与标准 `stm32c5x.cpu` 命名兼容。
- 出错时查看“输出 → OpenOCD Live Watch”，保留从 `[FLASH]` 到 `[FLASH ERROR]` 的日志。若写入途中断开，不会自动重放 program。先核实连接和镜像，再重新烧录。

## 急速入门（Linux / Windows）

> 固件编译实际使用 ARM 交叉工具链 `arm-none-eabi-gcc/g++`。Linux 的 `build-essential` 提供主机 gcc/g++；Windows 的 ARM GNU Toolchain 已自带 `arm-none-eabi-gcc/g++/gdb/objdump/nm`。
>
> 插件已内置 Linux/Windows x64 OpenOCD 运行时，并会根据工程芯片自动选择 target（如 C5 → `stm32c5x.cfg`、H7 → `stm32h7x.cfg`、F4 → `stm32f4x.cfg`）。下面仍列出系统 OpenOCD 安装方式，供特殊板卡或外部 OpenOCD 覆盖使用。

### 1. 安装 VS Code 扩展

在扩展市场搜索安装：

| 扩展 | 扩展 ID | 用途 |
|------|----------|------|
| Cortex-Debug | `marus25.cortex-debug` | OpenOCD/GDB 调试 |
| CMake Tools | `ms-vscode.cmake-tools` | CMake 配置、构建和环境变量 |
| clangd | `llvm-vs-code-extensions.vscode-clangd` | C/C++ 补全与跳转 |
| C/C++（可选） | `ms-vscode.cpptools` | 基础 C/C++ 支持 |
| CMake（可选） | `twxs.cmake` | CMake 语法高亮 |
| 本插件 | `xchX.openocd-live-debug` | Live Watch、RTT 波形、烧录和托管 OpenOCD |

也可以在终端一次安装：

```bash
code --install-extension marus25.cortex-debug
code --install-extension xchX.openocd-live-debug
code --install-extension ms-vscode.cmake-tools
code --install-extension llvm-vs-code-extensions.vscode-clangd
code --install-extension ms-vscode.cpptools
code --install-extension twxs.cmake
```

如果 `code` 命令不存在，就在 VS Code 的扩展面板里搜索安装。使用 clangd 时建议关闭 C/C++ 自带 IntelliSense，避免两套补全同时运行：

```json
{
  "C_Cpp.intelliSenseEngine": "disabled"
}
```

### 2. Linux（Ubuntu / Debian）

安装主机 GCC/G++、CMake、Ninja、ARM 交叉工具链、GDB、clangd 和系统 OpenOCD：

```bash
sudo apt update
sudo apt install -y \
  build-essential cmake ninja-build \
  gcc-arm-none-eabi binutils-arm-none-eabi \
  gdb-multiarch binutils-multiarch \
  clangd openocd
```

说明：

- `build-essential`：主机 `gcc/g++`
- `gcc-arm-none-eabi`：ARM 交叉编译器，通常同时提供 `arm-none-eabi-gcc` 和 `arm-none-eabi-g++`
- `gdb-multiarch` + `binutils-multiarch`：分别提供 `gdb-multiarch`、`objdump-multiarch`、`nm-multiarch`
- `openocd`：系统通用版本；STM32C5 请继续使用插件内置运行时，系统 OpenOCD 0.12 不一定包含 `stm32c5x.cfg`

验证命令：

```bash
cmake --version
ninja --version
arm-none-eabi-gcc --version
arm-none-eabi-g++ --version
gdb-multiarch --version
clangd --version
openocd --version
```

Linux 项目 `.vscode/settings.json` 推荐配置：

```json
{
  "cortex-debug.gdbPath": "gdb-multiarch",
  "cortex-debug.objdumpPath.linux": "objdump-multiarch",
  "openocdLiveWatch.gdbPath": "gdb-multiarch",
  "openocdLiveWatch.elfPath": "${workspaceFolder}/build/Debug/xxx.elf",
  "openocdLiveWatch.adapterSpeed": 10000
}
```

如果使用 Arm 官方工具链，PATH 中有 `arm-none-eabi-gdb` 时，把两处 `gdbPath` 改成 `arm-none-eabi-gdb` 即可。`adapterSpeed` 建议设置为 4000～20000；填 0 会沿用 C5 target 默认的 500 kHz，高频 RTT 容易掉帧。

### 3. Windows（x64）

#### 3.1 安装 CMake、Ninja、LLVM/clangd

```powershell
winget install --id Kitware.CMake -e
winget install --id Ninja-build.Ninja -e
winget install --id LLVM.LLVM -e
```

LLVM 安装目录通常包含 `clangd.exe`，默认路径类似：

`C:\Program Files\LLVM\bin`

#### 3.2 安装 Arm GNU Toolchain（GCC/G++/GDB/objdump/nm）

从 Arm 官网下载 **AArch32 bare-metal target (arm-none-eabi)** 的 Windows x86_64 安装包：

https://developer.arm.com/downloads/-/arm-gnu-toolchain-downloads

安装时勾选把工具链加入 PATH。安装后的 `bin` 目录应包含：

```text
arm-none-eabi-gcc.exe
arm-none-eabi-g++.exe
arm-none-eabi-gdb.exe
arm-none-eabi-objdump.exe
arm-none-eabi-nm.exe
```

也可以先执行下面的命令查看 winget 提供的 Arm 工具链包：

```powershell
winget search arm-none-eabi
```

Windows 上编译 STM32 固件使用的是 `arm-none-eabi-gcc/g++`，不是 MinGW 的主机 `gcc/g++`。只有主机构建脚本确实需要 MinGW GCC/G++ 时，才额外安装 MSYS2：

```powershell
winget install --id MSYS2.MSYS2 -e
```

然后在 **MSYS2 UCRT64** 终端执行：

```bash
pacman -Syu
pacman -S --needed mingw-w64-ucrt-x86_64-gcc
```

#### 3.3 验证 Windows 工具链

重新打开 PowerShell 后执行：

```powershell
cmake --version
ninja --version
clangd --version
arm-none-eabi-gcc --version
arm-none-eabi-g++.exe --version
arm-none-eabi-gdb.exe --version
where.exe cmake
where.exe ninja
where.exe clangd
where.exe arm-none-eabi-gcc
where.exe arm-none-eabi-gdb
```

如果某个命令找不到，把它对应的 `bin` 目录加入 Windows 用户环境变量 PATH，然后重启 VS Code。

#### 3.4 配置 CMake Tools 环境变量

打开工作区 `.vscode/settings.json`。把下面的 `C:\arm-gnu-toolchain\bin` 替换成你的 Arm GNU Toolchain 实际 `bin` 目录。

```json
{
  "cmake.generator": "Ninja",
  "cmake.environment": {
    "PATH": "C:\\arm-gnu-toolchain\\bin;C:\\Program Files\\CMake\\bin;C:\\Program Files\\LLVM\\bin;${env:PATH}",
    "CC": "arm-none-eabi-gcc",
    "CXX": "arm-none-eabi-g++"
  },
  "cortex-debug.armToolchainPath.windows": "C:\\arm-gnu-toolchain\\bin",
  "cortex-debug.gdbPath": "arm-none-eabi-gdb",
  "cortex-debug.objdumpPath.windows": "arm-none-eabi-objdump",
  "openocdLiveWatch.gdbPath": "C:\\arm-gnu-toolchain\\bin\\arm-none-eabi-gdb.exe",
  "openocdLiveWatch.elfPath": "${workspaceFolder}/build/Debug/xxx.elf",
  "openocdLiveWatch.adapterSpeed": 10000
}
```

注意事项：

- `cmake.environment` 是 CMake Tools 的环境变量配置，会作用于 CMake 配置和构建；`${env:PATH}` 会保留系统原有 PATH。
- 如果 `where.exe ninja` 找到了 Ninja，但它不在 PATH 中，把它的目录也加到 `cmake.environment.PATH` 里。
- CMake Tools 修改环境变量后，执行命令面板中的 `CMake: Delete Cache and Reconfigure`，再重新配置项目。
- CMake Tools 的环境变量不会改变 VS Code 扩展自身的 PATH，因此 `openocdLiveWatch.gdbPath` 建议直接填写 `arm-none-eabi-gdb.exe` 的完整路径，或者把工具链加入系统 PATH。
- 如果 CMake Tools 仍找不到 CMake，可额外设置 `"cmake.cmakePath": "C:\\Program Files\\CMake\\bin\\cmake.exe"`。
- STM32C5 的 OpenOCD 使用插件内置版本，不需要填充 `managedOpenOcd.executable`。其他芯片使用外部 OpenOCD 时，再填写 `openocdLiveWatch.managedOpenOcd.executable` 和 `openocdLiveWatch.managedOpenOcd.scriptsRoot`。

### 4. 生成配置并开始调试

1. 用 VS Code 打开工程。
2. 打开命令面板（`Ctrl+Shift+P`），执行：
   ```text
   OpenOCD: Generate Project Debug Config
   ```
   生成器会自动写入 Cortex-Debug 的 GDB、objdump、OpenOCD 路径和 clangd 配置。
3. 按 `F5` 启动 Cortex-Debug，或执行 `OpenOCD: Start Live Watch` 连接托管 OpenOCD。
4. 右键变量添加到 Live Watch；右键变量选择 `Add to Waveform`，再点击 `Start RTT` 打开波形。
5. 如果波形掉帧，确认 `openocdLiveWatch.adapterSpeed` 不是 0，建议先设为 `10000`；确认探针支持后可用 `20000`。

## 界面预览

![RTT 实时波形](resources/waveform-preview.png)

实际 RTT 波形窗口（截图为 1008 pps，多通道实时曲线）。

## 0.1.32 首次打开波形

安装新版 VSIX 后重新加载 VS Code，沿用原来的调试配置。若调试停在 main，继续运行直到固件执行 RTT_Watch_Init。插件确认波形 TCP 端口后，直接检测 ELF 中 _SEGGER_RTT 的签名。默认每次应答后等待 20 ms 再检查，检测成功就停止探测并启动传输。旧固件可以先测试这一项。

若需要避免主机接入前填满上行缓冲，按以下步骤启用生成的固件优化。

1. 保留所需波形变量，执行 OpenOCD: Start Live Watch，检查输出中的 EXPORT 数量。插件会生成或更新 .openocd-live-watch/rtt_watch_service.c、rtt-watch.h 和 rtt-watch.json。
2. 确认项目使用该服务文件，若引用的是旧副本请先同步。已通过 include 引用时不要重复加入编译列表。重新编译、烧录，调试时使用同一份 ELF。
3. 查看输出中的“控制块已就绪”和“收到有效采样”。首次序号缺口会单独记录。诊断变量树时可将 openocdLiveWatch.diagnostics 设为 true。

生成的服务在使用工程所附 SEGGER RTT 库时，先向通道 0 写入握手包，首批数据被主机读走前，周期函数立即返回，控制任务不会阻塞。此阶段没有波形历史。通道 0 请专用于波形。如果需要预采样或使用共享的通道 0，可给固件添加编译宏 `RTT_WATCH_WAIT_FOR_HOST=0` 恢复原行为。缺少 SEGGER_RTT_HASDATA_UP 宏的旧库沿用原行为。开始采样后即使一次写入失败，帧序号也会前进，真实缺口仍会计入丢帧。

## 常见问题与解决方案

### 1. 波形卡顿、严重掉帧，增加通道后掉帧加剧

这是 SWD 链路带宽不足的典型现象。请提高 **OpenOCD Live Watch: Adapter Speed**，对应设置项为：

```json
"openocdLiveWatch.adapterSpeed": 10000
```

- 可以从 `4000` 开始，逐步测试 `10000`、`20000`，单位是 kHz。
- `0` 表示不改动，会沿用 STM32C5 target 默认的 `500 kHz`，高频 RTT 很容易掉帧。
- 修改后重新启动 Live Watch，并观察输出面板中的 `lost` 是否停止增长。
- 如果增加通道后掉帧更严重，优先提高 Adapter Speed，而不是只调整界面刷新时间。

### 2. 调试工具需要预留多少 RAM

本调试工具整体大约需要占用 **4～5 KB RAM**，请确保链接脚本、堆栈配置或内存规划中预留足够空间，不要把剩余 RAM 压到极限。变量、RTT 上行缓冲或推送频率增加时，还应额外留出余量。

### 3. 界面卡顿但不掉帧

如果输出面板显示帧率正常、`lost` 没有增加，只是界面刷新不顺畅，请增大 OpenOCD RTT 轮询时间：

```json
"openocdLiveWatch.rtt.pollInterval": 2
```

可以从 `1 ms` 调到 `2～5 ms`。该设置控制 OpenOCD 多久读取一次 RTT 缓冲，适当增大能降低 OpenOCD 主循环和 SWD 轮询压力；单次读取仍可取出已经积压的多帧数据。

### 4. 界面严重卡顿，或鼠标、游标移动严重滞后

请增大界面刷新间隔：

```json
"openocdLiveWatch.rtt.waveformRefreshMs": 50
```

可以从 `33 ms` 调到 `50 ms` 或 `100 ms`，也可以在波形窗口工具栏的「刷新」下拉框中实时切换。该设置只降低 WebView 重绘频率，不改变实际采样和接收帧率；增大后鼠标和游标响应会明显流畅。

### 5. 烧录时出现 couldn't open .../elf

如果工程路径包含中文或其他非 ASCII 字符，旧版 OpenOCD 在 Telnet 命令解析时可能丢掉这些字符，导致打开 ELF 失败。
0.1.19 起插件会自动创建纯 ASCII 的临时 ELF 别名并在烧录后清理，无需手动移动工程；如果仍使用旧版，请升级或把工程放到纯英文路径。

### 6. Cortex-Debug 启动时报 CMSIS-DAP transfer count mismatch / CMD_CONNECT failed

通常是一个 CMSIS-DAP 探针被两个 OpenOCD 进程同时占用。常见场景是插件托管的 OpenOCD 仍在运行，而 F5 又重新启动了一个 OpenOCD。
0.1.20 起会在 Cortex-Debug 启动前自动停止插件托管的 OpenOCD；如果使用手动启动的外部 OpenOCD，请先自行停止，确保同一时间只有一个 OpenOCD 访问探针。

### 7. F5 启动调试比 EmberProbe 慢

0.1.24 起已处理几个主要耗时点：

- 所有 OpenOCD target 都先用芯片脚本的安全速度完成 DPIDR/target 初始化，再由 Cortex-Debug 的 `preLaunchCommands` 执行 `monitor adapter speed`；C5 不再以 500 kHz 慢速重新下载整个固件。
- 烧录结束且无需恢复监控时自动释放插件托管的 OpenOCD，避免下次调试先关闭旧服务再启动新服务。
- 变量解析改为单次批量 GDB 并缓存到当前 ELF 版本，调试目标停住后才启动 Live Watch，避免与下载固件争抢时间。
- 输出面板会打印 `调试目标已就绪（启动耗时 N ms）`，用于确认剩余耗时。

如果仍然偏慢，可把 `openocdLiveWatch.adapterSpeed` 从 `4000` 提高到探针稳定支持的 `10000` 或 `20000`，并确认 `launch.json` 中没有手动固定更低速度；如果高速下载失败，则降为 `4000` 或 `0`。

---

## 架构

```
┌──────────────────────────────────────────────────────┐
│                   Live Watch 插件                     │
├─────────────────────┬────────────────────────────────┤
│   DAP 通道 (树视图)    │    RTT 通道 (波形窗口)          │
│   批量读 50~200ms    │    SEGGER_RTT 推送 ~μs 级      │
│   任意变量，零固件改动  │    需固件链接 RTT 库             │
└─────────────────────┴────────────────────────────────┘
```

## 特性

### 树视图（OpenOCD 批量 DAP 读取）

- 全速运行时通过 AHB-AP 后台读取内存，CPU 不停机
- 合并相邻变量，每个连续区间执行一次 `read_memory`，按轮次和地址匹配响应，文本 `mdw` 仅作回退
- 结构体/联合体/数组/指针递归展开
- 枚举自动映射名称，有符号/浮点正确显示
- 右键修改变量值直接写入 MCU 内存
- 拖拽添加、工程级持久化、cortex-debug 自动联动

### 波形窗口（RTT）

- MCU 主动推送数据，微秒级延迟
- **LWB1 二进制性能协议** — 帧内直接携带序号、DWT 微秒时间、通道位图和原始 32 位数据；4 通道仅 32 B/帧，不再生成和解析 `LWF:name=...` 文本。旧文本协议仍可自动回退
- **丢帧检测** — 根据 32 位序号计算真实丢帧数，并在输出面板打印实际 fps；默认 33 ms 刷新和 4096 B 上行缓冲
- 实时 Canvas 折线图，**绘图/显示风格对齐 SerialWork 上位机**（QCustomPlot 风格）
- **时间轴** — 刻度为绝对时间（按 `1/2/5×10^k` 自动取整，跨度大时自动切成秒），网格线与刻度值随数据一起滚动；自动跟随最新数据滚动窗口（窗口宽度可调）
- **跟随采用「比例锚点」** — `baselineRatio` 记录最新数据在视窗中的相对位置。缩放只改窗口宽度、不退出跟随，且**以该锚点为中心**（最新数据位置不动，画面不跳）；拖拽=移动该锚点，最新数据始终留在视野内
- **操作分级，无需修饰键** — 滚轮直接缩放 X+Y、拖拽直接平移；`Y自动` 开启时滚轮只缩放 X，`跟随` 开启时拖拽不再平移 X（改为移动锚点）。`Shift+滚轮`=仅缩放 X、`Ctrl/Cmd+滚轮`=仅缩放 Y 作为可选精调
- **Y 取样范围** — `Y范围:全量`（默认，取整个缓冲，缩放 X 时幅值不重排）或 `Y范围:可见`（取当前时间窗，放大看局部细节时更敏感）
- **十字光标** — 鼠标悬停显示红色虚线 crosshair + X/Y 读数（绝对时间），移出隐藏
- **通道管理** — SerialWork HSV 默认配色、点击通道左侧色点自定义颜色、点击通道标签显示/隐藏、实时值标签（3 位小数）
- **双击标记** — 在图上打点标注，可一键清除
- **PPS 显示** — 右下角实时显示数据包速率
- **缩放平移细节** — 缩放系数按滚轮增量换算（传统滚轮一格约 1.16×，触控板平滑滚动按 `1.0015^deltaY` 平滑缩放，单次夹在 0.5~2×）；非跟随时 X 以光标为锚点（光标下的时间不动）、Y 以视窗 Y 中点为锚点；工具栏的下拉框/输入框不会被滚轮误改
- **刷新间隔可调** — 工具栏「刷新」下拉框实时切换推送间隔（16/33/50/100/200/500ms），或改设置 `rtt.waveformRefreshMs`
- **暂停/继续** — 冻结波形分析，后台持续缓存
- **清除数据 / 清除标记** — 一键重置
- **CSV 导出** — 第一列 `Time(ms)`（相对首个采样点的毫秒数），与 SerialWork 一致
- **固件配置自动生成** — 插件输出 `rtt-watch.h`，固件 `#include` 即可

#### 波形窗口操作速查

| 操作 | 效果 |
|------|------|
| 滚轮 | 缩放 X+Y（`Y自动` 开启时只缩放 X；`跟随` 开启时以锚点为中心缩放） |
| `Shift` + 滚轮 | 仅缩放 X（时间窗宽度） |
| `Ctrl`/`Cmd` + 滚轮 | 仅缩放 Y（需先关闭 `Y自动`） |
| 拖拽 | 平移 X+Y（`跟随` 开启时拖拽=移动锚点比例；`Y自动` 开启时不平移 Y） |
| 双击 | 打标记（红点 + X/Y 数值框），`📌×` 一键清除 |
| 通道标签 | 点击显示/隐藏该通道；`x` 从波形中移除 |
| 通道左侧色点 | 点击打开颜色选择器，修改该通道颜色并持久保存到 `.openocd-live-watch/waveform.json` |
| `窗口` 输入框 | 直接填时间窗宽度 (ms)，即 X 缩放级别 |
| `暂停` | 冻结显示（后台继续缓存），图标在 `⏸`/`▶` 间切换 |
| `↺` | 复位：X 自动跟随 + Y 自动缩放 + 锚点比例回到 1.0 |
| `Y自动` / `跟随` | 两个状态按钮，按下（蓝色）表示已开启 |
| `刷新` 下拉框 | 实时切换 WebView 推送间隔（16~500ms） |

## 系统要求

| 组件 | 说明 |
|------|------|
| OpenOCD | 插件已内置多 target OpenOCD 运行时（含 STM32C5 补丁）；也可通过设置覆盖为外部 OpenOCD |
| arm-none-eabi-gdb 或 gdb-multiarch | 系统 PATH 中可用（默认 arm-none-eabi-gdb，可通过设置 `openocdLiveWatch.gdbPath` 切换） |
| cortex-debug | 推荐配合使用（自动启动） |
| ELF 文件 | 编译时带 `-g` 调试信息 |
| SEGGER_RTT | RTT 波形功能需要（固件侧链接 `SEGGER_RTT.c`） |

### 多芯片与 STM32C542 + CMSIS-DAP

OpenOCD 最新正式发布版仍是 0.12.0，系统包中没有 `stm32c5x.cfg`。官方 Gerrit 已有
STM32C5 的 target 与 STLDR flash 驱动补丁，但截至 2026-12 尚未进入正式发行版。
本插件的 STM32C5 运行时集成与打包方案借鉴自 BakeSheep EmberProbe 0.9.5 的公开实现，
并在插件内提供 Linux x64 / Windows x64 的 xPack OpenOCD 副本。该副本除了 STM32C5 补丁外，
也包含 OpenOCD 的标准 target 脚本，可用于 H7、F4、G0、U5 等常见芯片。

#### 插件托管启动

推荐让插件自己启动和复用 OpenOCD。在项目 `.vscode/settings.json` 中启用：

```json
{
  "openocdLiveWatch.port": 50002,
  "openocdLiveWatch.managedOpenOcd.autoStart": true
}
```

之后执行 `OpenOCD: Start Live Watch`：如果 50002 已有 OpenOCD，插件直接复用；如果没有，
插件会按需解压并使用内置 OpenOCD 运行时，从 `.ioc`、CMake/compile_commands、`launch.json`
和 ELF 自动识别芯片 target，启用对应接口后加载 `target/*.cfg`。调试结束时，仅停止由插件启动的进程，
不会关闭外部 OpenOCD。无法自动识别或使用特殊板卡配置时，可通过 `managedOpenOcd.targetConfig`
或 `managedOpenOcd.configFile` 手动指定。

也可以从命令面板手动执行：

- `OpenOCD: Start Managed OpenOCD`
- `OpenOCD: Stop Managed OpenOCD`

默认关闭自动启动，避免与 cortex-debug 自己的调试服务争抢探针。托管相关设置：

| 设置 | 默认 | 说明 |
|------|------|------|
| `openocdLiveWatch.managedOpenOcd.autoStart` | `false` | Start Live Watch 时自动启动缺失的 OpenOCD |
| `openocdLiveWatch.managedOpenOcd.executable` | 空 | 留空使用内置 OpenOCD 运行时；指定后覆盖内置版本 |
| `openocdLiveWatch.managedOpenOcd.scriptsRoot` | 空 | 使用外部 executable 且无法自动推断时填写 |
| `openocdLiveWatch.managedOpenOcd.configFile` | 空 | 可选完整自定义 OpenOCD 配置；用于特殊板卡或非 STM32 |
| `openocdLiveWatch.managedOpenOcd.targetConfig` | `auto` | 自动识别 target；也可填 `target/stm32h7x.cfg` 等 |
| `openocdLiveWatch.managedOpenOcd.transport` | `swd` | 自动生成托管配置时的 transport，JTAG 可填 `jtag` |
| `openocdLiveWatch.managedOpenOcd.gdbPort` | `3333` | 托管服务的 GDB 端口 |
| `openocdLiveWatch.managedOpenOcd.adapterSerial` | 空 | 多探针时指定 CMSIS-DAP 序列号 |
| `openocdLiveWatch.managedOpenOcd.extraArgs` | `[]` | 额外 OpenOCD 参数 |

#### 自动生成项目配置

插件已经集成原 `clangd_config.py` 的配置生成逻辑，不需要再在工程里运行 Python。
在命令面板执行：

```text
OpenOCD: Generate Project Debug Config
```

插件会自动完成：

- 使用插件内置 OpenOCD 和 scripts（或用户指定的外部版本）；
- 自动查找 ELF、ARM GDB/objdump/nm；
- 读取 `compile_commands.json` 生成 `clangd.fallbackFlags` 和 `clangd.arguments`；
- 写入 Cortex-Debug 的 `launch.json`，保留工程里其他 launch 配置；
- 写入 `openocdLiveWatch.elfPath`、`gdbPath`、端口等设置。

生成前会显示 OpenOCD、ELF 和工具链路径并请求确认。生成器相关设置：

| 设置 | 默认 | 说明 |
|------|------|------|
| `openocdLiveWatch.generator.probe` | `cmsis-dap` | 探针名称 |
| `openocdLiveWatch.generator.interfaceConfig` | `interface/cmsis-dap.cfg` | OpenOCD interface |
| `openocdLiveWatch.generator.targetConfig` | `auto` | 从工程文件、ELF 路径和现有 launch 自动识别 |
| `openocdLiveWatch.generator.device` | `auto` | 自动识别具体 STM32 型号 |
| `openocdLiveWatch.generator.request` | `launch` | `launch` 或 `attach` |
| `openocdLiveWatch.generator.armToolchainPath` | 空 | ARM toolchain bin 目录，留空自动查找 |
| `openocdLiveWatch.generator.profileName` | 空 | `clangd_profiles.json` 中的 profile |

#### 官方 STM32CubeIDE for VS Code 兼容

0.1.26 起，插件会识别官方扩展使用的调试会话类型，并在合适时复用官方启动的 OpenOCD：

- `stgdbtarget` 且 `serverExe` 为 `openocd`，以及 `openocdgdbtarget`：从 `serverParameters` 解析 `telnet_port/tcl_port/gdb_port`，官方默认 Telnet 为 `4444`，插件会连接该端口启动 Live Watch/RTT。
- `stlinkgdbtarget` / `jlinkgdbtarget`：ST 官方 DAP 不暴露 OpenOCD Telnet，插件不会自动启动 Live Watch，请使用官方调试器的变量视图。
- 任何官方调试会话启动前，插件会先停止自己托管的 OpenOCD，避免抢探针；官方会话结束后不会关闭官方 GDB Server。
- 官方调试会话运行期间，插件烧录按钮会提示先结束调试。

生成 Cortex-Debug 配置时会保留官方环境已有的 launch 配置，不互相覆盖。工具链发现也支持
官方 Bundle Manager 的 `gnu-tools-for-stm32`、`gnu-gdb-for-stm32` 目录。

#### 读取 MCU 信息

点击 Live Watch 侧边栏的信息按钮，或执行：

```text
OpenOCD: Read MCU Information
```

插件会复用当前 OpenOCD（没有运行时则启动托管实例），读取 OpenOCD 版本、
SWD DPIDR、target/Cortex 核心和 flash bank，并在 MCU Information 面板显示结构化信息
与完整原始输出。

#### 烧录固件

Live Watch 侧边栏标题栏提供两个按钮：

- **烧录固件**：对当前 ELF 执行 `program <elf> verify`，完成擦除、写入和校验，不复位，目标保持暂停。
- **烧录并复位**：执行 `program <elf> verify reset`，校验通过后运行 `reset run` 启动固件。

独立烧录默认直接调用 OpenOCD，不要求本地 50002 端口可用。已有调试或监控连接时复用对应服务。
如果 Live Watch 或 RTT 正在运行，烧录前会暂停轮询避免命令互相干扰；如果使用“烧录并复位”且
之前正在监控，复位后会自动重新启动 Live Watch。若烧录后不需要继续监控，插件会停止由自己启动的
OpenOCD 并释放探针，方便立即按 F5 调试；外部 OpenOCD 不会被关闭。烧录过程、校验和各阶段结果会显示在输出面板。
当前按钮面向 ELF、OUT、HEX 等带地址镜像，`.bin` 需要额外提供烧录地址，暂不支持。

#### 查看 MCU 内存占用

点击 Live Watch 侧边栏的图表按钮，或执行：

```text
OpenOCD: Show Memory Usage
```

插件会自动查找工作区 ELF 和 GNU 链接脚本中的 `MEMORY` 区域，按 ELF 段计算每个
Flash/RAM 区域的已用、剩余、总量和百分比。Flash 使用加载地址（LMA）统计镜像，
RAM 使用运行地址（VMA）统计 `.data`、`.bss`、heap 和 stack。展开区域可查看具体
section 的地址和大小。链接脚本或 objdump 无法自动识别时，可配置
`openocdLiveWatch.memoryUsage.linkerScript` 和
`openocdLiveWatch.memoryUsage.objdumpPath`。

#### 内置 OpenOCD 运行时、多芯片支持与版本替换

插件自带 Linux x64 和 Windows x64 的 OpenOCD 压缩包（基于带 STM32C5 补丁的 xPack OpenOCD），位于
`resources/openocd/<platform>/openocd-runtime.tar.gz`。首次启动托管 OpenOCD、生成调试配置
或烧录时，插件会自动解压到 VS Code 插件 globalStorage 的
`runtimes/openocd-<platform>-<hash>` 目录。该运行时集成方案借鉴自 BakeSheep EmberProbe
的公开实现与打包方式。

如果解压缓存损坏，可执行命令面板中的：

```text
OpenOCD: 检查/修复内置 OpenOCD 运行时
```

插件会校验可执行文件、`target/stm32c5x.cfg`、OpenOCD 版本，并检查当前芯片自动识别出的 target 文件，必要时重新解压。

托管 OpenOCD 默认会自动选择 target，例如：

- C5：`target/stm32c5x.cfg`
- H7：`target/stm32h7x.cfg`
- F4：`target/stm32f4x.cfg`
- G0 / G4 / U5 / L4 / WB / WL 等：对应 `target/stm32*.cfg`

非 STM32 芯片或其他 OpenOCD 支持的 target，可以设置 `managedOpenOcd.targetConfig`（如 `target/nrf52.cfg`），
或直接用 `managedOpenOcd.configFile` 指定完整配置文件。

后续替换 OpenOCD 版本有两种方式：

1. 直接替换对应平台目录下的 `openocd-runtime.tar.gz`。压缩包哈希变化后会自动解压到
   新目录，不会误用旧缓存。
2. 不重新打包插件时，设置 `openocdLiveWatch.managedOpenOcd.executable` 和
   `openocdLiveWatch.managedOpenOcd.scriptsRoot`，显式覆盖内置版本。

#### 手动脚本启动

仓库脚本也能完成同样的启动，适合在终端里观察 OpenOCD 日志：

```bash
./tools/start-stm32c5-openocd.sh
```

启动后再执行 `OpenOCD: Start Live Watch`。默认 Telnet 端口为 50002，与
`openocdLiveWatch.port` 一致。本机已用 Horco CMSIS-DAP 实测识别到
`DPIDR 0x6ba02477` 和 `Cortex-M33 r0p4`；烧录写入尚未在本项目测试。

常用覆盖项：

```bash
CMSIS_DAP_QUIRK=enable ADAPTER_SPEED=4000 ./tools/start-stm32c5-openocd.sh
ADAPTER_SERIAL=你的探针序列号 ./tools/start-stm32c5-openocd.sh
OPENOCD_RUNTIME_ROOT=/path/to/openocd-runtime ./tools/start-stm32c5-openocd.sh
```

`CMSIS_DAP_QUIRK=enable` 是本机 Horco 探针所需的兼容模式；其他 DAPLink 如果不需要，
可设为 `auto`。脚本默认解压插件自带的 `resources/openocd/linux-x64/openocd-runtime.tar.gz`
到 `~/.cache/openocd-live-watch/`；设置 `OPENOCD_RUNTIME_ROOT` 可临时切换到其他版本。

## 快速开始

### 1. 配置

```json
{
  "openocdLiveWatch.elfPath": "${workspaceFolder}/build/project.elf",
  "openocdLiveWatch.port": 50002,
  "openocdLiveWatch.pollInterval": 100,
  "openocdLiveWatch.gdbPath": "gdb-multiarch"
}
```

> `openocdLiveWatch.gdbPath`：用于解析 ELF 符号/类型的 GDB 可执行文件，默认 `arm-none-eabi-gdb`。只安装了 `gdb-multiarch`（多架构 GDB）的环境可改为 `gdb-multiarch`，也支持填写完整路径（如 `/usr/bin/gdb-multiarch`）。修改后无需重启 VS Code，下次解析变量时生效。
>
> 配置生成器也会遵守该设置。使用 `gdb-multiarch` 时允许继续搭配 ARM 工具链的 `arm-none-eabi-objdump/nm`，不会强制把 GDB 改回 `arm-none-eabi-gdb`。
>
> 共享工程里若保留了旧电脑的绝对 GDB 路径、但当前机器不存在该文件，插件仍会回退到本机可用的 `gdb-multiarch` 或 `arm-none-eabi-gdb`，同时给出一次警告并提示修改 `openocdLiveWatch.gdbPath`；回退不会中止本次使用。

### 2. 启动

F5 启动 cortex-debug → 自动连接。或手动 `Ctrl+Shift+P` → `OpenOCD: Start Live Watch`。

### 3. 树视图

右键变量名 → `Add to Live Watch` → 展开结构体 → 实时查看值变化。

### 4. RTT 波形打印教程（CMake 工程）

即使使用的是 DAPLink + OpenOCD，固件侧仍然使用 **SEGGER 官方 RTT 目标端库**；
OpenOCD 会通过 SWD 读取目标内存中的 RTT 控制块，不需要 J-Link 硬件。

初次开启波形打印时，按下面的顺序操作：

```text
移植 SEGGER RTT 文件
→ 在插件里添加波形通道（生成 rtt-watch.h / rtt_watch_service.c）
→ 将 RTT 和插件生成文件加入 CMakeLists
→ main.c 调用 RTT_Watch_Init / RTT_Watch_Update
→ 编译 → 烧录 → 启动调试
```

> 必须先在插件中把变量 `Add to Waveform`，再编译固件。插件会根据当前 ELF 生成变量地址表；
> 如果先生成/烧录固件，`.openocd-live-watch/` 下可能还没有可供 CMake 编译的文件。

#### 4.1 移植 SEGGER 官方 RTT 文件

RTT 官方源码可从以下位置获取：

- [SEGGER RTT GitHub](https://github.com/SEGGERMicro/RTT)
- [SEGGER RTT Releases](https://github.com/SEGGERMicro/RTT/releases/latest)
- 本仓库也附带了一份可直接复制使用的 `RTT/` 目录

建议把官方 RTT 文件复制到工程目录，例如 `Middlewares/SEGGER_RTT/`。波形打印至少需要：

| 文件 | 是否必需 | 作用 |
|------|----------|------|
| `SEGGER_RTT.c` | 必需 | RTT 核心实现 |
| `SEGGER_RTT.h` | 必需 | 固件 API 头文件 |
| `SEGGER_RTT_Conf.h` | 必需 | 上行/下行缓冲大小等配置 |
| `SEGGER_RTT_ConfDefaults.h` | 必需 | `SEGGER_RTT_Conf.h` 使用的默认配置 |
| `SEGGER_RTT_ASM_ARMv7M.S` | 可选 | ARMv7-M/ARMv8-M 汇编优化；STM32H7、STM32C5 均可使用 |
| `SEGGER_RTT_printf.c` | 不用于波形 | 只有应用还需要 `SEGGER_RTT_printf()` 时才添加 |

如果应用不需要 RTT 文本打印，可以不加 `SEGGER_RTT_printf.c`。插件生成的波形服务直接发送二进制帧。

#### 4.2 先在插件里添加波形通道

1. 启动 VS Code 并打开 STM32 工程。
2. 在 Live Watch 树视图中展开目标变量。
3. 右键需要观测的叶子变量，选择 `Add to Waveform`。
4. 重复添加需要的通道；每个新增/删除操作都会刷新插件生成文件。

添加通道后，工程下会生成：

```text
.openocd-live-watch/
├── rtt-watch.h
├── rtt_watch_service.c
└── rtt-watch.json
```

- `rtt-watch.h`：当前波形变量的地址、大小、类型名和推送位图定义。
- `rtt_watch_service.c`：`RTT_Watch_Init()`、`RTT_Watch_Update()` 以及 LWB1 二进制帧发送实现。
- `rtt-watch.json`：插件使用的变量清单，不需要手动加入 CMake。

这三个文件由插件维护，**不要手动修改**。如果后续增删了波形变量，必须重新编译并烧录固件。

#### 4.3 将官方 RTT 文件和插件生成文件加入 CMakeLists

在 STM32CubeMX 生成的 `CMakeLists.txt` 中，把下面内容放到 `target_sources()` 和
`target_include_directories()` 区域；如果工程已有同名目标，直接合并到原有列表，不要重复创建 target。

```cmake
set(SEGGER_RTT_DIR "${CMAKE_CURRENT_SOURCE_DIR}/Middlewares/SEGGER_RTT")
set(LIVE_WATCH_DIR "${CMAKE_CURRENT_SOURCE_DIR}/.openocd-live-watch")

target_sources(${CMAKE_PROJECT_NAME} PRIVATE
    # SEGGER 官方 RTT
    ${SEGGER_RTT_DIR}/SEGGER_RTT.c
    ${SEGGER_RTT_DIR}/SEGGER_RTT_ASM_ARMv7M.S

    # 插件生成的波形服务
    ${LIVE_WATCH_DIR}/rtt_watch_service.c

    # 头文件加入 target_sources 便于在 IDE 工程树中查看，不参与编译
    ${SEGGER_RTT_DIR}/SEGGER_RTT.h
    ${SEGGER_RTT_DIR}/SEGGER_RTT_Conf.h
    ${SEGGER_RTT_DIR}/SEGGER_RTT_ConfDefaults.h
    ${LIVE_WATCH_DIR}/rtt-watch.h
)

target_include_directories(${CMAKE_PROJECT_NAME} PRIVATE
    ${SEGGER_RTT_DIR}
    ${LIVE_WATCH_DIR}
    Core/Inc
)
```

注意：

- `.c` 和 `.S` 才会参与编译；`.h` 放进 `target_sources()` 只是方便在 IDE 中显示。
- 真正让 `#include "SEGGER_RTT.h"`、`#include "rtt-watch.h"` 生效的是 `target_include_directories()`。
- 如果项目不使用 `SEGGER_RTT_ASM_ARMv7M.S`，可以从 `target_sources()` 删除它。
- 如果官方 RTT 放在 `Drivers/SEGGER_RTT/` 等其他目录，修改 `SEGGER_RTT_DIR` 即可。
- `${CMAKE_PROJECT_NAME}` 应替换成你工程的实际 CMake target 名称。

#### 4.4 在 main.c 中调用 Init 和 Update

不要 `#include "rtt_watch_service.c"`。由于 `rtt_watch_service.c` 已经加入 CMake，只需要包含头文件：

```c
#include "rtt-watch.h"
```

在 `main()` 完成基础硬件初始化后调用一次 `RTT_Watch_Init()`，再在周期任务或主循环中调用
`RTT_Watch_Update()`：

```c
int main(void) {
    HAL_Init();
    SystemClock_Config();
    MX_GPIO_Init();
    /* 其他初始化 ... */

    RTT_Watch_Init();          /* 上电初始化一次，不要放在 while 循环里 */

    while (1) {
        /* 用户主循环代码 ... */

        RTT_Watch_Update();    /* 按需周期调用，每次发送一帧 LWB1 数据 */
        HAL_Delay(1);
    }
}
```

使用 FreeRTOS 时，可以把 `RTT_Watch_Update()` 放到 1 ms 周期任务中；需要注意 **Init 只调用一次，Update 周期性调用**。

#### 4.5 编译、烧录和开始调试

确认已经执行过 `Add to Waveform`，并且 `.openocd-live-watch/rtt-watch.h`、
`.openocd-live-watch/rtt_watch_service.c` 存在后：

1. 重新配置 CMake，编译工程。
2. 通过插件“烧录固件/烧录并复位”按钮，或 Cortex-Debug F5 下载固件。
3. 启动调试。当前 `runToEntryPoint` 通常会让程序停在 `main()`；点击继续（F5）让主循环运行。
4. 插件检测到目标停住后会自动启动 RTT 并打开波形；也可以手动点击 Live Watch 标题栏的 `Start RTT`。
5. 如果只看到“等待数据”，先确认程序已经继续运行，且 `RTT_Watch_Update()` 正在被周期调用。

每次修改波形变量、变量地址或通道顺序后，都需要重新执行：

```text
Add/Remove Waveform → 重新编译 → 重新烧录 → 重新调试
```

#### 4.6 RTT 缓冲配置建议

在 `SEGGER_RTT_Conf.h` 中配置上行缓冲：

```c
#define BUFFER_SIZE_UP    2048
#define BUFFER_SIZE_DOWN  16
```

- 少量通道：`512` 字节即可，静态 RAM 占用较低。
- 高频或多通道：建议 `2048`～`4096` 字节。
- 当前生成服务使用 LWB1 固定帧，最大帧约为 `16 + 32 × 4 = 144` 字节，不再经过 `snprintf` 文本格式化。

整个 RTT/波形链路建议在工程中预留约 4～5 KB RAM 余量。

#### RTT 和变量树并行（0.1.34）

默认同时采集波形和刷新树。LWB1 二进制通道与树节点表达式、地址、宽度均一致且样本未过期（300 ms）时，树复用其最新值。其他展开的变量由 DAP 读取。暂停波形、隐藏通道、丢失新样本或文本 RTT 时恢复内存读取。变量写入直接发送。树缓存按轮询节拍更新，VS Code 界面合并更新以避免刷新被防抖机制阻塞。

波形活跃时 DAP 最小间隔为 100 ms。连续两个约 500 ms 的统计窗口出现序号缺口时，间隔翻倍，最大 8 倍。连续六个窗口无缺口时逐级恢复。启动时单次跳变仍记录但不会持续降低轮询速度。可关闭 `openocdLiveWatch.rtt.adaptivePolling` 禁用调节，关闭 `openocdLiveWatch.rtt.concurrentWatch` 可恢复旧版独占模式。批量读取不可用时回退到 mdw。

固件侧新增推送位图 `rtt_watch_enabled_flags`：

- 点击波形通道可暂停该变量的 RTT 推送与显示，再次点击恢复。
- 点击通道左侧色点可为该变量选择任意颜色，曲线、标签边框和色点同步更新；颜色按变量名保存在项目配置中。
- 点击通道右侧 `x` 会取消变量；插件同步清除对应推送位。
- 全部通道暂停/取消时，固件不再发送 RTT 波形，插件改回批量 DAP/文本变量轮询。
- 旧固件仍可使用，但需要重新生成并烧录固件后才能使用单变量推送开关。

#### 波形卡顿或掉帧时

1. 先确认 `openocdLiveWatch.adapterSpeed` 不为 `0`，高频 RTT 建议设为 `4000~20000`。
2. 增大固件的 `BUFFER_SIZE_UP`，例如从 `512` 调到 `2048` 或 `4096`。
3. 通过工具栏「刷新」下拉框调整界面刷新间隔（如 `33ms/50ms`），或设置 `openocdLiveWatch.rtt.waveformRefreshMs`。

## 配置项

| 配置 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `openocdLiveWatch.port` | number | 50002 | OpenOCD Telnet 端口 |
| `openocdLiveWatch.elfPath` | string | — | ELF 路径，支持目录自动检测 |
| `openocdLiveWatch.pollInterval` | number | 100 | 树视图 DAP/Telnet 轮询间隔 (ms)，批量读取建议 50~200 |
| `openocdLiveWatch.adapterSpeed` | number | 0 | SWD 时钟 (kHz)。同时用于托管 OpenOCD 和 Cortex-Debug 启动的 OpenOCD；0=调试沿用 target 默认值，C5 独立烧录连接后请求 4000 |
| `openocdLiveWatch.c5FlashSpeed` | integer | 0 | C5 烧录速度上限 (kHz)，0 不额外限速 |
| `openocdLiveWatch.rtt.enabled` | boolean | true | `Start Live Watch` 时若为 true 且已配置波形变量，自动检测并启动 RTT 通道 |
| `openocdLiveWatch.rtt.pollInterval` | number | 1 | OpenOCD RTT 轮询间隔 (ms) |
| `openocdLiveWatch.rtt.serverPort` | number | 50003 | RTT TCP 首选端口。若被占用，插件会尝试其他端口，以日志中 OpenOCD 确认的端口为准 |
| `openocdLiveWatch.rtt.waveformMaxPoints` | number | 5000 | 波形每变量最大缓存点 (100-50000) |
| `openocdLiveWatch.rtt.waveformRefreshMs` | number | 100 | 波形刷新推送间隔 (ms)，越小越流畅，受数据到达率限制 (16-1000) |

## 命令

| 命令 | 说明 |
|------|------|
| `OpenOCD: Start Live Watch` | 启动 Telnet 监控 |
| `OpenOCD: Start RTT Channel` | 手动启动 RTT 通道 |
| `OpenOCD: 烧录固件` | 烧录当前 ELF 并校验，不复位 |
| `OpenOCD: 烧录并复位` | 烧录并校验后执行 `reset run` |
| `OpenOCD: 检查/修复内置 OpenOCD 运行时` | 解压、校验或修复插件内置 OpenOCD |
| `OpenOCD: RTT Waveform` | 打开/切换波形窗口 |
| `OpenOCD: Load Variables Offline` | 离线加载变量列表（无需调试会话） |
| `Add to Waveform` | 右键叶子变量加入波形 |
| `Add to Live Watch` | 右键变量名加入监控 |
| `Edit Value` | 修改变量内存值（常驻编辑框，回车写入后可连续输入，Esc 关闭） |

## RTT 数据格式（LWB1 二进制）

当前固件使用 LWB1 二进制帧，不再通过 `snprintf` 生成文本：

```text
LWB1 | seq(uint32) | timestamp_us(uint32) | channel_mask(uint32) | values(uint32...)
```

- `seq`：帧序号，用于统计真实丢帧。
- `timestamp_us`：微秒时间戳；DWT 可用时使用 `DWT->CYCCNT / SystemCoreClock`，否则回退到 `HAL_GetTick() * 1000`。
- `channel_mask`：与 `rtt-watch.h` 中通道顺序对应，每个 bit 表示该通道这一帧是否携带数据。
- `values`：按通道顺序排列的原始 32 位值，浮点数也直接传输 IEEE-754 位模式。

插件仍兼容旧固件的文本帧回退格式：

```
TS:1234567890              ← 旧文本协议时间戳，单位毫秒 (ms)
LW:g_counter=42            ← 旧文本协议变量名=值
LW:g_state=1               ← 枚举/整数
LWF:g_voltage=40533333     ← 旧文本协议浮点十六进制位模式
```

插件侧 X 轴刻度、光标读数和双击标记显示时间；CSV 导出的第一列是 `Time(ms)`，内容为相对首个采样点的毫秒数。

## 支持的类型

| C 类型 | 显示 | 备注 |
|--------|------|------|
| `int`/`int32_t` | 有符号十进制 | 自动符号扩展 |
| `uint32_t` | 无符号十进制 | |
| `short`/`int16_t` | 有符号十进制 | |
| `uint16_t` | 无符号十进制 | |
| `int8_t` | 有符号十进制 | |
| `uint8_t` | 无符号十进制 | |
| `int64_t`/`long long` | 有符号十进制 | 跨两个 32 位字读取 |
| `uint64_t`/`unsigned long long` | 无符号十进制 | 跨两个 32 位字读取 |
| `float` | 6 位有效数字 | 去尾随零 |
| `double` | 9 位有效数字 | 树视图（Telnet）支持 |
| `char`/`signed char` | `数值 '字符'` | 可打印字符附带显示 |
| `bool`/`_Bool` | `true`/`false` | |
| `enum` | `值 [枚举名]` | 自动映射 |
| `struct`/`union` | 可递归展开 | 支持 packed、typedef |
| `array` | 可展开 (最多 100) | |
| `pointer` | 自动解引用 | 指向类型可展开 |

## 已知限制

- 变量名不能包含 `[` `]`（数组元素请展开数组名查看）
- `double`/64 位整数在 RTT 波形中暂不支持（`exportRTTConfig` 会跳过并告警），但树视图（Telnet）可正常显示与修改
- RTT 需要固件编译链接 `SEGGER_RTT`
- DAP 通道暂不可用（cortex-debug 的 GDB 通道不支持目标运行时读内存）

## 许可证与第三方声明

本分支的自有源码采用 **MIT License**，版权与完整条款见根目录 [LICENSE](LICENSE)。

仓库还包含独立授权的第三方组件，MIT 不会覆盖它们：

| 组件 | 位置 | 许可证 |
|------|------|--------|
| SEGGER RTT | `RTT/` | SEGGER RTT License，见 `RTT/LICENSE.md` |
| OpenOCD 运行时 | `resources/openocd/` | GPL-2.0-or-later 及其内置组件许可证 |
| STM32C5 Flash Loader | OpenOCD 运行时归档内 | BSD-3-Clause，许可证随归档提供 |

内置 OpenOCD 归档与 EmberProbe 0.9.5 发布物一致，对应源码、补丁和构建脚本可从 EmberProbe 0.9.5 Release 获取。完整的组件说明、校验值、源码入口和再分发要求见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

重新分发修改版 VSIX 时，请保留 MIT、SEGGER 和 GPL 许可证文本，并继续提供对应 OpenOCD 源码或有效的书面源码提供方式。

## 故障排查

| 现象 | 可能原因 | 解决 |
|------|----------|------|
| 波形不更新 | 没点 `▶ Start RTT` | 手动点击启动 |
| 波形显示"等待数据" | 固件未调用 `RTT_Watch_Update()` | 检查 `main()` 或中断 |
| RTT 3 秒超时 | 固件未重新编译 | `make clean && make` |
| 波形出现阶梯 | 两次推送间隔 > 200ms | 自动断开连线，正常 |
| 高频时丢数据 | RTT 缓冲过小，或固件仍使用旧文本协议 | 重新执行 `Add to Waveform`、编译并烧录 LWB1 固件；把 `BUFFER_SIZE_UP` 提高到 `2048~4096` |
| 浮点波形无数据、值为空 | 固件仍使用旧文本协议，受 newlib-nano 浮点 printf 影响 | 重新生成并烧录 LWB1 固件；二进制帧直接传 IEEE-754 原始位，不依赖 printf |
| Telnet 正常但变量不更新 | ELF 无调试信息 | 编译加 `-g` |
| 点击多次 RTT 启动后波形乱 | 旧连接未清理 | 点击时自动清缓存 |
| 波形窗口交互还是旧行为（X 轴刻度不动、缩放跳变等） | WebView 前端只在创建面板时生成，旧面板仍跑老代码 | `Developer: Reload Window`，或关闭波形窗口后重新打开 |
| `vsce package` 报 `Extension entrypoint(s) missing ... dist/extension.js` | 没加 `--no-dependencies`（离线环境 npm 依赖探测失败，文件清单为空） | 用 `vsce package --no-dependencies`；并确认 `.vscodeignore` 没有排除 `dist/` |
| 装完新 vsix 后插件没变化 | VS Code 缓存了旧进程 | `Developer: Reload Window`，或在扩展面板确认版本号已更新 |

## 构建

### 开发调试

```bash
npm install        # 安装依赖
npm run compile    # 类型检查 + ESLint + esbuild（开发构建，带 sourcemap）
npm run watch      # 监听模式，改代码自动重编译
```

在 VS Code 中按 `F5` 启动「扩展开发宿主」窗口，在宿主窗口里打开工程并按 `Ctrl+Shift+P` →
`Developer: Reload Window` 重载插件；WebView（波形窗口）的前端代码改动**必须重载窗口**
（或关闭波形窗口后重新打开）才会生效，因为它的 HTML/JS 是创建面板时一次性生成的。

### 打包 VSIX（本地自行打包 / 离线安装）

前提：已装 Node.js 与 `vsce`（打包工具）。

最省事的一条命令（会自动先做生产构建，产物为 `openocd-live-watch-<版本>.vsix`）：

```bash
npm run vsix
```

等价的手动步骤：

```bash
npm install -g @vscode/vsce        # 一次性安装（本机已装 3.9.2）

# 1) 生产构建：类型检查 + lint + esbuild --production → dist/extension.js
npm run package

# 2) 预演：确认文件清单包含 resources/openocd/**/openocd-runtime.tar.gz
vsce ls --no-dependencies

# 3) 打包 → openocd-live-watch-0.0.1.vsix
vsce package --no-dependencies
#    自定义输出名/路径：
#    vsce package --no-dependencies --out openocd-live-watch.vsix

# 4) 本地安装
code --install-extension openocd-live-watch-0.0.1.vsix
#    或在 VS Code 扩展面板右上角 … → Install from VSIX... 选择该文件
```

- **务必带 `--no-dependencies`**：扩展用 esbuild 全量打包，运行时不依赖 `node_modules`。
  不加该参数时 vsce 会走 npm 依赖探测，离线/无网络环境会直接失败并报
  `Extension entrypoint(s) missing ... extension/dist/extension.js`（实际是文件清单没收集到）。
- `vsce package` 会自动执行 `npm run vscode:prepublish`（即 `npm run package`），所以第 1 步可以省略；
  但单独先跑一次能提前看到编译/lint 错误。
- 打包内容由 `.vscodeignore` 控制，当前包含：`package.json`、`README.md`、`LICENSE`、`CHANGELOG.md`、
  `dist/extension.js`、`resources/stm32c5-managed.cfg`、`resources/openocd/**`（Linux/Windows OpenOCD 运行时）、
  `tools/start-stm32c5-openocd.sh`、`RTT/**`（固件侧参考源码）；
  `src/`、`node_modules/`、`**/*.map`、`.vscode/` 等均被排除。
- 入口文件由 esbuild 产出，`package.json` 的 `main` 指向 `./dist/extension.js`；**不要**把 `dist/` 加进
  `.vscodeignore`，否则打包一定失败。
- 版本号：`package.json` 里的 `version` 决定 vsix 文件名。升级版本号用
  `npm version patch --no-git-tag-version`（只改 `package.json`，不建 tag、不校验 git 工作区），
  然后再 `vsce package --no-dependencies`。
- Marketplace Publisher 已设置为 `xchX`，发布后的扩展 ID 为 `xchX.openocd-live-debug`；
  发布前先执行 `vsce login xchX`，再执行 `vsce publish --no-dependencies`。
- 安装/升级后建议 `Developer: Reload Window`，确保新前端（WebView）生效。

## License

MIT

插件内置的 OpenOCD 二进制及其依赖按各自许可证分发（OpenOCD 为 GPL-2.0-or-later），
详见 `resources/openocd/README.md` 和各压缩包内的 `distro-info/licenses/`。

### 0.1.33 连接与诊断

开始监控后，底栏显示 CPU 状态、每秒完成的 DAP 批次和 RTT 帧率。悬停查看 OpenOCD 报告的驱动、目标、时钟、批量响应时间及当前连接的序号缺口。时钟来自 OpenOCD 回显，实际线速需另测。文本 RTT 无序号时显示“—”。点击状态栏或运行 OpenOCD: Live Watch 连接诊断 查看日志。

Telnet 每秒查询一次 CPU，连续 6 秒没有有效响应时重连。默认最多重试 8 次，间隔从 0.5 秒开始，最长 8 秒。用 openocdLiveWatch.reconnectAttempts 调整。仅在托管自动启动且无调试器占用时尝试恢复托管进程。调试器结束、手动 Stop Live Watch 或 ELF 变更均取消重试。ELF 改动后请确认固件已更新，再启动 Start Live Watch 重新解析地址。硬件断开导致调试器退出时请重新 F5。

### 0.1.35 模块与回归验证

- `telnetTransport.ts` 管理连接、心跳和分行，`linkHealth.ts` 记录重试和速率，`concurrentWatch.ts` 负责采样复用及轮询调节。
- `gdbResolver.ts` 负责解析、并发查询合并及 ELF 指纹缓存，`valueCodec.ts` 统一数值转换，`variableModel.ts` 与 `watchTree.ts` 分别处理数据结构和树视图。
- `rttCore.ts` 解帧，`rttFirmware.ts` 生成固件服务，`waveformView.ts` 生成波形页面。此版本没有改变 LWB1 协议或固件接口。

源码根目录运行 `npm ci` 后，可按下表验证。测试使用临时目录和本地随机端口，生产构建不包含测试脚本。

| 命令 | 验证范围 |
| --- | --- |
| `npm run test:core` | 类型检查、分包、序号回绕、ELF 缓存、数值转换、轮询调节及原有核心测试。模拟 GDB 可执行文件测试在 Windows 跳过。 |
| `npm run test:flash` | 使用内置 OpenOCD 的 dummy 适配器，禁止插件发起 TCP 连接，验证两个独立烧录按钮、校验失败和错误目标。 |
| `npm run test:transport` | 生产构建和模拟扩展激活，Telnet 断开与取消重试，ELF 变化保护，10 路 1 kHz 模拟输入、缓存复用、写命令、独占切换、RTT 重连与回退。 |
| `npm test` | VS Code 扩展宿主测试，需要可用的图形环境及 VS Code 测试运行时。 |

**上板验收**　分别用 Cortex-Debug 和 ST 官方 OpenOCD 会话，确认日志记录正确 Telnet 与 RTT 端口。F5 继续运行，开启 INS.Pitch.Angle 波形，同时展开不在波形中的 INS.Roll.Angle。转动板子时检查两者都变化。暂停、恢复、关闭波形并重启一次调试，验证变量树持续刷新和波形重新出图。用测试专用 RAM 变量验证写入和读回。检查底栏的帧率与缺帧，并记录实际通道数、波形更新周期和时钟，便于区分链路带宽和界面刷新问题。
