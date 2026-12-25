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
        db.begin();
        // Serialize issuance with slot changes without blocking other readers.
        var slot = db.one("""
                SELECT slot_revision FROM members
                WHERE username=? AND enabled AND slot_enabled FOR SHARE
                """, publisher);
        if (slot == null) return Map.of("filled", false);
        // Prefer the most recently viewed category, then the exact product and newest approved creative.
        var ad = db.one("""
                SELECT c.id,c.title,c.image,c.landing,c.category,c.campaign_revision,m.name AS sponsor,
                       CASE WHEN i.visitor IS NULL THEN 'general'
                            WHEN c.product=i.product AND c.owner=i.owner THEN 'product' ELSE 'category' END AS match
                FROM campaigns c JOIN members m ON c.owner=m.username
                LEFT JOIN interests i ON i.visitor=? AND i.category=c.category
                WHERE m.enabled AND c.status='approved' AND c.budget-c.spent>=?
                  AND (i.visitor IS NOT NULL OR NOT EXISTS (SELECT 1 FROM interests WHERE visitor=?))
                ORDER BY i.seen_at DESC NULLS LAST, (c.product=i.product AND c.owner=i.owner) DESC NULLS LAST,
                         c.id DESC LIMIT 1 FOR SHARE OF c
                """, visitor, IMPRESSION, visitor);
        if (ad == null) return Map.of("filled",false);
        String token = UUID.randomUUID().toString();
        db.update("""
                INSERT INTO deliveries(token,publisher,visitor,campaign,slot_revision,campaign_revision)
                VALUES(?,?,?,?,?,?)
                """, token, publisher, visitor, ad.get("id"), slot.get("slot_revision"), ad.remove("campaign_revision"));
        db.commit();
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
                SELECT d.campaign, d.campaign_revision, d.created_at > now()-interval '30 minutes' AS valid,
                       m.enabled AND m.slot_enabled AND m.slot_revision=d.slot_revision AS billable
                FROM deliveries d JOIN members m ON m.username=d.publisher
                WHERE d.token=? AND d.publisher=? AND d.visitor=?
                FOR UPDATE OF d FOR SHARE OF m
                """, token, publisher, visitor(body)));
        if (db.one("SELECT 1 FROM ledger WHERE token=? AND kind=?", token, kind) != null) {
            db.commit();
            return Map.of("duplicate",true,"cents",0);
        }
        if (!Boolean.TRUE.equals(delivery.get("valid"))) throw new Problem(410,"投放已过期");
        if (!Boolean.TRUE.equals(delivery.get("billable"))) {
            throw new Problem(409, "广告位状态已变更，本次投放已停止计费");
        }
        if (kind.equals("click") && db.one("SELECT 1 FROM ledger WHERE token=? AND kind='impression'",token)==null) {
            throw new Problem(409,"请先上报曝光");
        }
        // Check the revision and budget in the same update that locks the campaign.
        int changed = db.update("""
                UPDATE campaigns c SET spent=spent+? WHERE id=? AND campaign_revision=? AND status='approved'
                  AND budget-spent>=? AND EXISTS(SELECT 1 FROM members WHERE username=c.owner AND enabled)
                """, cents, delivery.get("campaign"), delivery.get("campaign_revision"), cents);
        if (changed != 1) throw new Problem(409,"预算不足、广告已停止或投放凭证已失效");
        db.update("INSERT INTO ledger(token,kind,cents) VALUES(?,?,?)",token,kind,cents);
        db.commit();
        return Map.of("duplicate",false,"cents",cents);
    }
}
