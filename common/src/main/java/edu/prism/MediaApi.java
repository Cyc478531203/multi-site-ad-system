package edu.prism;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;

public abstract class MediaApi extends Api {
    private final PlatformClient client;

    protected MediaApi(String site) {
        super(site);
        client = new PlatformClient(site);
    }

    @Override
    protected Object route(Db db, String path, JsonNode body, HttpServletRequest request) throws Exception {
        String visitor = visitor(body);
        return switch (path) {
            case "POST /posts" -> db.rows("""
                    SELECT p.*,count(l.post) AS likes,coalesce(bool_or(l.visitor=?),false) AS liked
                    FROM posts p LEFT JOIN likes l ON p.id=l.post GROUP BY p.id ORDER BY p.id
                    """,visitor);
            case "POST /like" -> {
                int id = number(body,"id");
                required(db.one("SELECT 1 FROM posts WHERE id=?",id));
                if (body.path("liked").asBoolean()) {
                    db.update("INSERT INTO likes VALUES(?,?) ON CONFLICT DO NOTHING",visitor,id);
                } else db.update("DELETE FROM likes WHERE visitor=? AND post=?",visitor,id);
                yield db.one("SELECT count(*) AS likes FROM likes WHERE post=?",id);
            }
            case "POST /ad" -> {
                var slot = db.one("SELECT name FROM slots WHERE enabled LIMIT 1");
                if (slot == null) yield Map.of("filled",false);
                var ad = client.post("ad",Map.of("visitor",visitor));
                if (ad.path("filled").asBoolean()) {
                    db.update("INSERT INTO placements(token,visitor,slot,campaign) VALUES(?,?,?,?)",
                            ad.path("token").asText(),visitor,slot.get("name"),ad.path("id").asInt());
                }
                yield ad;
            }
            case "POST /event" -> {
                String token = field(body,"token",64);
                String kind = field(body,"kind",12);
                required(db.one("SELECT 1 FROM placements WHERE token=? AND visitor=?",token,visitor));
                var receipt = client.post("event",Map.of("visitor",visitor,"token",token,"kind",kind));
                db.update("""
                        UPDATE placements SET impression=impression OR ?='impression',click=click OR ?='click'
                        WHERE token=?
                        """, kind,kind,token);
                yield receipt;
            }
            default -> throw new Problem(404,"媒体接口不存在");
        };
    }
}
