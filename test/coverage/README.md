# ChiPlot Agent Coverage 开发指南

这套检查只在仓库中运行。使用 Node 22、项目既有的 Vue 3 和 MCP 依赖、桌面 Chrome。在仓库中安装好两边的依赖后进入 `tools/chiplot-mcp`。浏览器需要启动无头 Chrome、监听本机回环端口的权限。请串行运行测试。

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm run coverage:inventory` | 比对绘图注册表、Vite 配置和磁盘 HTML |
| `npm run coverage -- --chart barPlot --quick` | 快速批量写入，抽查主要 SVG 与图层流程 |
| `npm run coverage -- --chart barPlot --full` | 每个参数独立写入和回读 |
| `npm run coverage -- --chart barPlot --scope layers` | 检测色带。也可传 controls 或 actions |
| `npm run coverage -- --chart barPlot --feature main.bar.orientation` | 仅执行指定参数与关联场景 |
| `npm run coverage -- --chart heatmap.canvas` | 仅运行指定渲染器的复用测试 |
| `npm run coverage:all` | 完整检测柱状图并对四个其他入口抽查 |
| `node --test test/coverage.test.mjs` | 对检测器注入故障 |
| `npm run test:layers` | 另行运行热图和网络图的测试专用图层适配器 |

完整结果保存在 `coverage-report/index.html`，入口盘点、快速或单项检查、基线审核分别使用其下的 inventory、focused、review 目录。可直接用浏览器打开。JSON 文件与 Markdown 缺口清单适用于脚本分析。报告和基线只能使用测试样例。不得通过录制真实用户画布来建基线。

退出码 0 表示所选检查通过，1 表示断言失败或盘点差异，2 表示执行环境或检测不完整。检查所有结果时先看 mode，再看 result。快速、单项、仅盘点和抽查均不能替代完整验收。抽查没有正式支持率。跨图复用不会改变 MCP 注册。

## 如何阅读数字

原生控件由测试专用的 Vite 插件在真实页面上读取，包含 figureData、原生控件列表、调色板、图层列表及图例位置。MCP 使用独立 stdio 进程和一次性链接，完整遍历 get_controls 和 manage_layers.describe 的分页。每次修改复用最近一次返回的连接标识和版本。测试网页使用隔离的模拟 HTTPS 路由，统一拒绝未声明请求。两行热图样例绕开需要服务端的聚类流程。这个测试不验证服务端聚类。

- 功能支持率表示已映射到正式工具的能力。直接与等效计入分子，已审核的人工交互单列。验证失败仍显示在独立的读写、图形或操作结果中。
- 每一项读写都用不同的合法值，检查原生快照和 MCP 回读。按功能归并重复分类和横竖色块的公共属性。另列三分类、X 色带、Y 色带的实际写入数。50 和 2,000 条数据检查完整分页，抽测首、中、尾，其余小样例逐实例写入。
- 可见性为采样当时的 UI 状态，隐藏和条件参数保留在清单内。模板事件与 DOM 候选结合人工语义映射，无法证明所有动态事件或所有参数组合均已穷举。新控件、未知事件和未声明图层需要开发者分类。
- 一项操作由多个前置步骤组成。步骤失败时整项流程失败。截图使用真实 SVG 元素、固定窗口和缩放，遮蔽 Agent 悬浮层。实测 PNG 另行解码，对比版本缩略图。差异图逐像素检查 RGBA，通道差大于 12 的像素占比超过 0.1% 或尺寸不同即失败。
- 0.4.7 初次验收发现单独修改左侧 Y 轴 text-anchor 后原生回读仍为 end。0.4.8 使用 AxisTextAnchor 处理自动与手动模式。运行 `npm run coverage -- --chart barPlot --feature main.yAxis.Text_20style.text-anchor` 验证原失败用例和模式切换。历史基线保存在 baselines/history/0.4.7。

## 接入新图表

1. 先运行入口盘点。一个绘图入口对应一个 drawingType.renderer 键，SVG 和 Canvas 各自登记。明确记录不属于绘图的 HTML 用途。
2. 在 profiles 注册测试范围。先采用 sample，提供原生数据和独立的图形断言。探针默认识别 bootMainPlotPage 和 ready 启动模式。新启动方式在 discovery/browser.mjs 的临时构建插件适配。额外示例文件必须限制在仓库的公开测试样例内。
3. 从原生树提取数据，按原生业务结果为操作去重。新控件类型补充类型解释、合法值、依赖和异常输入。动态字段用 family 映射稳定模板。只对经核实的联动放行，并给联动本身补断言。
4. 对已有正式 Agent 接口使用 bind 比对查询结果。复用 verifyParameters，传入场景、前置条件、替代值规则和联动断言。新图层按原生类型和方向登记。正式支持必须有真实工具调用证据。
5. 把关键 SVG 几何、实际颜色、文字或 Canvas 像素断言加入场景。新增流程先声明预期测试项，避免异常跳过后误计通过。设置完整验收范围时接入全量测试函数，并明确 JSON、版本、错误及关闭分享场景。
6. 复查 gaps.md、regression.json、逐项前后值和截图。对照旧版本判断新增、重命名、移除和缺口。修改基线时保留审核记录和故障注入测试。

## 基线审核

`npm run coverage:baseline -- --all` 或 `npm run coverage:baseline -- --chart barPlot` 只生成候选和差异。普通测试不能写入正式基线。核对 review/candidate.json、截图和报告后，显式执行 `npm run coverage:baseline -- --accept 已审核的SHA256`。该命令验证候选摘要、截图及旧记录。审核后再运行 coverage:all。

初次登记的 Y 轴已知缺口由测试配置记录具体前值、目标和两次实际回读，只允许在首版基线中留存这一已复现问题。回归检测不会把它算作通过。修复后重新审核基线，之后再次出现相同问题也不能通过更新命令覆盖。新增未分类能力、漏测、页面异常、已支持能力后退和截图失败均需先处理。截图按操作系统、架构和浏览器版本分开存储，当前环境没有基线时保留候选图，并在报告中注明 candidate。

生产包的 files 白名单不包含 test 和 coverage-report。测试插件、样例快照及故障注入不得从生产入口引入。
