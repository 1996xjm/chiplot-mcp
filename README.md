# ChiPlot MCP 0.4.13

## 从 0.4.12 升级

在独立目录运行 `npm install /完整路径/chiplot-mcp-0.4.13.tgz`。同时加载本地对应版本的网页，重启自己的 MCP 并刷新工具清单。开发目录运行 `npm run doctor`。连接后用 get_canvas 的 standard 核对网页、14 个工具、协议 v3、Schema 4 和语义版本 3。旧网页缺少能力时先升级。

| 旧字段或行为 | 新版调用 |
|---|---|
| target 或 targets 加 scopeText | 直接传稳定引用，目标不明确时由 Agent 询问 |
| scopeText 指定第二个或所有可见对象 | `select:{"order":[2]}` 或 `select:{"all":true,"visible":true}` |
| fromScopeText | copy 的来源用 from |
| intentText、clarificationId | 删除，Agent 在对话中处理布局约束和澄清 |
| 自动扩画布和排列色带 | Agent 观察 PNG 和风险后显式写入尺寸、边距和偏移 |

旧字段触发 SCHEMA_UPGRADE_REQUIRED。科研修复仍需用户确认、validationId 和对应策略。结构调整和数据变更逐项提交明确引用。样式的 target、targets、select 互斥，顺序从 1 开始，包括隐藏对象。可用 exclude 排除引用，count 核对最终数量。省略目标时有多个兼容对象会拒绝。提交有效集合后将修改整个集合，请先确认用户意图。

以下 update_controls 请求同时调整两条色带并定位第二个图例。定位按最终可见边界计算，画布左上为原点，向右、向下为正。默认单位 mm。

~~~json
{"base":"<base>","changes":[{"id":"layer.labels.size","select":{"all":true,"count":2},"value":7,"unit":"pt"}],"placements":[{"target":"L2","part":"legend","anchor":"topLeft","x":63,"y":30}]}
~~~

get_canvas 传 geometry 为 summary、objects 或 issues。可选 targets、unit、offset、limit。矩形相交只代表风险，complete 为 false 时存在未检查部分。get_controls 带 geometry 和 search 可结合位置控件查询边界。关闭分享时无法读取几何。仅柱状图可自由定位已显示的色带图例，锚点支持 topLeft、center、bottomRight。

Agent 应保持指定尺寸和无关参数，必要时调整未限定的布局。每次有效修改提交一个版本。试调前记住起始版本，get_canvas 的 full 查看最近 12 版，restore_revision 可整体恢复。结果不确定先查询状态，禁止盲目重试。last 仅用于十分钟内唯一且有效的最近属性。

普通柱状图与 SVG 网络图支持中英文控件检索、相对调整和本地文件导出。普通柱状图还可以一次刷新工作簿并修改主图和已有色带。网络图暂未开放图层和数据替换。其他页面可查询接入状态。

## 从 0.4.10 升级

请同时更新 MCP 和原生绘图页，重启自己的 MCP，刷新工具发现或打开新会话。开发目录中运行 `npm run doctor` 核对 SDK 版本、14 个工具和 Schema 摘要。该命令读取已保存的浏览器与客户端样本。实时检查请连接后调用 `get_canvas` 并传 `{"detail":"standard"}`，确认版本和 features 包含 semanticControls、compoundEdit。旧页面可用的原有绘图操作继续走 v3，新操作会明确拒绝。

| 旧调用 | 0.4.11 |
|---|---|
| connectionId 和 baseRevision | 写入、导出、排版和恢复使用最新 structuredContent.base，保留 revision 供用户查看 |
| get_canvas 的 includeGuide | detail 取 minimal、standard 或 full，另可用 context 请求近期对象 |
| 每次传 chartType | 已连接时可省略，传入时须与当前图表一致 |
| path 三级路径 | 优先 id，path 仍可单独使用 |
| 图层 UUID | 当前连接下的 layerId 如 L1，表格 tableId 如 T2，来源 sourceId 如 S1 |
| 主图与已有图层分开修改 | update_controls.changes 中按 target 或 targets 指明已有图层 |
| 刷新后再修改样式 | draw_chart 的 refresh 或 replace 可带 changes |

客户端若只传递文本结果，在启动参数末尾加 `--text-results`。不要把私有启动链接或令牌展示给用户。版本不一致、断线或调用结果不确定时先查询画布，禁止直接重发。不同会话的 base 和对象引用不能混用。

## 从源码试用

需要 Node.js 22 及以上、桌面浏览器和能在同一台电脑上启动本地 stdio MCP 的客户端。开发验证使用 Chrome。远程容器、SSH 会话和纯云端 Agent 中的 127.0.0.1 通常指向另一台机器。

从 ChiPlot 仓库根目录运行以下命令。请先确认网页构建与 MCP 版本一致。仅有旧版网页时，可使用下文的隔离预览方式。

```sh
npm --prefix tools/chiplot-mcp ci --ignore-scripts
npm --prefix static/xiaochiPlot/vue3 ci
npm --prefix static/xiaochiPlot/vue3 run preview:local
```

第二条命令仅在开发机尚未安装前端依赖时需要。预览服务仅监听本机 4173 端口。在 Codex 内置浏览器或桌面浏览器打开[本地柱状图页](http://127.0.0.1:4173/bar_plot.html)或[本地网络图页](http://127.0.0.1:4173/network_plot.html)。可以先开页面再启动 Agent。

Claude Desktop、Cursor 等使用 JSON 配置的客户端可以参考下面的本地开发配置。请将脚本路径换成本机绝对路径。

```json
{
  "mcpServers": {
    "chiplot": {
      "command": "node",
      "args": [
        "/path/to/ChiPlot/tools/chiplot-mcp/server.mjs",
        "--site", "http://127.0.0.1:4173"
      ]
    }
  }
}
```

Codex Desktop 和 Codex CLI 的 TOML 配置示例如下。

```toml
[mcp_servers.chiplot]
command = "node"
args = [
  "/path/to/ChiPlot/tools/chiplot-mcp/server.mjs",
  "--site", "http://127.0.0.1:4173"
]
```

网页发布到正式站并确认两个原生入口均可访问后，移除 `--site` 和后面的地址即可使用默认的 `https://chiplot.online`。正式站的终端用户只需本地 MCP 和依赖。发布前可以在 tools/chiplot-mcp 下用 `npm pack` 生成安装包，用 `npm install --prefix /path/to/local-install /path/to/chiplot-mcp-0.4.11.tgz` 安装到独立目录，然后将配置中的 server.mjs 路径换成安装目录下的 `node_modules/@chiplot/mcp/server.mjs`。包不含 Vue、绘图页面、Excel 库或浏览器。

需要保留现有构建时，可在仓库根目录另建本地预览。将本地 MCP 的 `--site` 设为 `http://127.0.0.1:4174`，重启后重新连接新页面。

```sh
cd static/xiaochiPlot/vue3
out="$(mktemp -d)/web"
node node_modules/vite/bin/vite.js build --outDir "$out"
node node_modules/vite/bin/vite.js build --config vite.canvas.config.ts --outDir "$out/canvas"
node node_modules/vite/bin/vite.js preview --outDir "$out" --host 127.0.0.1 --port 4174 --strictPort
```

### 第一次使用

1. 准备一个本地文件 `example.xlsx`。第一行写 Label、Score，后续三行分别为 Plum 和 23、Orange 和 32、Apple 和 18。
2. 启动已配置 MCP 的 Codex，告诉它「用 ChiPlot 把附上的 example.xlsx 绘制成绿色柱状图，显示数值，在内置浏览器打开」。Agent 会在原生柱状图页连接自己的 MCP。浏览器首次询问时需允许访问本机网络。用户无需输入配对码。Agent 启动的页面从首屏折叠右侧样式面板，连接失败也保持折叠。点击右上角原有按钮可以重新展开，后续绘图和恢复版本保留当前选择。
3. 可在右侧手动编辑，也可继续说「只把 Orange 改为蓝色，其他柱子不变」。点击底部状态条或在触屏上向上滑动，可断开连接、调整分享选项、查看缩略图和恢复旧版。恢复会生成新版本。
4. 只有需要可恢复的文件时才在抽屉中下载 JSON，或明确要求 Agent 调用 `save_json`。可在原生页的 Restore drawing state 处恢复。通过 `create_layout` 在当前浏览器的 IndexedDB 中保存独立副本后，可在 Figure Layout 继续组合其他图。后续聊天不会修改该副本。

直接访问[正式柱状图页](https://chiplot.online/bar_plot.html)（发布后）或本地地址时，右侧样式面板默认展开，手动连接不会改变面板状态。打开底部「连接 Agent」才会查找本机实例。可让目标 Agent 调用 `get_canvas` 并传 detail=full 报出实例名称，选择对应实例、核对分享选项，再点「连接」。刷新或意外断线后，可在同一标签页两分钟内手动重连。主动断开会撤销重连凭证，保留图表。

### 0.4.9 文件访问与授权

**权限变化**　本机 Agent 可以直接读取当前进程有权访问的 XLSX、CSV 和 TSV 文件。MCP 无法证明某个路径来自本轮附件。只在可信客户端启用这个服务，避免向不可信 Agent 开放本机表格。旧配置须同时删除 `--input-dir`、`--output-dir` 及对应路径后再启动。旧目录里的文件无需迁移，服务不会移动或删除它们。

#### 输入 Excel 和绘图 JSON

在 Codex Desktop、Claude Desktop、Claude Code、Cursor 或其他本地 stdio 客户端中，优先用客户端提供的绝对路径或本地 `file:///` URI。Windows 的 JSON 路径应写成 `"C:\\Users\\Alice\\Desktop\\数据.xlsx"`。不要根据附件名猜测路径、扫描目录或创建中转文件。客户端若将工作区范围通过非空本地 Roots 列表交给 MCP，直接按路径输入时会检查范围。工作区外的表格可以由用户通过系统窗口明确选取，系统权限仍然适用。

仅有云端附件 ID 时，如果已经取得用户提供的结构化数据，可以直接传 `data`。否则用 `{"file":{"pick":true,"format":"xlsx"}}` 请用户选原文件。macOS 使用系统文件窗口，Windows 使用 PowerShell STA，Linux 桌面需有 Zenity 或 KDialog。无图形界面时请传入 MCP 所在机器可访问的路径或结构化数据。远程 Agent 无法通过本机路径读取另一台电脑上的附件。

以下两张表在同一请求内复用一次选择和一次传输。不同文件使用不同 key 或省略 key。

```json
{
  "chartType": "networkPlot",
  "base": "<base>",
  "tables": [
    {"role":"nodes","file":{"pick":true,"format":"xlsx","key":"workbook"},"sheet":"Nodes"},
    {"role":"edges","file":{"pick":true,"format":"xlsx","key":"workbook"},"sheet":"Edges"}
  ]
}
```

- `inspect_table` 单文件模式的 `structuredContent.fileRef` 可用于 `"file":{"fileRef":"<fileRef>"}`。多表预检、首绘、导入图层表时，分享开启会返回 `sources`，按 `tableIndex` 匹配。选择器选中的完整路径不会交给模型。
- 已加载的分组列优先用当前版本的 `tableId`。原工作簿中未加载的列可以在 `manage_layers.tables` 复用 `fileRef`，不必重选。文件引用只存元数据，最多 64 个，超限淘汰最久未用的引用。版本变化后可继续使用，换连接或重启后失效。重读时校验身份、大小、时间及 SHA-256。收到 `FILE_CHANGED` 应先确认是否改用新数据。收到 `FILE_REFERENCE_EXPIRED` 后可使用原始路径或重新选择。
- `save_json` 成功后，可将 `structuredContent.fileRef` 传给 `"drawingFile":{"fileRef":"<fileRef>"}`，也可传原始结果路径。同一连接内、记录仍在且内容未变时直接恢复。外部 JSON 或改过的 JSON 按路径首次读取需要确认，也可使用 `"drawingFile":{"pick":true,"format":"json"}`。读取后先校验绘图结构、图表类型和危险对象键，再交给原生页面完整校验。JSON 含有原始绘图数据，请谨慎分享。

#### 保存到下载目录或指定位置

`export_figure` 和 `save_json` 共用保存参数。默认首次保存时在系统下载目录创建 `ChiPlot` 子目录，优先使用 macOS Downloads、Windows Known Folder 或 Linux XDG 设置。系统查询不可用时尝试已有的 `~/Downloads`。临时聊天预览仍单独存放。单文件直接保存，多格式生成一个批次目录。以工具实际返回路径作为本地链接，重名添加 ` (1)`、` (2)`，不会覆盖已有内容。

| 需求 | 附在工具调用中的参数 |
|---|---|
| 指定基础名称 | `{"fileName":"七天气温"}` |
| 指定已有目录 | `{"outputDir":"/Users/alice/Desktop/论文图片","fileName":"七天气温"}` |
| 指定单文件全路径 | `{"outputPath":"/Users/alice/Desktop/Figure1.png","outputs":[{"format":"png","dpi":600}]}` |
| 指定 JSON 全路径 | `{"outputPath":"/Users/alice/Desktop/Figure1.json"}` |

`outputPath` 只适用于单文件，不能同时提供 `fileName` 或 `outputDir`，后缀须与请求格式一致。指定完整路径时不再添加 DPI 后缀。自定义目录必须已存在，首次保存需要用户确认，授权仅覆盖同一连接内的该目录，不递归授予子目录。目录替换或重新连接后需重新确认。不会接受模型传入的跳过授权字段。

需要确认时优先使用 MCP 表单，否则尝试本机对话框。单次交互最多等待 45 秒。取消、拒绝或超时后停止操作。若客户端超时过短，可将工具超时调到足以覆盖交互和导出所需时间，图片传输每个文件最多 60 秒，整批最多 180 秒。`FILE_CONFIRMATION_REQUIRED` 表示没有可用的确认渠道。`OUTPUT_LOCATION_UNAVAILABLE` 时请指定已有目录。`OUTPUT_WRITE_FAILED` 时检查文件系统权限、磁盘空间和独占发布支持。

仅接受本机普通文件。目录穿越、符号链接、设备路径、网络共享及远程 URL 会被拒绝。文件选择和授权后再次检查连接和版本。路径和授权记录不随绘图指令发送到网页。分享关闭时仍能执行用户明确要求的文件保存并返回路径，不提供预览或表头。ChiPlot MCP 不上传文件，第三方 Agent 收到附件时的处理和系统下载目录的云同步取决于对应客户端和系统设置。

## 如何使用语义操作

已知图种时直接调用 open_canvas。Codex 选择 embedded，交给内置浏览器打开私有 URL，随后 get_canvas 等待连接。若 open_canvas 已复用同图连接，可以直接使用返回的 base。名称预设如“横向柱状图”请将 preset 合入首绘 changes。不了解图种时用 list_chart_types，inventory 为 true 时包含未接入的入口。禁止用普通柱状图代替用户明确要求的分组或带误差棒柱状图。

首次 draw_chart 的一个示例为

```json
{"base":"<base>","tables":[{"role":"main","data":[["Day","Value"],["Mon",12],["Tue",17]]}],"changes":[{"id":"bar.fill","value":"浅蓝色"}]}
```

用 get_controls 的 search 查询“纵坐标数字大小”等短语，图层用 manage_layers 的 describe 加 layerId 和 search。模糊候选只用于检索，写入时只接受稳定 ID、唯一精确别名或已知原生路径。查看原生值及约束时用 detail=full 并按 tab、group、field 或 offset 分页。动态分类颜色须指定 key。明确的 X 和 Y 代表物理轴，axis.value 与 axis.category 在最终横竖方向下解析。

下例适用于当前画布已有 L1、L2 两条色带时的 update_controls。标识取自返回结果，不能根据界面顺序猜测。

```json
{
  "base":"<base>",
  "changes":[
    {"id":"bar.fill","value":"浅蓝色"},
    {"id":"bar.orientation","value":"横向"},
    {"id":"layer.labels.visible","targets":["L1","L2"],"value":true},
    {"id":"layer.labels.size","targets":["L1","L2"],"value":7,"unit":"pt"}
  ]
}
```

- set 为默认操作。add 可附单位，multiply 使用倍数。step 传 1 或 -1，字号每次变化 0.5 pt，描边 0.1 pt，画布 5%，颜色按 OKLCH 明度调整。向用户说明 applied 中的实际结果。
- 最近一次成功且对象唯一的编辑可在 10 分钟内用 `{"id":"last","op":"step","value":1}` 继续。多目标、手动编辑、断线、恢复和关闭分享后重新确认目标。
- 同类图层间复制字号可用 `{"target":"L2","id":"layer.labels.size","op":"copy","from":"L1"}`。reset 用于支持自动模式的范围与文字对齐。相对、对象或数据操作不得自动 retry_latest。
- 原生长度回读通常为 px，写入时几何用 mm，字号和线宽用 pt。1 inch = 96 px = 72 pt = 25.4 mm。

## 刷新 Excel 并保留样式

使用示例 bar_layers.xlsx 首绘时传入两张 tables，分别为主表 Expression 和分组表 Groups。分组表在同一请求内命名 groups。

```json
{
  "base":"<base>",
  "tables":[
    {"role":"main","file":{"pick":true,"key":"book","format":"xlsx"},"sheet":"Expression","columns":{"label":"Sample","value":"Expression"}},
    {"role":"layer","file":{"pick":true,"key":"book","format":"xlsx"},"sheet":"Groups","name":"groups"}
  ],
  "layers":[{"type":"categoryColorBlock","target":"category","name":"Treatment","source":{"table":"groups","key":"Sample","columns":["Treatment"]}}]
}
```

用户明确更新了原文件后，用新的 base 调用 draw_chart。

```json
{"base":"<base>","mode":"refresh","changes":[{"id":"bar.fill","value":"blue"},{"id":"layer.labels.visible","target":"L1","value":true}]}
```

同一来源默认一起刷新，只刷新主图用 scope=main。新文件保留样式用 replace 加 tables。多来源须明确 sourceId。可先用 validate_refresh 或 validate_replace 预检数据。新表头需要明确映射。manage_layers 支持 list_tables、describe_table 和批量 apply。删除有依赖的表、过滤无效关联、恢复冲突范围前，必须向用户说明影响，得到明确同意，再带当前 validationId 和对应策略提交。文件或版本变化须重新检查。绘图 JSON 不记录本机来源，重新导入后须重新绑定才能刷新。

## 交付文件

明确要求图片时，单次 export_figure 传入下列参数。可编辑文件单独使用 save_json。导出保持当前版本。用户关闭分享后不得附加预览。

```json
{"base":"<base>","outputs":[{"format":"svg"},{"format":"transparent_png","dpi":600}]}
```

每次最多 8 项，支持 SVG、PNG、透明 PNG 和 JPG。位图可选 96、150、300、600 dpi 或 1 到 4 倍，二者互斥。SVG 无需分辨率。未改画布尺寸，聊天预览最长边仍为 1024 px。请用实际保存路径生成本地文件链接。
