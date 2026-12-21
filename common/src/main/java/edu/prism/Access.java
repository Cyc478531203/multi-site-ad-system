package edu.prism;

import jakarta.servlet.http.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

public final class Access {
    private Access() {}

    public static String keyHash(String key) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(key.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    public static String password(String password) throws GeneralSecurityException {
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        return hash(password, HexFormat.of().formatHex(salt));
    }

    private static String hash(String password, String salt) throws GeneralSecurityException {
        var spec = new PBEKeySpec(password.toCharArray(), HexFormat.of().parseHex(salt), 210000, 256);
        var bytes = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        return salt + ":" + HexFormat.of().formatHex(bytes);
    }

    public static boolean matches(String password, String stored) throws GeneralSecurityException {
        String computed = hash(password, stored.split(":")[0]);
        return MessageDigest.isEqual(computed.getBytes(StandardCharsets.UTF_8), stored.getBytes(StandardCharsets.UTF_8));
    }

    public static String initialPassword(String account) {
        if ("true".equals(System.getenv("LOCAL_DEMO"))) return "Prism2026!";
        String password = Api.env(account.toUpperCase(Locale.ROOT) + "_PASSWORD");
        if (password.length() < 12) throw new IllegalArgumentException("Password too short");
        return password;
    }

    public static void login(HttpServletRequest request, String username) {
        logout(request);
        HttpSession session = request.getSession(true);
        session.setMaxInactiveInterval(3600);
        session.setAttribute("username", username);
    }

    public static void logout(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) session.invalidate();
    }

    public static String username(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        return session == null ? null : (String) session.getAttribute("username");
    }
}
