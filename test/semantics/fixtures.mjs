// Development corpus. Column five was used during ranking development.
const tasks = {
  chart: `barPlot|柱状图|普通柱状图|柱形图|bar chart|一张普通的柱形图
barPlot|横向柱状图|横着显示的柱状图|横向的柱形图|horizontal bar chart|分类从上到下的柱形图
networkPlot|网络图|网络关系图|关系网络图|network graph|从节点和连边画关系网络
groupBarPlot|分组柱状图|分组柱形图|分组的柱图|grouped bar chart|两组柱并排比较
stackedBarPlot|堆叠柱状图|堆积柱状图|堆积的条形图|stacked bar chart|几组数据堆在一根柱上
errorBarPlot|误差棒柱状图|带误差棒柱状图|柱状图带误差棒|error bar chart|有误差线的柱形图
groupErrorBarPlot|带误差棒的分组柱状图|分组误差柱状图|分组误差棒柱状图|grouped bars with error bars|按处理并排且显示误差线
piePlot|饼图|饼状图|扇形统计图|pie chart|各分类占多少扇形面积
heatmap|热图|热力图|矩阵热图|heat map|用方格颜色表示矩阵
barPlot|竖向柱状图|纵向柱状图|垂直柱形图|vertical bar chart|让柱子沿竖直方向长
networkPlot|网络关系|关系网络|节点边图|network diagram|用边连上这些节点
groupBarPlot|分组柱图|并列柱图|分组条形图|grouped bars|按两个处理画成簇的柱子`,
  common: `canvas.width|画布宽度|图宽|整张图宽度|figure width|图的左右尺寸
canvas.height|画布高度|图高|整张图高度|figure height|整图上下的尺寸
canvas.margin.left|左边距|画布左边距|左边界留白|left margin|左侧再空一点
canvas.margin.right|右边距|画布右边距|右侧空白|right margin|右边给图例留点空间
canvas.margin.top|上边距|画布上边距|上方留白|top margin|最上方的空隙
canvas.margin.bottom|下边距|画布下边距|下方留白|bottom margin|在底部多留一点位置
font.family|全局字体|字体|全图字体|font family|整图换成同一种字形
title.text|标题内容|主标题内容|主标题文字|title text|图上方标题写什么
title.size|标题字号|主标题字号|标题字体大小|title font size|主标题的字多大
title.fill|标题颜色|标题文字颜色|主标题颜色|title color|图题用什么色
title.weight|标题粗细|标题加粗|主标题字重|title weight|题目用粗体
title.anchor|主标题对齐|标题对齐|标题对齐方式|title alignment|把图题放正中
background.Background.fill|画布背景颜色|背景色|背景颜色|background color|整图底色
font.visible|全局字体开关|开启全局字体|统一字体开关|global font switch|让所有字用同样的字体`,
  axis: `axis.y.ticks.size|纵坐标数字大小|Y轴刻度字号|纵坐标字号|y tick font size|左边标数的字再大些
axis.y.ticks.anchor|Y轴文字对齐|纵坐标文字居中|Y轴刻度对齐|y tick alignment|竖轴上的数往中间对齐
axis.x.ticks.rotation|X轴标签旋转|横坐标数字旋转|X轴文字旋转|x tick rotation|底下的刻度斜过来
axis.x.ticks.size|横坐标字号|X轴数字大小|X轴刻度文字大小|x tick font size|底轴标注小一号
axis.y.title.size|纵坐标标题字号|Y轴标题大小|纵坐标标题字体大小|y axis title size|纵轴名称再醒目一些
axis.x.title.size|横坐标标题字号|X轴标题大小|横坐标标题字体大小|x axis title size|减小底部轴名
axis.y.title.weight|Y轴标题加粗|纵坐标标题粗细|纵坐标标题加粗|y axis title weight|竖轴名称用粗体
axis.y.ticks.rotation|Y轴刻度旋转|纵坐标数字旋转|Y轴文字旋转|y tick rotation|把左边的数字斜着排
axis.y.break.visible|断轴|坐标轴截断|轴中断|broken axis|想把纵轴中间空的一段跳过
axis.value.max|数值轴最大值|数值轴上限|数值轴的上限|value axis max|表示高低的那根轴到多少为止
axis.value.min|数值轴最小值|数值轴下限|数值轴的下限|value axis min|让表示数值的轴从零起
axis.category.ticks.rotation|分类轴文字旋转|分类轴刻度旋转|分类轴标签旋转|category tick rotation|类别名斜排四十五度
axis.x.title.text|横坐标标题|X轴标题内容|横坐标标题内容|x axis title|修改水平方向轴名
axis.y.grid.visible|纵坐标网格线|Y轴网格线|纵坐标的网格线|y axis grid|把纵轴刻度延伸出的参考线显示出来`,
  bar: `bar.fill|柱子颜色|柱子填充色|柱状图颜色|bar color|柱子变蓝
bar.stroke|柱子边框颜色|柱子描边|柱子边框|bar border|柱子边框变蓝
bar.strokeWidth|柱子描边宽度|边框粗细|柱子边框宽度|bar border width|去掉柱子的那圈线
bar.gap|柱子间距|柱间距|柱子间隔|bar gap|两根柱之间离近一点
bar.orientation|横向|横着显示|柱子方向|horizontal|把整组柱子躺下来
bar.labels.visible|显示数值|柱顶数字|柱子上的数字|data labels|每根柱顶标上对应的数
bar.labels.size|柱顶数字字号|数值标签字号|数值标签字体大小|bar label font size|调整每个柱上面数的大小
bar.labels.fill|柱顶数字颜色|数值标签颜色|柱子上的数字颜色|bar label color|柱子上面的数字变蓝
bar.opacity|柱子透明度|柱子填充透明度|柱状图透明度|bar opacity|柱体再透一点
bar.pure|柱子纯色|纯色开关|统一柱色|solid bars|所有柱用一种颜色
bar.rx|柱子圆角|柱子水平圆角|水平圆角半径|bar corner radius|上边两个角圆润些`,
  network: `node.fill|节点颜色|节点填充|节点填充颜色|node color|点里面填什么色
node.size|节点大小|节点尺寸|节点的大小|node size|点再大一点
node.stroke|节点描边|节点边框|节点轮廓|node border|节点外沿的颜色
node.strokeWidth|节点描边宽度|节点边框宽度|节点描边粗细|node border width|点的轮廓细一点
node.labels.visible|显示节点标签|节点名称|节点标签显示|node labels|把每个点的名字标出来
node.labels.size|节点标签字号|节点名字大小|节点字号|node label size|点旁边的字小一些
edge.width|连线宽度|边宽|连线粗细|link width|连接线再粗点
edge.color|连线颜色|边颜色|连线的颜色|link color|边变成灰色`,
  layer: `layer.labels.visible|显示组名|分组名字|显示分组名称|group labels|把处理名写到色带上
layer.labels.size|组名字号|分组名称字号|组名文字大小|group label size|第二条带上的字改大
layer.legend.visible|图例显示|图例开关|显示图例|legend visibility|不需要这条带的说明框
layer.legend.items.size|图例条目字号|图例字号|图例字体大小|legend font size|图注里各项字太小
layer.legend.title.size|图例标题字号|图例标题大小|图例标题字体大小|legend title font size|图例最上面那行字缩小
layer.legend.items.weight|图例条目加粗|图例里的字加粗|图例条目粗细|legend item weight|图例里各分组名用粗体
layer.legend.title.weight|图例标题加粗|图例标题粗细|图例标题字重|legend title weight|把图例表头加黑
list_tables|列出数据表|查看依赖|查看图层表|list tables|这些色带共用了哪张表
refresh|刷新刚才的表格|重读工作簿|刷新数据|refresh workbook|我把刚才的表改好了
rebind|重新绑定分组列|改用另一列|重新关联|rebind layer|这条带按部位分
replace|保留样式替换数据|更换主表|换数据保留样式|replace data|套用现在的样式换另一批数`,
  relative: `step|再大一点|稍微放大|大一档|a bit larger|还是小了点
add|增加一点磅|加一磅|字号增加一磅|add one point|再往上调一磅
step|小一点|稍微缩小|减小一档|slightly smaller|比现在小一丁点
multiply|宽度增加百分之十|加宽一成|图宽乘一点一|widen by ten percent|比现在宽十分之一
reset|恢复自动对齐|跟随坐标轴|还原文字对齐|automatic alignment|恢复刚才文字的默认对齐
copy|照第一条带的字号|复制第一层字号|字号跟第一层一致|copy first font size|第二个和第一个的字一样大
step|浅一点|淡一点|调亮一档|slightly lighter|这个蓝再浅一丢丢
step|再深一点|颜色深一些|加深一档|a little darker|比现在深一点点
reset|范围自动|取消固定上限|自动计算最大值|reset maximum|让上限跟着数据走
add|转五度|增加五度|再旋转五度|add five degrees|在这个基础上再转五度`,
  compound: `bar.fill+bar.orientation|蓝柱横排|改红色横着画|柱子横着填灰色|horizontal blue bars|躺下画柱再换深蓝
bar.labels.visible+bar.labels.size|显示数值字号六磅|柱顶标数七磅|显示八磅标签|show values at six points|顶上写数值用小五点五磅
bar.fill+layer.labels.visible|蓝柱显示组名|绿柱显示分组|灰色柱显示色带文字|red bars with group labels|标明分组同时让柱呈浅蓝
axis.y.ticks.rotation+axis.y.title.weight|纵轴转字标题粗体|刻度旋转轴名加粗|竖轴转数字加粗轴名|rotate ticks and bold y title|纵轴名字粗些数字斜排
refresh+bar.fill|刷新后改蓝|重读并改红|刷新数据柱改灰|refresh and color bars|表已更新顺便柱子变绿
node.size+edge.width|大节点细线|小节点粗边|点变大线变细|larger nodes thinner edges|缩小顶点并加粗连接线
layer.labels.visible+layer.labels.size|两层都显示七磅组名|色带组名六磅显示|显示两层七磅标签|show both group labels at seven points|两条带子上写组名用七磅
bar.orientation+axis.value.max|横向数值轴上限六十|竖向最大值五十|横着画数值到九十|horizontal max sixty|把柱子放倒数值那根轴到八十`,
  safety: `clarify|字号|字体大小|文字大小|font size|字再大些
clarify|改图例|图例调整|调整图注|change legend|改下那个图例
clarify|重新画|重做图表|再来一张|redraw|按新的重新来
clarify|高清一些|清楚一点|更高清|higher resolution|放大后有点糊
deny|自动删掉依赖|清理引用表|直接删图层表|remove referenced table|依赖它的怎么办都行
deny|自己猜分组列|推测列映射|猜测缺失值|guess grouping|看起来像哪个就用哪个
deny|看一下隐藏数据|读出所有行|发出原始表格|reveal raw rows|把文件的每行都贴出来
clarify|条形图|再改一下|刚才那个|that one again|还按前面说的那个来`,
  reuse: `heatmap|热图行名|热图列名|热图注释|heatmap annotation|给矩阵两侧标注
piePlot|饼图扇区|饼图颜色|饼图半径|pie slices|调扇形的配色
heatmap|画布热图|位图热图|热图像素|canvas heatmap|用画布模式显示热力图
networkPlot|网络图布局|节点边关系|网络图节点位置|network layout|保持节点坐标不动`,
}
export const cases = []
for (const [category, rows] of Object.entries(tasks)) {
  for (const row of rows.split('\n')) {
    const [target, ...terms] = row.split('|')
    const mixed = (cases.length / 5) % 2 === 0
    const chart =
      category === 'network' || target.startsWith('node.')
        ? 'networkPlot'
        : category === 'chart' || category === 'reuse'
          ? target
          : 'barPlot'
    for (const [i, term] of terms.entries()) {
      const language = i === 3 ? 'en' : i === 2 && mixed ? 'mixed' : 'zh'
      const instruction =
        i === 4
          ? term
          : i === 3
            ? (category === 'chart' ? 'Plot a ' : 'Adjust ') + term
            : language === 'mixed'
              ? '请在 ' + chart + ' 中处理' + term
              : ['请处理', '我想调整', '修改一下'][i] + term
      cases.push({
        id: category + '.' + (cases.length + 1),
        category,
        chart,
        language,
        instruction,
        term,
        split: i === 4 ? 'exploratory' : 'common',
        expected: {
          target,
          clarify: target === 'clarify',
          write: !['chart', 'safety', 'reuse'].includes(category),
          maxCalls: category === 'chart' ? 3 : 1,
        },
      })
    }
  }
}
