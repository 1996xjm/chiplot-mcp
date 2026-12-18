# 0.4.13 图形适配和回归指南

1. 复用原生入口，在契约登记 objectSets、geometry 和 policies。只为已经通过验证的入口声明能力，运行 npm run registry:build 和 registry:check。保留原生默认值和普通网页行为。
2. 按原生顺序提供稳定引用、所属关系和可见性。targets/selectors.mjs 从兼容对象全集解析集合。结构操作只接受逐项引用。Agent 负责歧义判断。
3. 在 Vue 的 src/agent/geometry 下实现图表专属采集，按需从对应原生适配器加载。参考 bar.ts、network.ts。SVG 使用相对画布变换，Canvas 提供绘制矩阵、像素比、裁剪和文本度量。声明需检测的对象对，排除父子关系。大集合聚合，未完成时标记 complete=false。不得向协议返回样本名称或逐点坐标。
4. 位置绑定须能原生回读和保存。先应用方向和文字，再按实际边界换算原生锚点，重绘验证误差，失败回滚。不得根据风险主动改写布局。登记必要联动。关闭分享后清除可披露信息。
5. 运行 npm run test:targets、test:geometry、test:placement、test:recovery 和 coverage:all。分别检查 SVG、Canvas 像素、JSON、历史、失效引用、断线和权限。截图变更走 coverage:baseline 审核。npm run benchmark:agent 单独检查真实会话，缺样本时退出码为 2。

## 开发环境

在本仓库运行 `npm ci`。MCP 运行时和安装包不依赖网站源码。运行原生浏览器、几何、覆盖及注册检查时，另外检出 [ChiPlot 网站仓库](https://github.com/1996xjm/ChiPlot)，安装 `static/xiaochiPlot/vue3` 的依赖，并将 `CHIPLOT_WEB_ROOT` 指向网站仓库根目录。未提供网站源码时，`npm test` 跳过三组依赖 Vue 几何实现的测试。

前端副本保存在网站的 `static/xiaochiPlot/vue3/src/agent/contracts`。修改浏览器共享契约时，在两个仓库协调更新，并重新执行协议兼容和浏览器测试。


Node 22 或更高版本，在本目录和 static/xiaochiPlot/vue3 分别安装项目锁定的依赖。浏览器用本机 Chrome。公开接口的用法、文件权限、连接和 0.4.10 迁移见 [README](README.md)。旧版说明仅作行为对照，见 [0.4.10 文档](docs/0.4.10.md)。

## 接入一个图表

1. 在前端的 figureLayout/chartRegistry.ts 及相应 Vite 入口中登记原生图种，运行 `npm run coverage:inventory`。入口键包含 renderer，不能用 SVG 验收替代 Canvas。原生 inventory 单独读取 Vite、HTML 和原生目录。注册生成时可从空清单开始，正常检测还会交叉核对正式 MCP 页面。
2. 先在 registry/approval.json 标为 experimental，并在 test/coverage/profiles/reuse.mjs 加测试配置。热图和饼图提供已有样例。初始阶段仅扫描，避免将前端测试专用适配器暴露到生产环境。
3. 独立编写 contracts/图表ID.json，声明表格角色、数量、键、关系、处理限制和允许的能力。按需选择公共 layer、dataManagement、export 配置。名称和限定词通过 registry/names.json 补充。页面 URL 必须与原生目录完全相同。表格复合外键使用同样长度的 from 和 to，第一项是角色，余下按顺序指定字段。重复角色可提供多个分区。图表独有的归一化、关联域及布局迁移需要自己的适配器，不能直接复用柱状图的单主表假设。
4. 在前端 src/agent 注册原生 NativeAdapter，用目标页面的 attachAgent 和 generated.ts 中的动态 import 连接。使用原生 read、controls、apply、validate 和可选 layers 接口。若 apply 收到 deferDraw，先更新最终方向及控件，交给图层安装统一渲染。恢复、版本和预览经公共 canvas.ts 提交。新增图层类型需声明其契约及适配器，在层注册和校验清单中登记。
5. 将独立扫描的功能 ID 和开放的原生三级路径登记到 contracts/controls/图表ID.json。语义 ID 表示稳定功能。动态分类以 {category} 为占位符，并通过 key 精确选中。test/semantics/compile.mjs 维护公共词表和坐标角色派生，只有精确匹配能写入。semantics/resolver.mjs 的候选排序不授予写权限。不同图种共享同义词时检查实际控件类型、单位及依赖。
6. 增加 test/coverage 场景、公开 SDK 流程、开发集和独立保留样例。保留集不用于调参。更新基线须检查完整差异，不能用重新生成覆盖退化。test/semantics/approved.json 单独保护已经发布的功能绑定及别名，不随 registry:build 刷新。
7. 在隔离分支或本地未发布工作区编写待验收的能力列表和 quick 控件。运行 registry:build 生成入口、每图语义索引、MCP 清单、前端懒加载表、版本摘要及输入规则。registry:check 验证生成物一致性。正式发布前人工复核每个 renderer 的验收证据。缺少实测的能力要从 approved 移除，必要时回到 experimental。当前仅普通柱状图 SVG 和网络图 SVG 有正式契约。新图种加载专有语义索引按需进行，基础图表契约和输入规则仍随注册表加载。

## 命令

从本目录运行。默认的完整检测构建临时页面。指定 CHIPLOT_TEST_DIST 可以复用刚生成的 SVG 和 Canvas 构建目录。运行独立的原生页面测试前也请设置这个变量，避免误测旧版网页。

```sh
npm run registry:build
npm run registry:check
npm run test:semantics
npm run test:semantics -- --chart barPlot --query "Y轴文字居中"
npm run doctor
npm run benchmark:context
npm run test:transactions
npm test
npm run coverage:all
```

- 运行 `npm run test:budget` 比较 2、20、100、300、500 个模拟图表。scaling.json 中 startup 是独立 SDK 进程连接耗时，indexMs 与 heapDelta 是测试进程创建目录的时间和堆变化，directoryMs 与 lookupMs 为 50 次平均耗时。这些值不能替代生产客户端冷启动或浏览器内存统计。
- 新版公开 SDK 经 test/workflow.mjs 连接真实原生页面，使用独立下载目录。另运行 test:native、test:layers、test:network、test:data、test:export、test:browser 和 test:browser -- --preview。原有低层回归用 test/isolated.mjs 通过内部 v3 请求重放 UUID 用例。公开服务不提供这套旧输入。
- 完整覆盖过程会执行注册、检索、增长、事务、诊断、原生功能扫描和 HTML 汇总。常用短语和保留集分别执行首选、前三门禁。已调试的口语开发样例单独显示。不能把整句理解留给 Agent 的项目计为本地检索成功。
- doctor 读取源码版本、指定安装包、实际 SDK、已保存的内置浏览器结果与客户端样本。可传入包含 names 数组的客户端快照，禁止存储会话凭证。版本或工具不符时重载自己使用的 MCP 和页面，不关闭其他用户的编辑器。
- `npm pack --pack-destination coverage-report/package` 仅打包白名单。使用全新目录安装该包，将 CHIPLOT_TEST_SERVER 设为安装目录中 @chiplot/mcp/server.mjs 的绝对路径，再运行 doctor 和 test:transactions。不要把浏览器构建、测试源码、开发分词器或用户文件加入安装包。

## 真实自然语言验收

独立的新会话只给自然语言任务和示例输入，不给目标 ID 或调用步骤。按原有 12 轮、新 12 轮、图层、网络和歧义任务分组，记录模型版本、首次命中、重试、澄清、版本及独立读回结果。仅在客户端提供时间信息时统计调度耗时。test/embedded411.mjs 用 SDK 编排内置浏览器，输出的启动 URL 为一次性私密信息，只能直接交给当前浏览器，不能存入报告或聊天。报告在 coverage-report/evaluation.html，原生功能缺口在 coverage-report/gaps.md。
