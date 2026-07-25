OpenOCD Live Watch

OpenOCD Live Watch 是一款专为嵌入式开发者打造的 VS Code 插件，旨在将 Keil5 经典的 "Live Watch" (实时监控) 体验带入 VS Code。它允许你在单片机全速运行的情况下，实时查看、修改全局变量，并支持结构体、数组的树状展开。
特性

    Keil 级实时监控：基于 OpenOCD Telnet 接口，低延迟刷新变量数据，不占用系统总线，不影响 MCU 运行。

    智能数据解析：利用 GDB 自动解析 ELF 文件，支持显示变量真实数据类型（int, float, enum 等）。

    枚举支持：自动将枚举数值翻译为对应的枚举名称 (如 2 -> [STATE_RUN])。

    树状视图：支持结构体 (Struct) 和数组 (Array) 的递归展开。

    操作简便：

        支持鼠标拖拽代码编辑器中的变量名直接添加到监控面板。

        支持右键菜单 ("Add to Live Watch") 快速添加。

        支持在面板中直接双击修改变量值。

    工程级持久化：自动将添加的监控变量保存到 .vscode/settings.json 中，无需每次调试重新添加。

Requirements

为了正常使用此插件，请确保系统满足以下条件：

    OpenOCD：已安装并配置在环境中。

    ARM 交叉编译工具链：系统 PATH 中必须包含 arm-none-eabi-gdb（用于解析 ELF 文件符号）。

    调试环境：此插件通常与 cortex-debug 配合使用（插件会自动检测调试会话并启动）。

Extension Settings

此插件包含以下配置项（请在 VS Code 设置中搜索 Openocd Live Watch）：

    openocdLiveWatch.port: OpenOCD 的 Telnet 端口（默认 50002，通常由 cortex-debug 动态分配）。

    openocdLiveWatch.elfPath: 你的工程 .elf 文件绝对路径（支持 ${workspaceFolder} 变量）。

    openocdLiveWatch.variables: 当前工作区已保存的监控变量列表（通常由插件自动维护）。

如何使用

    配置路径：在设置中填入你的工程 .elf 文件路径。

    启动调试：使用 cortex-debug 启动单片机调试。

    添加变量：

        在源码编辑器中选中变量名，右键点击 "Add to Live Watch"。

        或者将变量名直接拖拽到左侧 "Live Watch" 面板中。

        或者点击面板顶部的 + 号手动输入。

    实时监控：变量添加后，面板将自动开始刷新数据。

    修改数据：点击变量右侧的 ✏️ 图标即可修改内存中的值。

已知问题

    指针链表目前不支持自动解引用，需手动输入强制类型转换表达式（如 ((struct Node *)0x20001048)）进行监控。

    如果无法解析变量，请确保工程已经成功编译且包含调试信息（-g 编译选项）。

Release Notes

1.0.1

    elf文件自动检测

    初步稳定版本发布。

    优化了基于 OpenOCD Telnet 的实时数据传输。

    集成了 GDB 符号解析，支持数据类型、结构体、枚举解析。

    支持右键菜单添加、拖拽添加、数据编辑与持久化存储。


1.0.0

    初步版本发布。

    实现了基于 OpenOCD Telnet 的实时数据传输。

    集成了 GDB 符号解析，支持数据类型、结构体、枚举解析。

    支持右键菜单添加、拖拽添加、数据编辑与持久化存储。

Enjoy!
如果你在使用过程中有任何建议或发现 Bug，欢迎提交 Issue。