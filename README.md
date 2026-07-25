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
- 实时 Canvas 折线图，支持多变量叠加
- **时间轴** — X 轴显示 MCU 端时间戳
- **缩放平移** — 滚轮缩放，拖拽平移
- **鼠标游标** — 鼠标悬停显示精确值和时戳
- **暂停/继续** — 冻结波形分析，后台持续缓存
- **CSV 导出** — 一键下载完整数据集
- **固件配置自动生成** — 插件输出 `rtt-watch.h`，固件 `#include` 即可

## 系统要求

| 组件 | 说明 |
|------|------|
| OpenOCD | 已安装，开启 Telnet 端口 |
| arm-none-eabi-gdb | 系统 PATH 中可用 |
| cortex-debug | 推荐配合使用（自动启动） |
| ELF 文件 | 编译时带 `-g` 调试信息 |
| SEGGER_RTT | RTT 波形功能需要（固件侧链接 `SEGGER_RTT.c`） |

## 快速开始

### 1. 配置

```json
{
  "openocdLiveWatch.elfPath": "${workspaceFolder}/build/project.elf",
  "openocdLiveWatch.port": 50002,
  "openocdLiveWatch.pollInterval": 200
}
```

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

1ms 高频推送需要：

```c
// SEGGER_RTT_Conf.h
#define BUFFER_SIZE_UP  8192   // 加大 RTT 环形缓冲

// 覆盖时间戳源（可选）
#define RTT_GET_TICK()  (DWT->CYCCNT / (SystemCoreClock / 1000000))  // μs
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

#### 插件侧

1. 展开树视图叶子变量 → 右键 → `Add to Waveform`
2. 点击 Live Watch 面板标题栏 `▶ Start RTT`
3. 波形窗口自动弹出，实时绘图
4. 鼠标滚轮缩放，拖拽平移，`⏯` 暂停，`⬇ CSV` 导出

## 配置项

| 配置 | 类型 | 默认 | 说明 |
|------|------|------|------|
| `openocdLiveWatch.port` | number | 50002 | OpenOCD Telnet 端口 |
| `openocdLiveWatch.elfPath` | string | — | ELF 路径，支持目录自动检测 |
| `openocdLiveWatch.pollInterval` | number | 200 | Telnet 轮询间隔 (ms) |
| `openocdLiveWatch.adapterSpeed` | number | 0 | SWD 时钟 (kHz)，0=不改动 |
| `openocdLiveWatch.rtt.enabled` | boolean | true | 是否启用 RTT 通道 |
| `openocdLiveWatch.rtt.pollInterval` | number | 1 | OpenOCD RTT 轮询间隔 (ms) |
| `openocdLiveWatch.rtt.serverPort` | number | 50003 | RTT TCP 服务器端口 |
| `openocdLiveWatch.rtt.waveformMaxPoints` | number | 5000 | 波形每变量最大缓存点 (100-50000) |

## 命令

| 命令 | 说明 |
|------|------|
| `OpenOCD: Start Live Watch` | 启动 Telnet 监控 |
| `OpenOCD: Start RTT Channel` | 手动启动 RTT 通道 |
| `OpenOCD: RTT Waveform` | 打开/切换波形窗口 |
| `OpenOCD: Load Variables Offline` | 离线加载变量列表（无需调试会话） |
| `Add to Waveform` | 右键叶子变量加入波形 |
| `Add to Live Watch` | 右键变量名加入监控 |
| `Edit Value` | 修改变量内存值 |

## RTT 数据格式

```
TS:1234567890              ← MCU 时间戳 (ms)
LW:g_counter=42            ← 变量名=值
LW:g_voltage=3.300000      ← 浮点
LW:g_state=1               ← 枚举/整数
```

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
| `float` | 6 位有效数字 | 去尾随零 |
| `enum` | `值 [枚举名]` | 自动映射 |
| `struct`/`union` | 可递归展开 | 支持 packed、typedef |
| `array` | 可展开 (最多 100) | |
| `pointer` | 自动解引用 | 指向类型可展开 |

## 已知限制

- 变量名不能包含 `[` `]`（数组元素请展开数组名查看）
- `double` 暂不支持
- RTT 需要固件编译链接 `SEGGER_RTT`
- DAP 通道暂不可用（cortex-debug 的 GDB 通道不支持目标运行时读内存）

## 故障排查

| 现象 | 可能原因 | 解决 |
|------|----------|------|
| 波形不更新 | 没点 `▶ Start RTT` | 手动点击启动 |
| 波形显示"等待数据" | 固件未调用 `RTT_Watch_Update()` | 检查 `main()` 或中断 |
| RTT 3 秒超时 | 固件未重新编译 | `make clean && make` |
| 波形出现阶梯 | 两次推送间隔 > 200ms | 自动断开连线，正常 |
| 高频时丢数据 | `BUFFER_SIZE_UP` 太小 | 改 SEGGER_RTT_Conf.h → 8192 |
| Telnet 正常但变量不更新 | ELF 无调试信息 | 编译加 `-g` |
| 点击多次 RTT 启动后波形乱 | 旧连接未清理 | 点击时自动清缓存 |

## 构建

```bash
npm install
npm run compile
```

## License

MIT
