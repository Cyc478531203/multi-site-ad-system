package edu.prism;

import jakarta.servlet.annotation.WebServlet;

@WebServlet(value = "/api/*", loadOnStartup = 1)
public final class ShopServlet extends Api {
    public ShopServlet() {
        super("shop");
    }
}
