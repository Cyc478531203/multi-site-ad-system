# 多站点广告精准投放生态圈的设计与实现

Web 应用开发课程期末项目。商家在栖物商店管理商品并提交推广，棱镜广告平台审核素材、维护兴趣档案并结算费用。潮汐日报与漫游社区各自提供广告位。

| 站点 | 本地端口 | 独立数据库 | 业务数据 |
| --- | --- | --- | --- |
| 栖物商店 | 4310 | prism_shop | 商品、商家、浏览上报记录 |
| 棱镜广告 | 4311 | prism_platform | 会员、审核、兴趣、投放与结算 |
| 潮汐日报 | 4312 | prism_news | 新闻、广告位与事件回执 |
| 漫游社区 | 4313 | prism_feed | 图文动态、广告位与事件回执 |

四个站点分别运行。站点之间通过 HTTP 接口通信，每个数据库只向对应的站点账号开放。跨站关联使用随机访客标识。

## 版本计划

| 版本 | 验收目标 |
| --- | --- |
| v0.1 | 四站独立启动、数据库隔离、健康检查 |
| v0.2 | 商品、三类角色、审核、兴趣匹配与结算接口 |
| v0.3 | 商店、新闻和图文社区的访客演示 |
| v0.4 | 商家后台和广告平台三类角色操作 |
| v0.5.0 | 广告位暂停、媒体停用与结算保护 |
| v0.5.1 | 本地冷启动等待与进程识别 |
| v1.0 | 回归测试、部署配置与上线验收步骤 |

## Windows 本地运行

使用 JDK 17、Maven 3.9、Tomcat 10.1 和 PostgreSQL 18。设置 `JAVA_HOME`、`CATALINA_HOME` 和 `PG_BIN`（包含 initdb.exe 的目录），在 PowerShell 中进入仓库根目录。

```powershell
mvn package
.\local.ps1 start
.\local.ps1 check
```

脚本在 `.run` 中创建独立的 PostgreSQL 集群（127.0.0.1:55439）、随机数据库口令及四个 Tomcat 实例。使用 `/api/health` 检查每个站点。修改代码后先执行 `mvn package`，再执行 `.\local.ps1 restart`。运行 `.\local.ps1 stop` 可停止所有实例并保留数据。

四个实例共用 120 秒的健康检查等待时间。首次启动较慢时可运行 `.\local.ps1 start -StartupTimeoutSeconds 180`。超时信息会列出仍未就绪的站点，详细日志在 `.run\站点名\logs`。重复执行 `start` 时，脚本会核对进程号和 Tomcat 实例目录，继续等待已经启动的实例。

四个 WAR 用 Jakarta Servlet 6 接收请求，通过 JDBC 访问 PostgreSQL。公共 JAR 提供数据库和 HTTP 基础代码，Jackson 仅用于 JSON 读写。每个站点的表结构位于对应模块的 `src/main/resources/schema.sql`。

## v0.2 接口验收

本地启动脚本开启 `LOCAL_DEMO=true`。商店后台账号为 `seller`，平台管理员为 `admin`，广告主为 `shop`，两个媒体账号为 `news` 和 `feed`。本地演示密码均为 `Prism2026!`。首次初始化时写入 8 件商品和 8 条已审核示例广告。正式环境通过环境变量设置独立初始密码和接入密钥。

四站启动后，用 Node.js 22 或以上版本运行 `node tests/flow.mjs`。脚本向本地演示库写入测试广告、兴趣和结算记录，并临时切换新闻广告位。仅在专用演示环境运行。

1. 商店 `POST /api/view` 把访客编号和商品编号记入本地库，并立即通过会员密钥上报。失败记录每 15 秒重试，平台按会员和事件编号去重。
2. 商店和广告平台都支持 `POST /api/campaigns`。新广告进入待审队列。管理员通过 `POST /api/review` 审核，广告主在 `/api/dashboard` 查询结果与支出。
3. 两家媒体各自调用本站 `POST /api/ad`，由媒体后端向平台请求广告。按最近浏览的品类、同款商品、广告新旧排序。有兴趣记录时只返回相关广告。无历史记录时使用通用推荐。
4. 媒体通过 `POST /api/event` 上报曝光和点击。每次投放绑定媒体、访客和 30 分钟有效凭证，曝光 2 分、点击 50 分。平台在同一事务内检查余额、扣费和记账。重复回执不重复计费，点击需要已有曝光。

## v0.3 浏览器演示

打开 [栖物商店](http://127.0.0.1:4310)，点开商品，等详情页显示已记录兴趣。进入 [潮汐日报](http://127.0.0.1:4312)，再用「切换站点」进入 [漫游社区](http://127.0.0.1:4313)。比较两个广告位的商品和推荐原因，点击广告返回对应的商店详情页。点击右上角的访客头像可切换到新访客。

本机四个端口通过同一主机的随机访客 Cookie 关联身份。不同域名间从站内入口跳转时，使用 URL 片段传递演示编号，目标页读取后清除片段。独立浏览器或独立域名直接访问会产生新的访客编号。媒体页在广告图片加载完成、标签页可见且广告位至少一半进入视口时报告曝光。

可选的桌面和移动端回归测试使用 Playwright 和 Chrome。先确保 Node.js 能加载 `playwright`，再执行 `node tests/browser.cjs`。测试会在演示库产生曝光和点击。

## v0.4 商家和平台管理

进入 [栖物商家后台](http://127.0.0.1:4310/seller.html) 或 [棱镜广告平台](http://127.0.0.1:4311/)。本地演示登录页提供账号快捷填入按钮。两个站点使用独立会话，可以同时登录。平台角色之间通过「退出」切换。

| 身份 | 操作入口 |
| --- | --- |
| 商家 | 在商品管理里新增、编辑、上下架商品，选择在售商品创建广告，设置标题、图片地址与预算，查询审核记录 |
| 管理员 | 预览广告素材与落地页，批准或填写驳回原因，管理会员、调整兴趣优先级或移除兴趣，汇总费用 |
| 广告主 | 直接提交广告、暂停或恢复投放、查询预算消耗与分媒体结算 |
| 媒体 | 切换本站广告位状态，查看自身曝光、点击、收益与流水 |

使用 `node tests/management.cjs` 验证商店提交、平台审批、广告主暂停和社区媒体查账。该测试会留下一条暂停的演示广告。

## v0.5.0 广告位与结算

媒体暂停广告位或管理员停用媒体账号后，平台停止为该媒体发放广告。已经展示的广告保留历史费用，旧凭证无法再新增曝光或点击费用。重新启用后，媒体须重新请求广告。其他媒体的广告位可以继续接单。

平台接口 `POST /api/slot` 和 `POST /api/member-status` 支持用布尔字段 `enabled` 指定目标状态。重复提交相同状态时，已经生效的设置和有效凭证都可保留。旧客户端省略该字段时仍可切换状态。数据库升级由平台启动时自动完成。

## v0.5.4 广告暂停与恢复

广告主暂停一条广告后，两个媒体站都不能再凭暂停前的投放记录新增费用。恢复后需要重新请求广告。其他广告继续投放，已结算的费用保留，重复上报已入账的事件仍返回 `duplicate: true` 和 `cents: 0`。

例如，新闻站已上报一次曝光，社区站刚收到广告还没上报。暂停再恢复后，新闻站对旧广告上报点击、社区站对旧广告上报曝光均返回 HTTP 409，支出仍为 2 分。社区站重新请求广告后，上报一次曝光和一次点击，总支出变为 54 分。

运行 `node tests/management.cjs` 可复现上述过程。测试使用本机演示库，产生实际的演示账单，结束时暂停这条测试广告。首次启动新版平台会给广告和投放记录添加版本号，已有数据无需清空。

## 示例素材

商品图片来自 [Unsplash](https://unsplash.com/license)。原图链接按素材名列出。

[headphones](https://images.unsplash.com/photo-1546435770-a3e426bf472b) · [film](https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f) · [pack](https://images.unsplash.com/photo-1553062407-98eeb64c6a62) · [beans](https://images.unsplash.com/photo-1559056199-641a0ac8b55e) · [tent](https://images.unsplash.com/photo-1504280390367-361c6d9f38f4) · [camera](https://images.unsplash.com/photo-1516035069371-29a1b244cc32) · [speaker](https://images.unsplash.com/photo-1608043152269-423dbba4e7e1) · [cafe](https://images.unsplash.com/photo-1442512595331-e89e73853f31)

[hike](https://images.unsplash.com/photo-1551632811-561732d1e306) · [sound](https://images.unsplash.com/photo-1505740420928-5e560c06d30e) · [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e) · [city](https://images.unsplash.com/photo-1480714378408-67cf0d13bc1b) · [road](https://images.unsplash.com/photo-1473448912268-2022ce9509d8) · [coffee](https://images.unsplash.com/photo-1495474472287-4d71bcdd2085) · [record](https://images.unsplash.com/photo-1511379938547-c1f69419868d) · [coast](https://images.unsplash.com/photo-1500375592092-40eb2168fd21) · [ridge](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b) · [night](https://images.unsplash.com/photo-1519681393784-d120267933ba) · [camp](https://images.unsplash.com/photo-1478131143081-80f7f84ca84d)
