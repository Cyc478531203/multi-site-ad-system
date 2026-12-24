package edu.prism;

import com.fasterxml.jackson.databind.JsonNode;
import java.sql.SQLException;
import java.util.*;
import static edu.prism.Api.*;

final class Delivery {
    static final int IMPRESSION = 2;
    static final int CLICK = 50;

    static Object visit(Db db, String owner, JsonNode body) throws SQLException {
        String visitor = visitor(body);
        db.begin();
        int inserted = db.update("INSERT INTO view_events VALUES(?,?) ON CONFLICT DO NOTHING",
                owner, field(body,"event",64));
        if (inserted > 0) {
            db.update("""
                    INSERT INTO interests(visitor,category,owner,product,seen_at) VALUES(?,?,?,?,?)
                    ON CONFLICT(visitor,category) DO UPDATE SET
                      views=interests.views+1,
                      owner=CASE WHEN excluded.seen_at>=interests.seen_at THEN excluded.owner ELSE interests.owner END,
                      product=CASE WHEN excluded.seen_at>=interests.seen_at THEN excluded.product ELSE interests.product END,
                      seen_at=greatest(interests.seen_at,excluded.seen_at)
                    """, visitor, category(body), owner, number(body,"product"),
                    new java.sql.Timestamp(Math.min(System.currentTimeMillis(),body.path("time").asLong(System.currentTimeMillis()))));
        }
        db.commit();
        return OK;
    }

    static Object choose(Db db, String publisher, JsonNode body) throws SQLException {
        String visitor = visitor(body);
        // Prefer the most recently viewed category, then the exact product and newest approved creative.
        var ad = db.one("""
                SELECT c.id,c.title,c.image,c.landing,c.category,m.name AS sponsor,
                       CASE WHEN i.visitor IS NULL THEN 'general'
                            WHEN c.product=i.product AND c.owner=i.owner THEN 'product' ELSE 'category' END AS match
                FROM campaigns c JOIN members m ON c.owner=m.username
                LEFT JOIN interests i ON i.visitor=? AND i.category=c.category
                WHERE m.enabled AND c.status='approved' AND c.budget-c.spent>=?
                  AND (i.visitor IS NOT NULL OR NOT EXISTS (SELECT 1 FROM interests WHERE visitor=?))
                ORDER BY i.seen_at DESC NULLS LAST, (c.product=i.product AND c.owner=i.owner) DESC NULLS LAST,
                         c.id DESC LIMIT 1
                """, visitor, IMPRESSION, visitor);
        if (ad == null) return Map.of("filled",false);
        String token = UUID.randomUUID().toString();
        db.update("INSERT INTO deliveries(token,publisher,visitor,campaign) VALUES(?,?,?,?)",
                token, publisher, visitor, ad.get("id"));
        ad.put("token",token);
        ad.put("filled",true);
        return ad;
    }

    static Object charge(Db db, String publisher, JsonNode body) throws SQLException {
        String token = field(body,"token",64);
        String kind = field(body,"kind",12);
        int cents = switch (kind) {
            case "impression" -> IMPRESSION;
            case "click" -> CLICK;
            default -> throw new Problem(400,"事件类型错误");
        };
        db.begin();
        var delivery = required(db.one("""
                SELECT campaign,created_at>now()-interval '30 minutes' AS valid
                FROM deliveries WHERE token=? AND publisher=? AND visitor=? FOR UPDATE
                """, token, publisher, visitor(body)));
        if (db.one("SELECT 1 FROM ledger WHERE token=? AND kind=?", token, kind) != null) {
            db.commit();
            return Map.of("duplicate",true,"cents",0);
        }
        if (!Boolean.TRUE.equals(delivery.get("valid"))) throw new Problem(410,"投放已过期");
        if (kind.equals("click") && db.one("SELECT 1 FROM ledger WHERE token=? AND kind='impression'",token)==null) {
            throw new Problem(409,"请先上报曝光");
        }
        // Recheck the budget under the campaign row lock, including concurrent deliveries.
        int changed = db.update("""
                UPDATE campaigns c SET spent=spent+? WHERE id=? AND status='approved'
                  AND budget-spent>=? AND EXISTS(SELECT 1 FROM members WHERE username=c.owner AND enabled)
                """, cents, delivery.get("campaign"), cents);
        if (changed != 1) throw new Problem(409,"预算不足或广告已停止投放");
        db.update("INSERT INTO ledger(token,kind,cents) VALUES(?,?,?)",token,kind,cents);
        db.commit();
        return Map.of("duplicate",false,"cents",cents);
    }
}
