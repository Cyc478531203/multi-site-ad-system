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
| v0.3 | 四站页面与完整浏览器演示 |
| v1.0 | 回归测试、部署配置与上线验收步骤 |

## Windows 本地运行

使用 JDK 17、Maven 3.9、Tomcat 10.1 和 PostgreSQL 18。设置 `JAVA_HOME`、`CATALINA_HOME` 和 `PG_BIN`（包含 initdb.exe 的目录），在 PowerShell 中进入仓库根目录。

```powershell
mvn package
.\local.ps1 start
.\local.ps1 check
```

脚本在 `.run` 中创建独立的 PostgreSQL 集群（127.0.0.1:55439）、随机数据库口令及四个 Tomcat 实例。使用 `/api/health` 检查每个站点。修改代码后先执行 `mvn package`，再执行 `.\local.ps1 restart`。运行 `.\local.ps1 stop` 可停止所有实例并保留数据。

四个 WAR 用 Jakarta Servlet 6 接收请求，通过 JDBC 访问 PostgreSQL。公共 JAR 提供数据库和 HTTP 基础代码，Jackson 仅用于 JSON 读写。每个站点的表结构位于对应模块的 `src/main/resources/schema.sql`。

## v0.2 接口验收

本地启动脚本开启 `LOCAL_DEMO=true`。商店后台账号为 `seller`，平台管理员为 `admin`，广告主为 `shop`，两个媒体账号为 `news` 和 `feed`。本地演示密码均为 `Prism2026!`。首次初始化时写入 8 件商品和 8 条已审核示例广告。正式环境通过环境变量设置独立初始密码和接入密钥。

四站启动后，用 Node.js 22 或以上版本运行 `node tests/flow.mjs`。脚本向本地演示库写入测试广告、兴趣和结算记录，并临时切换新闻广告位。仅在专用演示环境运行。

1. 商店 `POST /api/view` 把访客编号和商品编号记入本地库，并立即通过会员密钥上报。失败记录每 15 秒重试，平台按会员和事件编号去重。
2. 商店和广告平台都支持 `POST /api/campaigns`。新广告进入待审队列。管理员通过 `POST /api/review` 审核，广告主在 `/api/dashboard` 查询结果与支出。
3. 两家媒体各自调用本站 `POST /api/ad`，由媒体后端向平台请求广告。按最近浏览的品类、同款商品、广告新旧排序。有兴趣记录时只返回相关广告。无历史记录时使用通用推荐。
4. 媒体通过 `POST /api/event` 上报曝光和点击。每次投放绑定媒体、访客和 30 分钟有效凭证，曝光 2 分、点击 50 分。平台在同一事务内检查余额、扣费和记账。重复回执不重复计费，点击需要已有曝光。

## 示例素材

商品图片来自 [Unsplash](https://unsplash.com/license)。原图链接按素材名列出。

[headphones](https://images.unsplash.com/photo-1546435770-a3e426bf472b) · [film](https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f) · [pack](https://images.unsplash.com/photo-1553062407-98eeb64c6a62) · [beans](https://images.unsplash.com/photo-1559056199-641a0ac8b55e) · [tent](https://images.unsplash.com/photo-1504280390367-361c6d9f38f4) · [camera](https://images.unsplash.com/photo-1516035069371-29a1b244cc32) · [speaker](https://images.unsplash.com/photo-1608043152269-423dbba4e7e1) · [cafe](https://images.unsplash.com/photo-1442512595331-e89e73853f31)
