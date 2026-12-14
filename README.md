# BlockBench-MCP

A local, headless MCP server for creating, editing, previewing and exporting Blockbench models.

让 Codex 或其他支持 **MCP stdio** 的 Agent 在本机建模。用自然语言描述模型，Agent 可以创建分组和方块、添加贴图、渲染 PNG，再把结果保存为可继续编辑的 `.bbmodel` 或导出为 GLB。

<p align="center">
  <img src="docs/pip.png" width="320" alt="用 BlockBench-MCP 创建并渲染的黄色机器人 Pip，正抬手打招呼">
  <br>
  <em>Pip · 54 个方块 · 6 个分组 · 8 张内嵌贴图</em>
</p>

[快速开始](#快速开始) · [接入其他客户端](#接入其他客户端) · [工具一览](#工具一览) · [调用示例](#调用示例) · [常见问题](#常见问题)

**无需启动桌面版，也不需要安装 Blockbench 插件。** 服务使用 Playwright 在无头浏览器里运行本地构建的 Blockbench 5.2.4 Web 版，调用 Blockbench 自带的模型、渲染和导出 API。每次操作都从磁盘读取项目，不会接管桌面窗口或读取未保存的编辑。

## 快速开始

以下流程已在 **Windows x64 + PowerShell 7 + Node.js 22 + Microsoft Edge** 上验证。还需要 Git、npm、curl、tar，以及支持 WebGL 的环境。若要自动注册到 Codex，请先安装 Codex CLI。

### 1. 下载并构建

```powershell
git clone https://github.com/Equation1337/BlockBench-MCP.git
cd BlockBench-MCP
npm ci --ignore-scripts
npm run setup
```

首次构建需要联网。[构建脚本](scripts/setup.mjs) 下载[固定版本的 Blockbench 源码](https://github.com/JannisX11/blockbench/tree/a9603c8f144de07ef2fad03102fe0ef648ff014e)，校验 SHA-256，再把 Web 运行时放到 `.runtime/`。该目录不随仓库分发。之后建模不需要访问在线编辑器。

### 2. 试跑示例

```powershell
npm run demo
```

[示例脚本](scripts/demo.mjs) 通过 MCP 创建上图中的 Pip，重新打开项目并检查方块数量，随后渲染和导出。默认在 `%USERPROFILE%\Documents\Blockbench-MCP` 生成：

| 文件 | 用途 |
| --- | --- |
| `Pip.bbmodel` | 在 Blockbench 桌面版继续编辑 |
| `Pip.png` | 640 × 640 透明背景预览图 |
| `Pip.glb` | 含贴图的二进制 glTF 模型 |

再次运行不会自动覆盖原文件。只有在确认可以替换这三个示例文件时，才使用 `npm run demo -- --overwrite`。

### 3. 接入 Codex

在仓库根目录运行：

```powershell
.\scripts\install.ps1
codex mcp get blockbench
node scripts/verify-codex.mjs
```

安装脚本会在 `%LOCALAPPDATA%\Programs\blockbench-mcp` 建立独立运行副本，并注册名为 `blockbench` 的 stdio 服务。验证脚本通过 Codex App Server 检查能否发现全部 7 个工具。若已有会话看不到新工具，重启 Codex 后打开新对话。

**可以直接对 Agent 说：**

> 用 blockbench 检查 Pip.bbmodel，把头顶的红色信号灯改成冰蓝色。另存为 Pip-Ice.bbmodel，不改原文件。给我一张 768 像素的斜视预览，再导出 Pip-Ice.glb。

也可以从零开始：

> 用 blockbench 创建一座红白相间的低多边形灯塔。塔身、灯室、屋顶分别建组，保存为 Lighthouse.bbmodel，给我正面和斜视两张预览图。

## 接入其他客户端

任何支持本地 MCP stdio 的客户端都可以直接运行构建后的源码。以下为常见的 JSON 配置格式，**请把路径替换为本机绝对路径**：

```json
{
  "mcpServers": {
    "blockbench": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["D:/Projects/BlockBench-MCP/server.mjs"],
      "env": {
        "BB_MODELS_DIR": "D:/Models/Blockbench"
      }
    }
  }
}
```

| 环境变量 | 默认值 | 作用 |
| --- | --- | --- |
| `BB_MODELS_DIR` | 用户主目录下的 `Documents/Blockbench-MCP` | 模型、输入贴图、预览图和导出文件的根目录 |
| `BB_BROWSER` | Microsoft Edge | 自定义兼容 Chromium 的浏览器可执行文件绝对路径 |

在 Codex 中可将环境变量写入 `~/.codex/config.toml` 的 `[mcp_servers.blockbench.env]` 表。调用 `status` 确认实际目录和 WebGL 状态。服务使用标准输入输出通信，不需要监听 HTTP 端口。浏览器按需启动，空闲约 60 秒后释放。

## 工具一览

| 工具 | 主要参数 | 功能 |
| --- | --- | --- |
| `status` | 无 | 启动引擎，检查版本、WebGL、支持格式及模型目录 |
| `list_projects` | 无 | 列出模型目录中的 `.bbmodel` 文件 |
| `create_project` | `file`、`format`、`groups`、`cubes`、`textures` | 一次创建并保存分组、方块和贴图 |
| `inspect_project` | `file`、`offset`、`limit` | 查看层级、UUID、坐标、贴图和文件 SHA-256，支持分页 |
| `edit_project` | `file`、`output`、`update`、`remove`、`cubes` | 批量增删改方块，添加分组和贴图，支持另存 |
| `preview` | `file`、`view`、`size`、`output` | 返回 PNG 图像；指定 `output` 时同时保存到磁盘 |
| `export_model` | `file`、`output`、`scale` | 根据文件后缀导出 GLB、glTF 或 Minecraft 模型 JSON |

### 项目与导出格式

| `format` | 适用场景 | 可导出 |
| --- | --- | --- |
| `free`（默认） | 通用低多边形模型 | `.glb`、`.gltf` |
| `java_block` | Minecraft Java 版方块 | `.glb`、`.gltf`、方块 `.json` |
| `bedrock` | Minecraft 基岩版实体 | `.glb`、`.gltf`、几何体 `.json` |

Minecraft JSON 不包含贴图文件或完整资源包。基岩版实体使用一张共享贴图，多色模型请使用图集与 UV。导出 glTF 时默认每 16 个模型单位对应 1 个 glTF 单位。

## 调用示例

以下 JSON 是各工具的 `arguments`，可以按顺序调用。所有文件参数均为**模型目录下的文件名**，不要传入绝对路径或子目录。

**1. `create_project`：创建两块不同颜色的灯塔部件。**

```json
{
  "file": "Beacon.bbmodel",
  "format": "free",
  "groups": [{ "name": "tower", "origin": [0, 0, 0] }],
  "cubes": [
    { "name": "base", "from": [-3, 0, -3], "to": [3, 8, 3], "parent": "tower", "color": "#E88832" },
    { "name": "light", "from": [-2, 8, -2], "to": [2, 11, 2], "parent": "tower", "color": "#9BFFFF" }
  ]
}
```

**2. `inspect_project`：确认方块名称和 UUID。**

```json
{ "file": "Beacon.bbmodel" }
```

**3. `edit_project`：改变灯光颜色，保留原件。**

```json
{
  "file": "Beacon.bbmodel",
  "output": "Beacon-Gold.bbmodel",
  "update": [{ "id": "light", "color": "#FFCC44" }]
}
```

**4. `preview`：生成斜视图。**

```json
{ "file": "Beacon-Gold.bbmodel", "view": "iso", "size": 768, "output": "Beacon-Gold.png" }
```

**5. `export_model`：导出 GLB。**

```json
{ "file": "Beacon-Gold.bbmodel", "output": "Beacon-Gold.glb" }
```

### 编辑约定与限制

- **坐标**：`from`、`to` 是 XYZ 最小角与最大角，每一轴都必须满足 `from < to`。旋转角度单位为度，`origin` 为旋转中心。父组应先于子组创建。
- **批量操作**：按导入贴图、添加分组、删除方块、更新方块、添加方块的顺序执行。每批最多添加 512 个方块、128 个分组、8 张贴图。重名时使用 UUID。
- **贴图**：`color` 接受 `#RRGGBB`，自动生成纯色 PNG。也可以用 `textures: ["brick.png"]` 导入本地图片，在方块上设置 `texture: "brick.png"` 及可选的 `uv: [0, 0, 16, 16]`。同一方块不能同时指定 `color` 和 `texture`。
- **写入**：默认拒绝覆盖。优先用 `output` 另存；原地编辑需传 `overwrite: true`。可把检查结果的 `sha256` 传给 `expected_sha256`，以拒绝基于旧版本的编辑。
- **预览**：支持 `iso`、`front`、`back`、`top`、`left`、`right`。正方形图片边长 128–1536 像素，默认 512。
- **文件**：使用未压缩的 JSON 格式 `.bbmodel`，文件格式版本最高为 5.0，贴图需内嵌为 PNG。项目与输出文件上限为 32 MiB，单张导入 PNG 不超过 4 MiB、4096 × 4096 像素。当前不提供网格顶点或动画时间线编辑。

## 常见问题

**已经装了桌面版，还要运行 `npm run setup` 吗？**

需要。无头服务使用独立的 Web 运行时，不会改动桌面版。要编辑桌面项目，请先保存到模型目录并内嵌贴图。不要在两个程序中同时覆盖同一个文件。

**如何定位启动问题？**

先调用 `status` 检查环境；找不到浏览器时配置 `BB_BROWSER`。如提示 `Runtime already exists`，说明仓库中已有 `.runtime/`，可以先运行 `npm test`，无需每次重新构建。

**如何测试、更新或停用？**

```powershell
npm test                          # 测试源码，使用临时目录，不改已有模型
node scripts/verify-codex.mjs     # 检查 Codex 实际发现的工具
codex mcp remove blockbench       # 仅在需要停用时运行；不会删除模型
```

安装脚本不会覆盖已有安装。修改源码后，独立安装副本不会自动更新。开发时可以让客户端直接指向仓库内的 `server.mjs`。

## 许可证

本项目使用 [GNU GPL v3](LICENSE)。[Blockbench](https://github.com/JannisX11/blockbench) 是独立的上游项目，构建脚本会将其许可证一并复制到本地运行时。
