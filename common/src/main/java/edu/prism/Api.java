package edu.prism;

import com.fasterxml.jackson.databind.*;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.util.*;

public abstract class Api extends HttpServlet {
    protected static final ObjectMapper JSON = new ObjectMapper()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    protected final String site;

    protected Api(String site) {
        this.site = site;
    }

    public static String env(String key) {
        String value = System.getenv(key);
        if (value == null || value.isBlank()) throw new IllegalStateException("Missing " + key);
        return value;
    }

    @Override
    public final void init() throws ServletException {
        try (var schema = getClass().getResourceAsStream("/schema.sql")) {
            Class.forName("org.postgresql.Driver");
            try (Db db = new Db()) {
                db.begin();
                db.update(new String(Objects.requireNonNull(schema).readAllBytes(), StandardCharsets.UTF_8));
                if (!site.equals(db.one("SELECT value FROM site_settings WHERE name='site'").get("value"))) {
                    throw new IllegalStateException("Wrong database for " + site);
                }
                seed(db);
                db.commit();
            }
        } catch (Exception e) {
            throw new ServletException(e);
        }
    }

    protected void seed(Db db) throws Exception {}

    protected static String field(JsonNode body, String name, int max) {
        String value = body.path(name).asText("").strip();
        if (value.isBlank() || value.length() > max || value.indexOf(0) >= 0) {
            throw new Problem(400, "请检查字段 " + name);
        }
        return value;
    }

    protected static String visitor(JsonNode body) {
        String id = field(body, "visitor", 32);
        if (!id.matches("[a-f0-9]{32}")) throw new Problem(400, "访客编号无效");
        return id;
    }

    protected static int number(JsonNode body, String name) {
        JsonNode value = body.path(name);
        if (!value.isIntegralNumber() || !value.canConvertToInt() || value.intValue() < 1) {
            throw new Problem(400, "请检查正整数 " + name);
        }
        return value.intValue();
    }

    protected static String category(JsonNode body) {
        String category = field(body, "category", 12);
        if (!List.of("户外", "影像", "音频", "咖啡").contains(category)) throw new Problem(400, "品类无效");
        return category;
    }

    protected static String url(JsonNode body, String name) {
        String value = field(body, name, 1500);
        try {
            var uri = java.net.URI.create(value);
            if (uri.getHost() != null && uri.getUserInfo() == null &&
                    ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))) return value;
        } catch (IllegalArgumentException ignored) {}
        throw new Problem(400, "网址格式错误");
    }

    protected static Map<String, Object> required(Map<String, Object> row) {
        if (row == null) throw new Problem(404, "记录不存在");
        return row;
    }

    protected static final Map<String, Boolean> OK = Map.of("ok", true);

    protected Object route(Db db, String path, JsonNode body, HttpServletRequest request) throws Exception {
        throw new Problem(404, "接口不存在");
    }

    @Override
    protected final void service(HttpServletRequest request, HttpServletResponse response) throws IOException {
        response.setContentType("application/json;charset=UTF-8");
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        String path = request.getMethod() + " " + request.getPathInfo();
        if ("GET /config".equals(path)) {
            var config = Map.of("shop", env("SHOP_URL"), "platform", env("PLATFORM_URL"),
                    "news", env("NEWS_URL"), "feed", env("FEED_URL"), "site", site,
                    "demo", "true".equals(System.getenv("LOCAL_DEMO")));
            response.getOutputStream().write(JSON.writeValueAsBytes(config));
            return;
        }
        try (Db db = new Db()) {
            JsonNode body = JSON.createObjectNode();
            if ("POST".equals(request.getMethod())) {
                String type = Objects.toString(request.getContentType(), "").split(";")[0];
                if (!"application/json".equalsIgnoreCase(type.trim())) throw new Problem(415, "请使用 JSON");
                byte[] data = request.getInputStream().readNBytes(65537);
                if (data.length > 65536) throw new Problem(413, "请求过大");
                body = JSON.readTree(data);
                if (body == null || !body.isObject()) throw new Problem(400, "请提交 JSON 对象");
            }
            Object result = "GET /health".equals(path)
                    ? db.one("SELECT value AS site, true AS ok FROM site_settings WHERE name='site'")
                    : route(db, path, body, request);
            response.getOutputStream().write(JSON.writeValueAsBytes(result));
        } catch (Problem problem) {
            error(response, problem.status, problem.getMessage());
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            error(response, 400, "JSON 格式有误");
        } catch (SQLException e) {
            if ("23505".equals(e.getSQLState())) error(response, 409, "记录已存在");
            else {
                log(path, e);
                error(response, 500, "数据库请求失败");
            }
        } catch (Exception e) {
            log(path, e);
            error(response, 500, "服务暂时不可用");
        }
    }

    private void error(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.getOutputStream().write(JSON.writeValueAsBytes(Map.of("error", message)));
    }

    protected static class Problem extends RuntimeException {
        final int status;
        public Problem(int status, String message) {
            super(message);
            this.status = status;
        }
    }
}
