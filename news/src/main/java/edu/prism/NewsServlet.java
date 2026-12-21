package edu.prism;

import jakarta.servlet.annotation.WebServlet;

@WebServlet(value = "/api/*", loadOnStartup = 1)
public final class NewsServlet extends MediaApi {
    public NewsServlet() {
        super("news");
    }
}
