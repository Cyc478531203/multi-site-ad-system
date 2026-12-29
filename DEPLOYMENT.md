# 四站部署配置和验收

目前仅完成本机演练。服务器地址、域名和证书待确定。本机脚本只监听回环地址，不能用来开放公网访问。

## 1. 准备四个独立实例

用 JDK 17 和 Maven 在项目根目录执行 `mvn clean package`。每个站点使用独立的 Tomcat 10.1 进程、实例目录和 PostgreSQL 登录角色。将各自的 WAR 复制到对应实例的 `webapps/ROOT.war`。静态资源和接口都从域名根路径提供。

| 实例 | 构建产物 | 数据库和同名角色 | 首次登录密码变量 | 会员密钥变量 |
| --- | --- | --- | --- | --- |
| 商店 | `shop/target/shop.war` | `prism_shop` | `SELLER_PASSWORD` | `SHOP_KEY` |
| 平台 | `platform/target/platform.war` | `prism_platform` | `ADMIN_PASSWORD`、`SHOP_PASSWORD`、`NEWS_PASSWORD`、`FEED_PASSWORD` | `SHOP_KEY`、`NEWS_KEY`、`FEED_KEY` |
| 新闻 | `news/target/news.war` | `prism_news` | 无 | `NEWS_KEY` |
| 社区 | `feed/target/feed.war` | `prism_feed` | 无 | `FEED_KEY` |

由数据库管理员创建四个普通登录角色和四个空库，每个库归同名角色所有。分别撤销各库向 PUBLIC 授予的权限，例如 `REVOKE ALL ON DATABASE prism_shop FROM PUBLIC;`。四个角色之间不要授予成员关系。用下面的查询检查四个角色对四个库的 16 种组合，只有同名的四行应返回真。

```sql
WITH sites(name) AS (
  VALUES ('prism_shop'), ('prism_platform'), ('prism_news'), ('prism_feed')
)
SELECT r.name AS login, d.name AS database,
       has_database_privilege(r.name, d.name, 'connect') AS allowed
FROM sites r CROSS JOIN sites d
ORDER BY 1, 2;
```

## 2. 按进程注入配置

- 每站设置 `LOCAL_DEMO=false`。使用独立的 `DB_URL`、`DB_USER`、`DB_PASSWORD`。商店连接串的格式为 `jdbc:postgresql://数据库主机:5432/prism_shop`。每个 Java 进程只接收自己那一行的账号和密钥。
- 四站都需要 `SHOP_URL`、`PLATFORM_URL`、`NEWS_URL`、`FEED_URL`。填入浏览器可访问的完整站点地址，带协议和必要端口，末尾不加斜杠。正式域名使用 HTTPS。商店生成广告图片和落地页时会保存当前地址，应在首次投放前确定。
- 商店、新闻和社区可以单独设置 `PLATFORM_INTERNAL_URL`，供后端请求广告平台。省略时使用 `PLATFORM_URL`。平台的三个会员密钥各自独立，并与相应站点的同名变量一致。
- 五个初始登录密码独立生成，每个 12 至 128 位，由服务管理器注入。密码仅在首次建号时写入，修改环境变量不会重置已有账号。平台启动时会同步会员密钥，更新时也要同步对应站点。
- 保留本地 `.run` 目录供本机使用。服务器单独生成凭据，禁止将本地演示库、密钥文件、日志或数据库管理员口令打包进 WAR。首次启动仍会初始化商品和媒体内容，平台没有预审通过的广告。

## 3. 验收和回退

1. 先启动平台，再启动三个会员站。依次访问各自的 `/api/health`，核对 `ok` 为真且 `site` 与实例相符。`/api/config` 只应包含四个公开地址、站点名和 `demo: false`。
2. 使用商家账号选择商品，提交 54 分预算的广告。管理员审核后，用同一访客从商品详情页的站内入口进入新闻和社区。两站应推荐对应商品。跨域时使用站内链接传递访客编号。
3. 两家媒体各确认一次曝光，社区再确认一次点击。预期新闻 2 分、社区 52 分，广告主支出 54 分，差额 0。重启四站和数据库，重新登录后核对同一广告编号的账单。本机可按 [README](README.md#部署前本地演练) 自动完成接口验收，脚本只访问独立演练端口。
4. 更新前记录版本和配置，备份四个数据库和原 WAR。若需回退，先暂停流量，检查表结构是否向后兼容，再恢复上一版 WAR 和配置。涉及数据恢复时先核对备份时间与新增账单，避免覆盖新记录。重新通过健康检查和对账后再恢复访问。
