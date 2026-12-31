package edu.prism;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import java.util.concurrent.*;

@WebServlet(value = "/api/*", loadOnStartup = 1)
public final class ShopServlet extends Api {
    private final PlatformClient client = new PlatformClient("shop");
    private final ScheduledExecutorService retry = Executors.newSingleThreadScheduledExecutor();

    public ShopServlet() {
        super("shop");
    }

    @Override
    protected void seed(Db db) throws Exception {
        if (db.one("SELECT 1 FROM seller LIMIT 1") == null) {
            db.update("INSERT INTO seller VALUES('seller',?)", Access.password(Access.initialPassword("seller")));
        }
        retry.scheduleWithFixedDelay(this::resend, 15, 15, TimeUnit.SECONDS);
    }

    @Override
    public void destroy() {
        retry.shutdownNow();
    }

    private void resend() {
        try (Db db = new Db()) {
            for (var row : db.rows("SELECT * FROM visits WHERE NOT sent ORDER BY created_at LIMIT 50")) {
                try {
                    send(db,row);
                } catch (Exception e) {
                    // Keep the remaining queue moving when one event still cannot be delivered.
                    log("Will retry pending visit " + row.get("event_id"),e);
                }
            }
        } catch (Exception e) {
            log("Will retry pending visits",e);
        }
    }

    private void send(Db db, Map<String,Object> row) throws Exception {
        row.put("time",((java.sql.Timestamp)row.get("created_at")).getTime());
        row.put("event",row.get("event_id"));
        client.post("visit",row);
        db.update("UPDATE visits SET sent=true WHERE event_id=?", row.get("event_id"));
    }

    @Override
    protected Object route(Db db, String path, JsonNode body, HttpServletRequest request) throws Exception {
        switch (path) {
            case "GET /products":
                return db.rows("SELECT * FROM products WHERE active ORDER BY id");
            case "POST /view":
                int product = number(body,"product");
                String visitor = visitor(body);
                var visit = required(db.one("""
                        INSERT INTO visits(event_id,visitor,product,category)
                        SELECT ?,?,id,category FROM products WHERE id=? AND active RETURNING *
                        """, UUID.randomUUID().toString(), visitor, product));
                try {
                    send(db,visit);
                    return Map.of("sent",true);
                } catch (Exception e) {
                    // Keep the successful local visit visible to the caller while the
                    // scheduled worker retries delivery after a platform outage.
                    return Map.of("sent",false);
                }
            case "POST /login":
                var seller = db.one("SELECT * FROM seller WHERE username=?",field(body,"username",32));
                if (seller == null || !Access.matches(field(body,"password",128),(String)seller.get("password_hash"))) {
                    throw new Problem(401,"商家账号或密码错误");
                }
                Access.login(request,"seller");
                return OK;
            case "POST /logout":
                Access.logout(request);
                return OK;
        }
        if (!"seller".equals(Access.username(request))) throw new Problem(401,"请登录商家账号");
        return switch (path) {
            case "GET /inventory" -> db.rows("SELECT * FROM products ORDER BY id DESC");
            case "GET /campaigns" -> client.post("report",OK);
            case "POST /products" -> save(db,body);
            case "POST /availability" -> {
                int id = number(body,"id");
                var current = required(db.one("SELECT active FROM products WHERE id=?", id));
                boolean active = Boolean.TRUE.equals(current.get("active"));
                if (active) client.post("retire", Map.of("product",id));
                yield db.one("UPDATE products SET active=? WHERE id=? RETURNING active",!active,id);
            }
            case "POST /campaigns" -> {
                int id = number(body,"product");
                var item = required(db.one("SELECT * FROM products WHERE id=? AND active",id));
                String image = body.path("image").asText("").strip();
                if (image.isEmpty()) image = (String)item.get("image");
                if (image.startsWith("/images/")) image = env("SHOP_URL") + image;
                yield client.post("campaigns", Map.of("product",id, "title",field(body,"title",70),
                        "category",item.get("category"), "budget",number(body,"budget"),
                        "image",image, "landing",env("SHOP_URL") + "/?product=" + id));
            }
            default -> throw new Problem(404,"商店接口不存在");
        };
    }

    private Object save(Db db, JsonNode body) throws Exception {
        String name = field(body,"name",60);
        String image = field(body,"image",1500);
        if (!image.matches("/images/[a-z]+[.]jpg")) image = url(body,"image");
        String category = category(body);
        int price = number(body,"price");
        String description = field(body,"description",400);
        if (body.has("id")) {
            int id = number(body,"id");
            var item = required(db.one("SELECT name,category,image FROM products WHERE id=?",id));
            if (!name.equals(item.get("name")) || !category.equals(item.get("category")) || !image.equals(item.get("image"))) {
                // A media ad contains a snapshot of these fields; retire it before changing the product.
                // If the platform is unavailable, the local product remains unchanged and can be retried.
                client.post("retire", Map.of("product",id));
            }
            return required(db.one("""
                    UPDATE products SET name=?,image=?,category=?,price=?,description=? WHERE id=? RETURNING *
                    """, name,image,category,price,description,id));
        }
        return db.one("""
                INSERT INTO products(name,image,category,price,description) VALUES(?,?,?,?,?) RETURNING *
                """, name,image,category,price,description);
    }
}
