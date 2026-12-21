package edu.prism;

import jakarta.servlet.annotation.WebServlet;

@WebServlet(value = "/api/*", loadOnStartup = 1)
public final class NewsServlet extends Api {
    public NewsServlet() {
        super("news");
    }
}
