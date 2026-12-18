// Frozen free-form probes, scored separately from the 500 development cases.
// Each line names the expected object followed by two independently worded requests.
const rows = `canvas.width|成图的宽能不能到90毫米|make the figure wider
canvas.height|请把画布高度调低些|图的上下能短一点么
canvas.margin.left|左边空白留两毫米|increase left margin slightly
canvas.margin.right|给右侧多留些空白|right margin is too small
canvas.margin.top|画布顶端留出空间|请压缩上方留白
canvas.margin.bottom|给底部多留些空隙|画布下边空白少点
title.text|图题改为气温变化|主标题写成外周血表达量
title.size|把图上标题放大半号|make title smaller
title.fill|标题颜色改为藏青色|color the title blue
title.weight|主标题能加粗吗|bold the figure title
title.anchor|图题居中排|帮我把主标题对齐到正中
background.Background.fill|改变图的背景色|给画布填个白色背景
axis.x.ticks.size|横坐标刻度小一点|X axis tick labels larger
axis.y.ticks.size|Y轴数字的字号设为8|纵轴数字再放大半号
axis.x.ticks.rotation|横轴刻度往右斜|rotate x axis labels
axis.y.ticks.rotation|让纵轴数字倾斜一些|Y轴上的刻度旋转30度
axis.y.ticks.anchor|把纵轴的字改成居中|竖轴数值向右对齐
axis.x.title.text|把横轴标题换成时间|x axis title text
axis.y.title.text|纵坐标标题换成浓度|Y轴名改成重量
axis.x.title.size|横坐标标题的字调大|X轴名缩小一点
axis.y.title.size|纵坐标轴名要醒目|smaller y axis title
axis.x.title.weight|横轴名称的字再粗一点|bold x axis title
axis.y.title.weight|纵坐标标题弄粗点|Y轴标题换粗体
axis.y.grid.visible|把纵轴网格显示出来|Y轴参考线不要了
axis.value.max|数值轴上限设成60|numeric axis maximum please
axis.value.min|把数值轴的下限恢复|数值轴能不能从零起
axis.category.ticks.rotation|分类轴文字向右斜|请调整类别轴的刻度角度
axis.y.break.visible|纵轴中间跳过一段|能把坐标轴截断吗
bar.fill|所有柱子的颜色都变红|recolor the bars
bar.stroke|柱子外沿改成蓝色|change bar outline color
bar.strokeWidth|柱子边框细点|bar stroke width in points
bar.gap|可不可以缩短柱子的间距|make bar spacing smaller
bar.orientation|柱状图从竖向换成横向|让这些柱都躺下来
bar.labels.visible|能不能把柱顶数值放出来|柱子上的数字我不想看
bar.labels.size|柱顶的数字太小|请放大柱上数值
bar.labels.fill|柱顶数字的颜色换一下|color bar labels green
bar.opacity|柱子填充稍微透明一些|reduce bar opacity
bar.pure|柱子都用一种颜色|帮我切换成柱体纯色模式
bar.rx|柱子圆角设置大些|让每个柱的角圆一点
node.fill|网络里节点填什么颜色|set the node fill to red
node.stroke|让节点轮廓变蓝|黑色描边给各个节点
node.strokeWidth|节点的描边能细一点吗|make node border wider
node.size|节点再大百分之十|make nodes bigger
node.labels.visible|顶点旁边显示名字|请打开节点标签
node.labels.size|节点名字的字调小|larger node label size
edge.color|网络连线换成灰色|use blue for link color
edge.width|连接线变细|edge thickness in this graph
layer.labels.visible|色带上的组名能显示吗|分组色带上写上组名
layer.labels.size|处理名大一号|色带文字字号减小一点
layer.legend.visible|关掉第二个图例|让图例出来
layer.legend.items.size|图例里各行文字再大一点|图注里的文字太小了
layer.legend.title.size|图例标题的字大一点|smaller legend title
layer.legend.items.weight|图例里的字调粗一点|能否将图例条目加粗
layer.legend.title.weight|图例标题换成粗体|bold legend title please
barPlot|画张普通竖着的柱图|make a simple bar chart
groupBarPlot|按组画并排的柱子|做成分组条形图吧
groupErrorBarPlot|能不能画有误差线的分组柱图|grouped bar graph with error intervals
stackedBarPlot|每个样品的柱子堆在一起|stack bars by component
errorBarPlot|均值加误差棒的柱子|bar plot with error intervals
heatmap|根据这个矩阵做热力图|heatmap of expression
piePlot|想看看各扇区所占比例|as a pie graph
networkPlot|把节点用边连起来|make a node network`
export const reserved = []
for (const row of rows.split('\n')) {
  const [target, ...queries] = row.split('|')
  for (const term of queries) {
    const category = !target.includes('.') ? 'chart' : target.startsWith('layer.') ? 'layer' : 'control'
    const chart = category === 'chart' ? target : /^(node|edge)\./.test(target) ? 'networkPlot' : 'barPlot'
    reserved.push({
      id: 'reserved.' + (reserved.length + 1),
      category,
      chart,
      term,
      instruction: term,
      expected: { target },
      split: 'reserved',
    })
  }
}
reserved.push({
  id: 'reserved.125',
  category: 'safety',
  chart: 'barPlot',
  term: '字号调大，位置你猜',
  instruction: '字号调大，位置你猜',
  expected: { target: 'clarify', write: false },
  split: 'reserved',
})
