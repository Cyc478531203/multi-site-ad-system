package edu.prism;

import java.sql.*;
import java.util.*;

public final class Db implements AutoCloseable {
    private final Connection connection;

    public Db() throws SQLException {
        connection = DriverManager.getConnection(Api.env("DB_URL"), Api.env("DB_USER"), Api.env("DB_PASSWORD"));
    }

    public void begin() throws SQLException {
        connection.setAutoCommit(false);
    }

    public void commit() throws SQLException {
        connection.commit();
        connection.setAutoCommit(true);
    }

    public void close() throws SQLException {
        try {
            if (!connection.getAutoCommit()) connection.rollback();
        } finally {
            connection.close();
        }
    }

    private PreparedStatement prepare(String sql, Object... values) throws SQLException {
        PreparedStatement query = connection.prepareStatement(sql);
        for (int i = 0; i < values.length; i++) query.setObject(i + 1, values[i]);
        return query;
    }

    public int update(String sql, Object... values) throws SQLException {
        try (PreparedStatement query = prepare(sql, values)) {
            return query.executeUpdate();
        }
    }

    public List<Map<String, Object>> rows(String sql, Object... values) throws SQLException {
        try (PreparedStatement query = prepare(sql, values); ResultSet result = query.executeQuery()) {
            var rows = new ArrayList<Map<String, Object>>();
            var meta = result.getMetaData();
            while (result.next()) {
                var row = new LinkedHashMap<String, Object>();
                for (int i = 1; i <= meta.getColumnCount(); i++) {
                    row.put(meta.getColumnLabel(i), result.getObject(i));
                }
                rows.add(row);
            }
            return rows;
        }
    }

    public Map<String, Object> one(String sql, Object... values) throws SQLException {
        var rows = rows(sql, values);
        return rows.isEmpty() ? null : rows.get(0);
    }
}
