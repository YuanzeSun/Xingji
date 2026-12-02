# 行迹 · 票据存档

用手机或电脑收录火车票和登机牌，在票夹、地图和统计中回顾旅行。

[在线使用](https://yuanzesun.github.io/Xingji/) · 可进入示例模式体验

## 功能

- **录入票据** 从票夹右上角分别录入机票和火车票，支持手动填写、扫码、上传火车票票面照片和铁路电子报销凭证 PDF。
- **导入乘车记录** 在电脑上通过 12306 铁路畅行积分明细查询乘车记录，逐张核对后保存。
- **还原票面** 支持各版红色软纸票、蓝色磁介质票、列车移动补票、纸质报销凭证、退票费报销凭证和登机牌。
- **补全行程** 查询列车和航班资料，记录经停、车组、机型、行李等信息。缺少铁路线时可按时刻表推算参考线路。火车票详情可查看沿线地表海拔，机票详情可对照计划与实际起降。
- **回顾旅行** 按月份整理票夹，从地图上的地点和线路打开相关票据，对照参考航路与实际航迹，叠加飞行情报区和区域管制区，逐段播放全部或单年行程。分别统计火车和飞机的在途时间、里程、乘坐次数和票价总额，也可查看铁路线足迹、落地延误分布、航司、车型、机型和多次乘坐的同一列车或飞机。
- **游乐场** 点亮乘坐过的铁路区段，探索两站之间的线路，或按省份、城市查看中国足迹，可选择计入途经地区。
- **导出与同步** 导出票据图片和旅行纪念册，支持 JSON 备份恢复、GitHub 私有仓库和 Cloudflare D1 同步，以及预览和清理废弃票据字段。保存常用证件和常旅客会员号供录入时预填。

## 效果预览

以下为虚构行程示例。

### 票据录入

![按月份整理的票夹、联程登机牌与票据录入入口](docs/images/ticket-entry.jpg)

![从 12306 积分明细选择乘车记录](docs/images/rail-points-import.jpg)

### 票面

![火车票票面预览，包括四版红色软纸票、蓝色磁介质票、列车移动补票、纸质和电子报销凭证、退票费凭证](docs/images/rail-ticket-matrix.png)

![北京首都经东京羽田到旧金山的两段联程登机牌，首段带中转行李牌](docs/images/boarding-pass.png)

### 票据详情

![火车票详情、含跨日虚线和日出日落标识的时间轴、时刻表和沿线地表海拔](docs/images/rail-ticket-details.jpg)

![登机牌详情、联程时间轴和本次航迹与参考航路对照](docs/images/boarding-pass-details.jpg)

### 行程地图与路线播放

![行程地图显示真实航迹与铁路线，并按行程顺序播放](docs/images/journey-map-playback.gif)

![同一航线的参考航路、实际航迹与相关机票](docs/images/flight-route-tracks.jpg)

![G21 铁路线路、晨昏线与沿线海拔剖面联动播放](docs/images/rail-route-playback.gif)

![北京首都至东京羽田的示例航迹回放与晨昏线](docs/images/flight-track-playback.gif)

### 游乐场

![铁路足迹在全国铁路底图上点亮已乘坐的区段，顶部可切换到两站线路探索](docs/images/rail-playground.jpg)

![中国足迹地图按省份高亮出发、到达及仅途经的地区](docs/images/place-footprints.jpg)

### 数据统计

![数据统计、落地延误分布、未识别机型明细与铁路线足迹](docs/images/statistics.jpg)

### 旅行纪念册

![旅行纪念册封面与内页](docs/images/journey-album-preview.png)

[查看示例 PDF](docs/examples/journey-album.pdf)
