# OpenOCD Live Watch

<div align="center">

[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.125.0-blue)](https://code.visualstudio.com/)
[![License](https://img.shields.io/badge/license-MIT-green)](https://opensource.org/licenses/MIT)

**Keil5 风格 Live Watch + RTT 实时波形 —— 嵌入式调试双通道方案**

</div>

---

## 架构

```
┌──────────────────────────────────────────────────────┐
│                   Live Watch 插件                     │
├─────────────────────┬────────────────────────────────┤
│   Telnet 通道 (树视图) │    RTT 通道 (波形窗口)          │
│   mdw 轮询 200ms     │    SEGGER_RTT 推送 ~μs 级      │
│   任意变量，零固件改动  │    需固件链接 RTT 库             │
└─────────────────────┴────────────────────────────────┘
```

## 特性

### 树视图（Telnet mdw）

- 全速运行时通过 AHB-AP 后台读取内存，CPU 不停机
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
- **通道管理** — SerialWork HSV 配色、点击通道标签显示/隐藏、实时值标签（3 位小数）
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
| `窗口` 输入框 | 直接填时间窗宽度 (ms)，即 X 缩放级别 |
| `暂停` | 冻结显示（后台继续缓存），图标在 `⏸`/`▶` 间切换 |
| `↺` | 复位：X 自动跟随 + Y 自动缩放 + 锚点比例回到 1.0 |
| `Y自动` / `跟随` | 两个状态按钮，按下（蓝色）表示已开启 |
| `刷新` 下拉框 | 实时切换 WebView 推送间隔（16~500ms） |

## 系统要求

| 组件 | 说明 |
|------|------|
| OpenOCD | 插件已内置 STM32C5 版本；也可通过设置覆盖为外部 OpenOCD |
| arm-none-eabi-gdb 或 gdb-multiarch | 系统 PATH 中可用（默认 arm-none-eabi-gdb，可通过设置 `openocdLiveWatch.gdbPath` 切换） |
| cortex-debug | 推荐配合使用（自动启动） |
| ELF 文件 | 编译时带 `-g` 调试信息 |
| SEGGER_RTT | RTT 波形功能需要（固件侧链接 `SEGGER_RTT.c`） |

### STM32C542 + CMSIS-DAP

OpenOCD 最新正式发布版仍是 0.12.0，系统包中没有 `stm32c5x.cfg`。官方 Gerrit 已有
STM32C5 的 target 与 STLDR flash 驱动补丁，但截至 2026-12 尚未进入正式发行版。
本插件已内置包含这些补丁的 xPack OpenOCD（Linux x64 / Windows x64），可直接调试和
烧录 STM32C542，不再依赖 EmberProbe 等外部插件下载运行时。

#### 插件托管启动

推荐让插件自己启动和复用 OpenOCD。在项目 `.vscode/settings.json` 中启用：

```json
{
  "openocdLiveWatch.port": 50002,
  "openocdLiveWatch.managedOpenOcd.autoStart": true
}
```

之后执行 `OpenOCD: Start Live Watch`：如果 50002 已有 OpenOCD，插件直接复用；如果没有，
插件会按需解压并使用内置 STM32C5 运行时，启用 CMSIS-DAP 兼容模式并加载
`target/stm32c5x.cfg`。调试结束时，仅停止由插件启动的进程，不会关闭外部 OpenOCD。

也可以从命令面板手动执行：

- `OpenOCD: Start Managed OpenOCD`
- `OpenOCD: Stop Managed OpenOCD`

默认关闭自动启动，避免与 cortex-debug 自己的调试服务争抢探针。托管相关设置：

| 设置 | 默认 | 说明 |
|------|------|------|
| `openocdLiveWatch.managedOpenOcd.autoStart` | `false` | Start Live Watch 时自动启动缺失的 OpenOCD |
| `openocdLiveWatch.managedOpenOcd.executable` | 空 | 留空使用内置 STM32C5 OpenOCD；指定后覆盖内置版本 |
| `openocdLiveWatch.managedOpenOcd.scriptsRoot` | 空 | 使用外部 executable 且无法自动推断时填写 |
| `openocdLiveWatch.managedOpenOcd.configFile` | 空 | 留空使用内置 `resources/stm32c5-managed.cfg` |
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

- 使用插件内置的 STM32C5 OpenOCD 和 scripts（或用户指定的外部版本）；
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

烧录复用当前 OpenOCD 的 Telnet 端口（默认 `50002`），不会重复启动第二个 OpenOCD 进程。
如果 Live Watch 或 RTT 正在运行，烧录前会暂停轮询避免命令互相干扰；如果使用“烧录并复位”且
之前正在监控，复位后会自动重新启动 Live Watch。烧录过程、校验和各阶段结果会显示在输出面板。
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

#### 内置 C5 OpenOCD 与版本替换

插件自带 Linux x64 和 Windows x64 的 STM32C5 OpenOCD 压缩包，位于
`resources/openocd/<platform>/openocd-runtime.tar.gz`。首次启动托管 OpenOCD、生成调试配置
或烧录时，插件会自动解压到 VS Code 插件 globalStorage 的
`runtimes/openocd-<platform>-<hash>` 目录，不依赖 EmberProbe。

如果解压缓存损坏，可执行命令面板中的：

```text
OpenOCD: 检查/修复内置 STM32C5 运行时
```

插件会校验可执行文件、`target/stm32c5x.cfg` 和 OpenOCD 版本，必要时重新解压。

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
  "openocdLiveWatch.pollInterval": 200,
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

### 4. RTT 波形（可选）

#### 固件集成

**第一步**：确保工程已链接 SEGGER_RTT 库（`SEGGER_RTT.c` / `SEGGER_RTT.h`）。

**第二步**：在 `main.c` 顶部添加：

```c
#include ".openocd-live-watch/rtt_watch_service.c"
```

**第三步**：在 `main()` 中初始化，并周期性更新：

```c
int main(void) {
    HAL_Init();
    // ...
    RTT_Watch_Init();

    while (1) {
        // 你的主循环代码...
        RTT_Watch_Update();   // 每次循环推送一次
        HAL_Delay(1);         // 或放 TIM 中断里
    }
}
```

**第四步**：Makefile 加一行 include path：

```makefile
CFLAGS += -I.openocd-live-watch
```

#### 性能调优

默认配置采用低 RAM 模式，RTT 静态占用约 0.9 KB：

```c
// SEGGER_RTT_Conf.h
#define BUFFER_SIZE_UP  512
#define BUFFER_SIZE_DOWN 16
```

生成的 RTT 服务使用 128 B 单行缓冲逐行推送，不再分配 4 KB 汇总缓冲。变量很多或
1ms 高频推送出现丢数据时，可把 `BUFFER_SIZE_UP` 调到 1024～4096：

```c
#define BUFFER_SIZE_UP  2048
```

如需覆盖时间戳源：

```c
// 覆盖时间戳源（可选，注意 TS: 单位必须是毫秒 ms）
#define RTT_GET_TICK()  ((uint32_t)((uint64_t)DWT->CYCCNT * 1000 / SystemCoreClock))  // ms
```

放硬件定时器中断里可避免 FreeRTOS 调度抖动：

```c
void TIM2_IRQHandler(void) {
    if (__HAL_TIM_GET_FLAG(&htim2, TIM_FLAG_UPDATE)) {
        __HAL_TIM_CLEAR_FLAG(&htim2, TIM_FLAG_UPDATE);
        RTT_Watch_Update();
    }
}
```

#### RTT 与文本通道互斥

波形运行时，插件会暂停 Live Watch 树视图使用的 Telnet `mdw` 文本轮询，避免两套
读取链路同时占用 SWD/RTT 带宽。当波形暂停、全部通道隐藏或波形窗口关闭后，文本轮询
会自动恢复。

固件侧新增推送位图 `rtt_watch_enabled_flags`：

- 点击波形通道可暂停该变量的 RTT 推送与显示，再次点击恢复。
- 点击通道右侧 `x` 会取消变量；插件同步清除对应推送位。
- 全部通道暂停/取消时，固件不再发送 RTT 波形，插件改回 Telnet 文本轮询。
- 旧固件仍可使用，但需要重新生成并烧录固件后才能使用单变量推送开关。

#### 插件侧

1. 展开树视图叶子变量 → 右键 → `Add to Waveform`
2. 点击 Live Watch 面板标题栏 `▶ Start RTT`
3. 波形窗口自动弹出，实时绘图
4. 鼠标滚轮缩放、拖拽平移，`⏸/▶` 暂停，`⬇CSV` 导出（完整操作见上方「波形窗口操作速查」）
5. 波形卡顿/不流畅时，用工具栏「刷新」下拉框调小间隔（如 33ms/50ms），或在设置里改 `openocdLiveWatch.rtt.waveformRefreshMs`

## 配置项

| 配置 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `openocdLiveWatch.port` | number | 50002 | OpenOCD Telnet 端口 |
| `openocdLiveWatch.elfPath` | string | — | ELF 路径，支持目录自动检测 |
| `openocdLiveWatch.pollInterval` | number | 200 | Telnet 轮询间隔 (ms) |
| `openocdLiveWatch.adapterSpeed` | number | 0 | SWD 时钟 (kHz)，0=不改动 |
| `openocdLiveWatch.rtt.enabled` | boolean | true | `Start Live Watch` 时若为 true 且已配置波形变量，自动检测并启动 RTT 通道 |
| `openocdLiveWatch.rtt.pollInterval` | number | 1 | OpenOCD RTT 轮询间隔 (ms) |
| `openocdLiveWatch.rtt.serverPort` | number | 50003 | RTT TCP 服务器端口 |
| `openocdLiveWatch.rtt.waveformMaxPoints` | number | 5000 | 波形每变量最大缓存点 (100-50000) |
| `openocdLiveWatch.rtt.waveformRefreshMs` | number | 100 | 波形刷新推送间隔 (ms)，越小越流畅，受数据到达率限制 (16-1000) |

## 命令

| 命令 | 说明 |
|------|------|
| `OpenOCD: Start Live Watch` | 启动 Telnet 监控 |
| `OpenOCD: Start RTT Channel` | 手动启动 RTT 通道 |
| `OpenOCD: 烧录固件` | 烧录当前 ELF 并校验，不复位 |
| `OpenOCD: 烧录并复位` | 烧录并校验后执行 `reset run` |
| `OpenOCD: 检查/修复内置 STM32C5 运行时` | 解压、校验或修复插件内置 OpenOCD |
| `OpenOCD: RTT Waveform` | 打开/切换波形窗口 |
| `OpenOCD: Load Variables Offline` | 离线加载变量列表（无需调试会话） |
| `Add to Waveform` | 右键叶子变量加入波形 |
| `Add to Live Watch` | 右键变量名加入监控 |
| `Edit Value` | 修改变量内存值（常驻编辑框，回车写入后可连续输入，Esc 关闭） |

## RTT 数据格式

```
TS:1234567890              ← MCU 时间戳，单位必须是毫秒 (ms)
LW:g_counter=42            ← 变量名=值
LW:g_state=1               ← 枚举/整数
LWF:g_voltage=40533333     ← 浮点：IEEE-754 位模式的十六进制，由插件解码
```

> 时间戳 `TS:` 单位固定为毫秒。若自定义 `RTT_GET_TICK()`，请确保返回毫秒值。
> 插件侧 X 轴刻度、光标读数、双击标记都显示**绝对时间**（`TS:` 的毫秒值，窗口跨度大时自动显示为秒）。
> CSV 导出的第一列是 `Time(ms)`，内容为相对首个采样点的毫秒数。
> 浮点用 `LWF:` + 8 位十六进制（位模式）传输，避免 newlib-nano 未启用 `-u _printf_float` 时 `%f`/`%g` 输出为空。

固件侧默认用 `HAL_GetTick()`，可在编译选项中覆盖：

```c
#define RTT_GET_TICK() (xTaskGetTickCount() * portTICK_PERIOD_MS)
```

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

## 故障排查

| 现象 | 可能原因 | 解决 |
|------|----------|------|
| 波形不更新 | 没点 `▶ Start RTT` | 手动点击启动 |
| 波形显示"等待数据" | 固件未调用 `RTT_Watch_Update()` | 检查 `main()` 或中断 |
| RTT 3 秒超时 | 固件未重新编译 | `make clean && make` |
| 波形出现阶梯 | 两次推送间隔 > 200ms | 自动断开连线，正常 |
| 高频时丢数据 | 仍是旧文本固件或 RTT 缓冲过小 | 使用性能版重新生成并烧录固件；确认 `[RTT BIN]` 日志已出现，且 `BUFFER_SIZE_UP=4096` |
| 浮点波形无数据、值为空 | 旧版文本固件受 newlib-nano 浮点 printf 影响 | 使用性能版重新生成并烧录固件；LWB1 直接传 IEEE-754 原始位，不依赖 printf |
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
  `dist/extension.js`、`resources/stm32c5-managed.cfg`、`resources/openocd/**`（Linux/Windows C5 运行时）、
  `tools/start-stm32c5-openocd.sh`、`RTT/**`（固件侧参考源码）；
  `src/`、`node_modules/`、`**/*.map`、`.vscode/` 等均被排除。
- 入口文件由 esbuild 产出，`package.json` 的 `main` 指向 `./dist/extension.js`；**不要**把 `dist/` 加进
  `.vscodeignore`，否则打包一定失败。
- 版本号：`package.json` 里的 `version` 决定 vsix 文件名。升级版本号用
  `npm version patch --no-git-tag-version`（只改 `package.json`，不建 tag、不校验 git 工作区），
  然后再 `vsce package --no-dependencies`。
- 当前 `package.json` 未设置 `publisher`，因此本地安装的扩展 ID 是
  `undefined.openocd-live-watch`（本地使用无影响）；若要发布到 Marketplace 需补上 `publisher` 字段。
- 安装/升级后建议 `Developer: Reload Window`，确保新前端（WebView）生效。

## License

MIT

插件内置的 OpenOCD 二进制及其依赖按各自许可证分发（OpenOCD 为 GPL-2.0-or-later），
详见 `resources/openocd/README.md` 和各压缩包内的 `distro-info/licenses/`。
