package edu.prism;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;

@WebServlet(value = "/api/*", loadOnStartup = 1)
public final class PlatformServlet extends Api {
    public PlatformServlet() {
        super("platform");
    }

    @Override
    protected void seed(Db db) throws Exception {
        initialMember(db, "admin", "系统管理员", "admin");
        initialMember(db, "shop", "栖物商店", "advertiser");
        initialMember(db, "news", "潮汐日报", "publisher");
        initialMember(db, "feed", "漫游社区", "publisher");
        if ("true".equals(System.getenv("LOCAL_DEMO")) && db.one("SELECT 1 FROM campaigns LIMIT 1") == null) {
            String[][] samples = {
                {"静界 H7 降噪耳机", "音频", "headphones"},
                {"拾光 One 即影相机", "影像", "film"},
                {"远行 24L 轻量背包", "户外", "pack"},
                {"晨屿 中烘焙咖啡豆", "咖啡", "beans"},
                {"森野 双人帐篷", "户外", "tent"},
                {"黑曜 微单相机套装", "影像", "camera"},
                {"声场 Go 便携音箱", "音频", "speaker"},
                {"雾白 陶瓷手冲套装", "咖啡", "cafe"}
            };
            for (int i = 0; i < samples.length; i++) {
                String[] ad = samples[i];
                db.update("""
                        INSERT INTO campaigns(owner,title,category,image,landing,product,budget,status)
                        VALUES('shop',?,?,?,?,?,50000,'approved')
                        """, ad[0], ad[1], env("SHOP_URL") + "/images/" + ad[2] + ".jpg",
                        env("SHOP_URL") + "/?product=" + (i + 1), i + 1);
            }
        }
    }

    private void initialMember(Db db, String username, String name, String role) throws Exception {
        String hash = "admin".equals(role) ? null : Access.keyHash(env(username.toUpperCase(Locale.ROOT) + "_KEY"));
        if (db.one("SELECT 1 FROM members WHERE username=?", username) == null) {
            db.update("INSERT INTO members(username,name,role,password_hash,key_hash) VALUES(?,?,?,?,?)",
                    username, name, role, Access.password(Access.initialPassword(username)), hash);
        } else if (hash != null) {
            db.update("UPDATE members SET key_hash=? WHERE username=?", hash, username);
        }
    }

    @Override
    protected Object route(Db db, String path, JsonNode body, HttpServletRequest request) throws Exception {
        if (path.startsWith("POST /partner/")) {
            var member = db.one("""
                    SELECT username,role FROM members WHERE username=? AND key_hash=? AND enabled
                    """, request.getHeader("X-Member"), Access.keyHash(bearer(request)));
            if (member == null) throw new Problem(403, "会员未启用或接入密钥错误");
            return partner(db, path, body, member);
        }
        if (path.equals("POST /login")) {
            var user = db.one("SELECT * FROM members WHERE username=? AND enabled", field(body,"username",40));
            if (user == null || !Access.matches(field(body,"password",128), (String) user.get("password_hash"))) {
                throw new Problem(401, "账号或密码错误，或会员已停用");
            }
            Access.login(request, (String) user.get("username"));
            return OK;
        }
        if (path.equals("POST /logout")) {
            Access.logout(request);
            return OK;
        }
        String username = Access.username(request);
        var user = db.one("SELECT username,name,role,slot_enabled FROM members WHERE username=? AND enabled", username);
        if (user == null) throw new Problem(401, "请登录有效会员账号");
        String role = (String) user.get("role");
        if (path.equals("GET /dashboard")) return Reports.dashboard(db, user);
        if (role.equals("admin")) return admin(db, path, body);
        if (role.equals("advertiser")) {
            if (path.equals("POST /campaigns")) return submit(db, username, body, false);
            if (path.equals("POST /toggle")) return toggle(db, username, body);
        }
        if (role.equals("publisher") && path.equals("POST /slot")) {
            Boolean enabled = requestedState(body);
            return required(db.one("""
                    UPDATE members SET slot_enabled=coalesce(?, NOT slot_enabled),
                        slot_revision=slot_revision + CASE WHEN slot_enabled IS DISTINCT FROM ? THEN 1 ELSE 0 END
                    WHERE username=? AND enabled RETURNING slot_enabled, true AS ok
                    """, enabled, enabled, username));
        }
        throw new Problem(403, "当前角色无权操作");
    }

    // Older clients omit enabled and expect a toggle. New clients can retry an explicit target state.
    private Boolean requestedState(JsonNode body) {
        if (!body.has("enabled")) return null;
        if (!body.get("enabled").isBoolean()) throw new Problem(400, "启用状态必须为布尔值");
        return body.get("enabled").booleanValue();
    }

    private String bearer(HttpServletRequest request) {
        String value = request.getHeader("Authorization");
        if (value == null || !value.startsWith("Bearer ")) throw new Problem(401, "缺少接入密钥");
        return value.substring(7);
    }

    private Object partner(Db db, String path, JsonNode body, Map<String,Object> member) throws Exception {
        String name = (String) member.get("username");
        if ("advertiser".equals(member.get("role"))) {
            return switch (path) {
                case "POST /partner/visit" -> Delivery.visit(db, name, body);
                case "POST /partner/campaigns" -> submit(db, name, body, true);
                case "POST /partner/report" -> Reports.campaigns(db, name);
                case "POST /partner/retire" -> {
                    db.update("UPDATE campaigns SET status='rejected',reason='商品已下架' WHERE owner=? AND product=?",
                            name, number(body,"product"));
                    yield OK;
                }
                default -> throw new Problem(403, "广告主接口无效");
            };
        }
        if ("publisher".equals(member.get("role"))) {
            if (path.equals("POST /partner/ad")) return Delivery.choose(db, name, body);
            if (path.equals("POST /partner/event")) return Delivery.charge(db, name, body);
        }
        throw new Problem(403, "无权访问此接口");
    }

    private Object submit(Db db, String owner, JsonNode body, boolean fromShop) throws Exception {
        Integer product = fromShop ? number(body,"product") : null;
        String landing = url(body,"landing");
        if (owner.equals("shop") && landing.startsWith(env("SHOP_URL") + "/?product=")) {
            String id = landing.substring(landing.lastIndexOf('=') + 1);
            if (id.matches("[1-9][0-9]{0,8}")) product = Integer.valueOf(id);
        }
        return db.one("""
                INSERT INTO campaigns(owner,title,category,image,landing,product,budget)
                VALUES(?,?,?,?,?,?,?) RETURNING id,status
                """, owner, field(body,"title",70), category(body), url(body,"image"), landing, product, number(body,"budget"));
    }

    private Object toggle(Db db, String owner, JsonNode body) throws Exception {
        return required(db.one("""
                UPDATE campaigns SET status=CASE WHEN status='approved' THEN 'paused' ELSE 'approved' END,
                    campaign_revision=campaign_revision+1
                WHERE id=? AND owner=? AND status IN ('approved','paused') RETURNING status
                """, number(body,"id"), owner));
    }

    private Object setMemberStatus(Db db, JsonNode body) throws Exception {
        String username = field(body,"username",32);
        Boolean requested = requestedState(body);
        db.begin();
        var member = required(db.one("""
                SELECT role,enabled FROM members WHERE username=? AND role<>'admin' FOR UPDATE
                """, username));
        boolean previous = (boolean)member.get("enabled");
        boolean enabled = requested == null ? !previous : requested;
        if (enabled != previous) {
            db.update("""
                    UPDATE members SET enabled=?,
                        slot_revision=slot_revision + CASE WHEN role='publisher' THEN 1 ELSE 0 END
                    WHERE username=?
                    """, enabled, username);
            if ("advertiser".equals(member.get("role"))) {
                // Use the same receipt boundary as campaign pause/resume. Never rewrite the ledger.
                db.update("""
                        UPDATE campaigns SET campaign_revision=campaign_revision+1
                        WHERE owner=? AND status='approved'
                        """, username);
            }
        }
        db.commit();
        return Map.of("enabled",enabled);
    }

    private Object admin(Db db, String path, JsonNode body) throws Exception {
        return switch (path) {
            case "POST /review" -> {
                String status = field(body,"status",12);
                if (!Set.of("approved","rejected").contains(status)) throw new Problem(400, "审核结果无效");
                String reason = status.equals("rejected") ? field(body,"reason",180) : "";
                var changed = db.one("""
                        UPDATE campaigns SET status=?,reason=? WHERE id=? AND status='pending' RETURNING id,status
                        """, status, reason, number(body,"id"));
                if (changed == null) throw new Problem(409, "该广告不在待审队列中");
                yield changed;
            }
            case "POST /members" -> {
                String username = field(body,"username",32);
                String role = field(body,"role",20);
                String password = field(body,"password",128);
                if (!username.matches("[a-z][a-z0-9_]{2,31}") || password.length() < 12
                        || !Set.of("advertiser","publisher").contains(role)) throw new Problem(400, "请检查账号、角色和密码长度");
                String key = UUID.randomUUID().toString() + UUID.randomUUID();
                db.update("INSERT INTO members(username,name,role,password_hash,key_hash) VALUES(?,?,?,?,?)",
                        username, field(body,"name",40), role, Access.password(password), Access.keyHash(key));
                yield Map.of("key", key);
            }
            case "POST /member-status" -> setMemberStatus(db,body);
            case "POST /interest" -> {
                String visitor = visitor(body);
                String category = category(body);
                switch (field(body,"action",12)) {
                    case "remove" -> db.update("DELETE FROM interests WHERE visitor=? AND category=?", visitor, category);
                    case "prefer" -> db.update("""
                            INSERT INTO interests(visitor,category,views) VALUES(?,?,0)
                            ON CONFLICT(visitor,category) DO UPDATE SET seen_at=clock_timestamp()
                            """, visitor, category);
                    default -> throw new Problem(400, "兴趣操作无效");
                }
                yield OK;
            }
            default -> throw new Problem(403, "管理员接口无效");
        };
    }
}
