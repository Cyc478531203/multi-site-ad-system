package edu.prism;

import java.sql.SQLException;
import java.util.*;

final class Reports {
    static Object campaigns(Db db, String owner) throws SQLException {
        String filter = owner == null ? "" : "WHERE c.owner=?";
        return db.rows("""
                SELECT c.*,m.name AS sponsor,
                  count(*) FILTER(WHERE l.kind='impression') AS impressions,
                  count(*) FILTER(WHERE l.kind='click') AS clicks,
                  coalesce(sum(l.cents),0) AS settled_cents,
                  c.spent-coalesce(sum(l.cents),0) AS difference_cents
                FROM campaigns c JOIN members m ON m.username=c.owner
                LEFT JOIN deliveries d ON d.campaign=c.id LEFT JOIN ledger l ON d.token=l.token
                """ + filter + " GROUP BY c.id,m.name ORDER BY c.id DESC",
                owner == null ? new Object[0] : new Object[]{owner});
    }

    static Object dashboard(Db db, Map<String,Object> user) throws SQLException {
        String role = (String)user.get("role");
        String name = (String)user.get("username");
        boolean advertiser = role.equals("advertiser");
        boolean publisher = role.equals("publisher");
        // A new receipt between queries must not make a balanced campaign look inconsistent.
        db.begin();
        db.update("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
        var result = new LinkedHashMap<String,Object>();
        result.put("user",user);
        if (!publisher) result.put("campaigns",campaigns(db,advertiser ? name : null));
        if (role.equals("admin")) {
            result.put("members",db.rows("""
                    SELECT username,role,name,enabled,slot_enabled FROM members WHERE role<>'admin' ORDER BY username
                    """));
            result.put("interests",db.rows("SELECT * FROM interests ORDER BY seen_at DESC"));
        }
        String scope = advertiser ? " WHERE c.owner=?" : publisher ? " WHERE d.publisher=?" : "";
        Object[] params = scope.isEmpty() ? new Object[0] : new Object[]{name};
        String source = """
                 FROM ledger l JOIN deliveries d USING(token) JOIN campaigns c ON d.campaign=c.id
                 JOIN members m ON m.username=d.publisher
                """ + scope;
        result.put("summary",db.rows("""
                SELECT m.name AS publisher,c.title,c.id,
                       count(*) FILTER(WHERE kind='impression') AS impressions,
                       count(*) FILTER(WHERE kind='click') AS clicks,
                       coalesce(sum(l.cents) FILTER(WHERE kind='impression'),0) AS impression_cents,
                       coalesce(sum(l.cents) FILTER(WHERE kind='click'),0) AS click_cents,
                       sum(l.cents) AS cents
                """ + source + " GROUP BY m.name,d.publisher,c.id ORDER BY cents DESC,c.id DESC,d.publisher",params));
        result.put("events",db.rows("""
                SELECT m.name AS publisher,c.title,c.id,l.kind,l.cents,l.occurred_at
                """ + source + " ORDER BY occurred_at DESC,l.token,l.kind LIMIT 50",params));
        db.commit();
        return result;
    }
}
