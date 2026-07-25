# OpenOCD Live Watch

<div align="center">

[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.125.0-blue)](https://code.visualstudio.com/)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**将 Keil5 经典的 Live Watch 实时监控体验带入 VS Code**

</div>

---

## 简介

OpenOCD Live Watch 是一款专为嵌入式开发者打造的 VS Code 插件。它在单片机**全速运行**的情况下，通过 OpenOCD Telnet 接口实时读取内存，并利用 `arm-none-eabi-gdb` 解析 ELF 调试信息，以可展开的树状视图显示全局变量、结构体、数组和枚举。

## 特性

- **Keil 级实时监控** — 通过 OpenOCD Telnet 接口低延迟刷新变量数据，CPU 不停机
- **智能数据解析** — 利用 GDB 自动解析 ELF 文件，识别并正确显示 `int`/`short`/`float`/`enum` 等类型
- **有符号类型** — `int8_t`/`int16_t`/`int32_t`/`short` 正确显示负数
- **浮点数** — `float` 以 6 位有效数字自然显示，不显示多余的尾随零
- **枚举支持** — 自动将枚举数值翻译为枚举名称（如 `2` → `2 [STATE_RUN]`）
- **树状视图** — 支持结构体 (`struct`)、联合体 (`union`)、`typedef` 别名、数组 (`[]`) 的递归展开
- **嵌套 packed 结构体** — `__attribute__((packed))` 嵌套结构体正常展开
- **智能查询** — 展开时自动解析子成员，仅查询叶子变量和已展开节点，收回后自动停止查询，降低通信负载
- **轮询节流** — 大量变量自动分批查询，防止 OpenOCD 超载
- **操作简便**：
  - 鼠标拖拽变量名到面板直接添加
  - 右键菜单 "Add to Live Watch" 快速添加
  - 双击变量值直接修改内存
- **工程级持久化** — 监控变量保存至 `.vscode/openocd-watch.json`（独立文件，不污染 `settings.json`），下次调试无需重新添加
- **自动启动** — 与 `cortex-debug` 联动，调试启动后自动开始监控

## 系统要求

| 组件 | 说明 |
|------|------|
| **OpenOCD** | 已安装并正确配置，开启 Telnet 服务 |
| **arm-none-eabi-gdb** | 系统 `PATH` 中可用，用于解析 ELF 符号 |
| **cortex-debug** | 推荐配合使用（插件自动检测并启动监控） |
| **ELF 文件** | 编译时需包含调试信息（`-g` 选项） |

## 配置项

在 VS Code 设置中搜索 `openocdLiveWatch`：

| 配置项 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| `openocdLiveWatch.port` | `number` | `50002` | OpenOCD Telnet 端口 |
| `openocdLiveWatch.elfPath` | `string` | `""` | ELF 文件路径，支持 `${workspaceFolder}` 变量。也可指向目录，插件自动选择最新 `.elf`/`.out` |
| `openocdLiveWatch.pollInterval` | `number` | `200` | 内存轮询间隔（ms）。最低 50ms，低于 100ms 请谨慎（可能加重 OpenOCD 负载） |

## 使用方法

### 1. 配置路径

在 VS Code 设置中填入 `openocdLiveWatch.elfPath`，指向你的工程 `.elf` 文件：

```json
{
  "openocdLiveWatch.elfPath": "${workspaceFolder}/build/your_project.elf"
}
```

### 2. 启动调试

使用 `cortex-debug` 启动单片机调试会话，插件会自动连接 OpenOCD Telnet 并开始监控。

也可手动执行命令：`Ctrl+Shift+P` → `OpenOCD: Start Live Watch`

### 3. 添加变量

| 方式 | 操作 |
|------|------|
| **右键添加** | 编辑器选中变量名 → 右键 → **Add to Live Watch** |
| **拖拽添加** | 选中变量名 → 拖拽到左侧 **Live Watch** 面板 |
| **手动添加** | 点击面板标题栏的 **+** 按钮 → 输入变量名 |

### 4. 展开查看

点击结构体/数组左侧的 `▸` 展开子成员。展开的成员自动加入实时监控，收回后自动停止。

### 5. 修改数据

点击变量右侧的 **✏️** 图标，输入新值可直接修改 MCU 内存。

### 6. 团队协作

监控变量保存在 `.vscode/openocd-watch.json` 中。建议将该文件加入 `.gitignore`（个人变量列表），或提交到仓库（团队共享变量列表）。

## 面板操作一览

| 图标 | 操作 | 说明 |
|------|------|------|
| `+` | 添加变量 | 手动输入全局变量名 |
| ✏️ | 编辑值 | 修改当前变量的内存值 |
| 🗑️ | 删除变量 | 移除变量，同时从持久化列表清除 |

## 支持的类型

| C 类型 | 显示 | 说明 |
|--------|------|------|
| `int` / `int32_t` | 十进制（有符号） | 自动符号扩展 |
| `uint32_t` / `unsigned int` | 十进制（无符号） | |
| `short` / `int16_t` | 十进制（有符号） | 自动符号扩展 |
| `uint16_t` | 十进制（无符号） | |
| `int8_t` | 十进制（有符号） | 自动符号扩展 |
| `uint8_t` | 十进制（无符号） | |
| `float` | 6 位有效数字 | 去尾随零，`0` 不显示 `-0` |
| `enum` | `值 [枚举名]` | 自动映射枚举值 |
| `struct` / `union` | 可展开 | 支持嵌套和 `typedef` |
| `array` | 可展开（最多 100 项） | 数组索引显示 |
| `pointer` | 自动解引用 | 指针指向的类型可展开 |

## 已知问题

- 变量名不能包含 `[` `]`（数组元素请添加数组名后展开查看）
- 函数指针成员在结构体展开时自动过滤（不可读取）
- 如变量始终显示 "Not Found"，请确认 ELF 文件包含调试信息（编译时带 `-g` 选项）
- `double` 类型暂不支持（跨 8 字节读取需特殊处理）

## Release Notes

### 1.0.3

- **持久化隔离** — 变量列表从 `settings.json` 迁移至 `.vscode/openocd-watch.json`，不再污染工作区配置
- 新增 `pollInterval` 配置项，轮询间隔可设（最低 50ms，默认 200ms）
- 新增有符号类型符号扩展，`short` / `int16_t` 负数正常显示
- 新增浮点数优化显示（6 位有效数字，去尾随零）
- 优化结构体解析：支持嵌套 packed 结构体、typedef 别名展开
- 优化 `extractBytes` 修复负数 float 的 hex 截断问题
- 优化监控策略：仅查询已展开节点的叶子变量，收回后自动停止
- 优化通信：4 字节对齐地址去重合并，批量命令一次写入
- 优化刷新：50ms 防抖避免 TCP 分包导致连续重绘
- 优化轮询：大量变量自动分批查询（每周期最多 30 个地址）

### 1.0.2

- 新增指针链表支持
- 优化通信逻辑

### 1.0.1

- ELF 文件自动检测（目录下自动选最新 `.elf`/`.out`）
- 初步稳定版本

### 1.0.0

- 初始版本
- 基于 OpenOCD Telnet 的实时数据传输
- GDB 符号解析：数据类型、结构体、枚举
- 右键菜单添加、拖拽添加、数据编辑与持久化存储

## 构建

```bash
npm install
npm run compile
```

## License

MIT

---

**Enjoy!** 如果你在使用过程中有任何建议或发现 Bug，欢迎提交 Issue。
