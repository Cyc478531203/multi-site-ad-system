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
