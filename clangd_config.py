#!/usr/bin/env python3
import json
import os
import re
import sys
from pathlib import Path

# =============================================================================
# 可配置参数（按需修改本区域即可，无需改动下方逻辑）
# =============================================================================

# 调试探针类型，与 DEFAULT_OPENOCD_INTERFACE 配套使用。常用值：
#   "cmsis-dap"  DAPLink / CMSIS-DAP 调试器
#   "stlink"     ST-LINK 调试器
#   "jlink"      J-Link 调试器
DEFAULT_DEBUG_PROBE = "cmsis-dap"

# OpenOCD 调试器接口配置文件（相对 /usr/share/openocd/scripts 的路径），
# 需要与 DEFAULT_DEBUG_PROBE 对应，例如：
#   "interface/cmsis-dap.cfg"
#   "interface/stlink.cfg"
#   "interface/jlink.cfg"
DEFAULT_OPENOCD_INTERFACE = "interface/cmsis-dap.cfg"

# OpenOCD 目标芯片配置文件（相对 /usr/share/openocd/scripts 的路径）。
# 例如 STM32H7 系列用 "target/stm32h7x.cfg"，F4 用 "target/stm32f4x.cfg"。
DEFAULT_OPENOCD_TARGET = "target/stm32h7x.cfg"

# OpenOCD 可执行文件的完整路径。
DEFAULT_OPENOCD_PATH = "/usr/bin/openocd"

# clangd 查询系统头文件路径时使用的编译器（对应 clangd 的 --query-driver）。
# CubeMX/HAL 代码会 #include <math.h>，该头文件在 arm-none-eabi-gcc 的
# sysroot 中，clangd 默认找不到；改成你实际使用的 arm-none-eabi-gcc 路径。
DEFAULT_QUERY_DRIVER = "/usr/bin/arm-none-eabi-gcc"


def load_jsonc(path: Path) -> dict:
    if not path.exists():
        return {}

    text = path.read_text(encoding="utf-8")
    text = re.sub(r"//.*", "", text)
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    text = re.sub(r",(\s*[}\]])", r"\1", text)
    return json.loads(text)


def _to_workspace_path(path: str) -> str:
    return path.replace(os.getcwd(), "${workspaceFolder}") if os.getcwd() in path else path


def discover_compile_commands(root: Path):
    candidates = []

    env_build = os.environ.get("CLANGD_BUILD_DIR")
    if env_build:
        candidates.append(Path(env_build) / "compile_commands.json")

    candidates.extend([
        root / "compile_commands.json",
        root / "build" / "compile_commands.json",
        root / "build" / "Debug" / "compile_commands.json",
        root / "build" / "Release" / "compile_commands.json",
    ])

    build_dirs = [
        root / "build",
        root / "build" / "Debug",
        root / "build" / "Release",
    ]
    for build_dir in build_dirs:
        if build_dir.exists():
            for child in sorted(build_dir.iterdir()):
                if child.is_dir() and (child / "compile_commands.json").exists():
                    candidates.append(child / "compile_commands.json")

    seen = set()
    for candidate in candidates:
        resolved = candidate.resolve() if candidate.exists() else candidate
        if resolved in seen:
            continue
        seen.add(resolved)
        if candidate.exists():
            return candidate
    return None


def parse_compile_commands(path: Path):
    if not path or not path.exists():
        return {"defines": [], "include_paths": [], "compile_flags": [], "compiler": ""}

    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"Failed to parse {path}: {exc}", file=sys.stderr)
        return {"defines": [], "include_paths": [], "compile_flags": [], "compiler": ""}

    defines = []
    include_paths = []
    compile_flags = []
    compiler = ""

    for entry in data:
        if not isinstance(entry, dict):
            continue
        command = entry.get("command", "")
        if not command:
            continue
        tokens = re.findall(r"(?:\S+)", command)
        if not compiler and tokens:
            compiler = tokens[0]
        for token in tokens:
            if token.startswith("-D"):
                defines.append(token[2:])
            elif token.startswith("-I") and len(token) > 2:
                include_paths.append(token[2:])
            elif token.startswith("-m") or token.startswith("-f") or token.startswith("-O"):
                compile_flags.append(token)

    return {
        "defines": sorted(set(defines)),
        "include_paths": sorted(set(include_paths)),
        "compile_flags": sorted(set(compile_flags)),
        "compiler": compiler,
    }


def discover_cmake_config(root: Path):
    candidates = [
        root / "CMakeLists.txt",
        root / "cmake" / "CMakeLists.txt",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    return None


def extract_cmake_flags(path: Path):
    if not path or not path.exists():
        return {"defines": [], "include_paths": []}

    text = path.read_text(encoding="utf-8", errors="ignore")
    defines = re.findall(r"add_definitions\((.*?)\)", text, flags=re.S)
    include_paths = re.findall(r"include_directories\((.*?)\)", text, flags=re.S)
    result = []
    for block in defines:
        result.extend(re.findall(r"-D\w+", block))
    include_result = []
    for block in include_paths:
        include_result.extend(re.findall(r"\$\{[^}]+\}|[^\s]+", block))

    return {
        "defines": sorted(set(result)),
        "include_paths": sorted(set(include_result)),
    }


def load_profiles(path: Path) -> dict:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"Failed to parse profiles {path}: {exc}", file=sys.stderr)
        return {}


def detect_elf(root: Path) -> str:
    candidates = [
        root / "build" / "Debug" / "111.elf",
        root / "build" / "Release" / "111.elf",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate.relative_to(root)).replace(os.sep, "/")

    build_dir = root / "build"
    if build_dir.exists():
        matches = sorted(build_dir.glob("**/*.elf"))
        if matches:
            return str(matches[0].relative_to(root)).replace(os.sep, "/")

    return "build/Debug/111.elf"


def detect_target_from_ioc(root: Path) -> str:
    ioc_files = sorted(root.glob("*.ioc"))
    if ioc_files:
        text = ioc_files[0].read_text(encoding="utf-8", errors="ignore").lower()
        if "stm32h723" in text or "stm32h7" in text:
            return "stm32h7x.cfg"
        if "stm32f4" in text:
            return "stm32f4x.cfg"
        if "stm32f1" in text:
            return "stm32f1x.cfg"
        if "stm32l4" in text:
            return "stm32l4x.cfg"
    return "stm32h7x.cfg"


def build_launch_config(root: Path | None = None) -> str:
    root = root or Path(__file__).resolve().parent
    probe = DEFAULT_DEBUG_PROBE
    interface_cfg = DEFAULT_OPENOCD_INTERFACE
    target_cfg = detect_target_from_ioc(root)

    if not interface_cfg.startswith("interface/"):
        interface_cfg = f"interface/{interface_cfg}"
    if not target_cfg.startswith("target/"):
        target_cfg = f"target/{target_cfg}"

    if os.environ.get("OPENOCD_INTERFACE"):
        interface_cfg = os.environ.get("OPENOCD_INTERFACE")
    if os.environ.get("OPENOCD_TARGET"):
        target_cfg = os.environ.get("OPENOCD_TARGET")

    config = {
        "version": "0.2.0",
        "configurations": [
            {
                "name": f"Debug with OpenOCD ({probe})",
                "type": "cortex-debug",
                "request": "launch",
                "cwd": "${workspaceFolder}",
                "executable": detect_elf(root),
                "servertype": "openocd",
                "serverpath": DEFAULT_OPENOCD_PATH,
                "searchDir": ["/usr/share/openocd/scripts"],
                "configFiles": [
                    interface_cfg,
                    target_cfg,
                ],
                "runToEntryPoint": "main",
                "showDevDebugOutput": "none",
            }
        ],
    }

    target_name = target_cfg[7:] if target_cfg.startswith("target/") else target_cfg
    header_lines = [
        "// Manual debug overrides:",
        f"//   probe: {probe}      // change DEFAULT_DEBUG_PROBE in clangd_config.py",
        f"//   target: {target_name}  // change DEFAULT_OPENOCD_TARGET in clangd_config.py",
        "//   interface: interface/cmsis-dap.cfg  // change DEFAULT_OPENOCD_INTERFACE in clangd_config.py",
        "//   openocd path: /usr/bin/openocd  // change DEFAULT_OPENOCD_PATH in clangd_config.py",
        "",
    ]
    return "\n".join(header_lines) + json.dumps(config, indent=4) + "\n"


def write_launch_json(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def build_settings() -> dict:
    root = Path(__file__).resolve().parent
    workspace = "${workspaceFolder}"
    profiles = load_profiles(root / "clangd_profiles.json")
    profile_name = os.environ.get("CLANGD_PROFILE", "")
    profile = profiles.get(profile_name, {}) if profile_name else {}
    if not profile:
        profile = profiles.get("default", {})

    compile_commands = discover_compile_commands(root)
    if compile_commands:
        parsed = parse_compile_commands(compile_commands)
        include_flags = [f"-I{p.replace(str(root), workspace)}" for p in parsed["include_paths"] if p]
        define_flags = [f"-D{d}" for d in parsed["defines"] if d]
        extra_flags = [f for f in parsed["compile_flags"] if f not in {"-g", "-O0", "-O2", "-O3"}]
        flags = define_flags + extra_flags + include_flags
        if profile.get("fallbackFlags"):
            profile_flags = [f for f in profile["fallbackFlags"] if f not in define_flags]
            flags = profile_flags + flags
        compile_commands_dir = str(compile_commands.parent).replace(str(root), workspace)
        flags.append(f"--compile-commands-dir={compile_commands_dir}")
        query_driver = parsed.get("compiler") or DEFAULT_QUERY_DRIVER
        return {
            "clangd.fallbackFlags": flags,
            "clangd.arguments": [
                f"--compile-commands-dir={compile_commands_dir}",
                f"--query-driver={query_driver}",
            ],
        }

    cmake_file = discover_cmake_config(root)
    if cmake_file:
        parsed = extract_cmake_flags(cmake_file)
        include_flags = [f"-I{p.replace(str(root), workspace)}" for p in parsed["include_paths"] if p and not p.startswith("$")]
        define_flags = [f"-D{d.lstrip('-D')}" for d in parsed["defines"] if d]
        flags = define_flags + include_flags
        flags.append(f"--compile-commands-dir={workspace}/build/Debug")
        return {
            "clangd.fallbackFlags": flags,
            "clangd.arguments": [
                f"--compile-commands-dir={workspace}/build/Debug",
                f"--query-driver={DEFAULT_QUERY_DRIVER}",
            ],
        }

    flags = [
        "-DDEBUG",
        "-DSTM32H723xx",
        "-DUSE_HAL_DRIVER",
        "-DUSE_PWR_LDO_SUPPLY",
        "-mcpu=cortex-m7",
        "-mfpu=fpv5-d16",
        "-mfloat-abi=hard",
        f"-I{workspace}",
        f"-I{workspace}/System",
        f"-I{workspace}/Core/Inc",
        f"-I{workspace}/Drivers/STM32H7xx_HAL_Driver/Inc",
        f"-I{workspace}/Drivers/STM32H7xx_HAL_Driver/Inc/Legacy",
        f"-I{workspace}/Drivers/CMSIS/Device/ST/STM32H7xx/Include",
        f"-I{workspace}/Drivers/CMSIS/Include",
        f"-I{workspace}/Drivers/CMSIS/Core/Include",
        f"--compile-commands-dir={workspace}/build/Debug",
    ]
    if profile.get("fallbackFlags"):
        profile_flags = [f for f in profile["fallbackFlags"] if f not in flags]
        flags = profile_flags + flags
    return {
        "clangd.fallbackFlags": flags,
        "clangd.arguments": [
            f"--compile-commands-dir={workspace}/build/Debug",
            f"--query-driver={DEFAULT_QUERY_DRIVER}",
        ],
    }


def write_settings(settings_path: Path, settings: dict) -> None:
    settings_path.parent.mkdir(parents=True, exist_ok=True)

    if settings_path.exists():
        current = load_jsonc(settings_path)
    else:
        current = {}

    current.update(settings)

    with settings_path.open("w", encoding="utf-8") as f:
        json.dump(current, f, indent=2, ensure_ascii=False)
        f.write("\n")


def main() -> int:
    root = Path(__file__).resolve().parent
    settings_path = root / ".vscode" / "settings.json"
    settings = build_settings()
    write_settings(settings_path, settings)
    print(f"Wrote settings to {settings_path}")

    launch_path = root / ".vscode" / "launch.json"
    launch_content = build_launch_config(root)
    write_launch_json(launch_path, launch_content)
    print(f"Wrote launch config to {launch_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
