package edu.prism;

import java.sql.SQLException;
import java.util.*;

final class Reports {
    static Object campaigns(Db db, String owner) throws SQLException {
        String filter = owner == null ? "" : "WHERE c.owner=?";
        return db.rows("""
                SELECT c.*,m.name AS sponsor,
                  count(*) FILTER(WHERE l.kind='impression') AS impressions,
                  count(*) FILTER(WHERE l.kind='click') AS clicks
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
                       count(*) FILTER(WHERE kind='click') AS clicks,sum(cents) AS cents
                """ + source + " GROUP BY m.name,d.publisher,c.id ORDER BY cents DESC",params));
        result.put("events",db.rows("""
                SELECT m.name AS publisher,c.title,c.id,l.kind,l.cents,l.occurred_at
                """ + source + " ORDER BY occurred_at DESC LIMIT 50",params));
        return result;
    }
}
