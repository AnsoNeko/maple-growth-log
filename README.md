# 枫岛成长簿

原生微信小程序，面向冒险岛国服怀旧服。用微信开发者工具打开这个目录并编译即可使用。当前包内有 14,394 条可搜索的资料索引，另有原图标、地图坐标和路线、经验表及练级榜快照。

## 使用

需要真机预览、上传或云开发时，在本地 `project.private.config.json` 中设置自己的 `appid`。仓库中的 `project.config.json` 使用游客模式占位值。

- 在冒险图鉴搜索名称或游戏 ID，也可进入掉落查询、地图路线和练级推荐。试搜「麦加」或 `12100`，查看彩虹村东郊平原及坐标 `(-21, 95)`。
- 在地图路线中选起点和目的地。「射手村公园 → 诺特勒斯号码头」可通过出租车抵达，支持切换为仅步行。离线路线基于 DVG 区域传送关系和已核对的路线，其他连接可以通过在线接口补充。
- 在成长规划中选择职业和等级。推荐使用枫记的职业与等级段经验中位数估算耗时。默认从本级起点计算，精确本级经验和目标等级可在估算设置里填写。
- 从道具、任务或成就详情把获取步骤加入计划。角色与任务进度保存在当前设备。

## 在线数据

开发者工具可直接测试向 DVG 发起公开 GET 查询。体验版和正式版的直连依赖微信后台的合法请求域名配置，也可以部署随项目提供的 [dvgCatalog 云函数](cloudfunctions/dvgCatalog)。使用 Node.js 20.19，设置 20 秒超时，安装依赖，并在 [envList.js](miniprogram/envList.js) 写入已部署的云环境 ID。站点或网络拒绝请求时，小程序继续提供离线索引和已收录的路线。 [CloudBase 运行环境](https://docs.cloudbase.net/cloud-function/runtime-support)

索引包括 5,184 张地图、1,079 名 NPC、1,251 种怪物、2,486 条任务和成就，以及 4,394 条技能、道具和装备。完整坐标、掉落和详情字段的覆盖随数据来源而异。图标使用 DVG 展示的原图，部分常用图标随包提供。 [DVG 资料站](https://mxdc.dvg.cn/) [地图工具](https://mxdc.dvg.cn/tools/maptools-v3/) [练级效率榜](https://mxdc.dvg.cn/tools/class-popularity/?board=grind)

## 校验

```powershell
npm ci --prefix cloudfunctions/dvgCatalog
node --test scripts/check.cjs
```

测试包含中文地图名称、出租车路线、原图标、75 级海盗无需填写经验效率即可获取练级推荐、存档及网络失败回退。
