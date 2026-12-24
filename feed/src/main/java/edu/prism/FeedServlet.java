package edu.prism;

import jakarta.servlet.annotation.WebServlet;

@WebServlet(value = "/api/*", loadOnStartup = 1)
public final class FeedServlet extends MediaApi {
    public FeedServlet() {
        super("feed");
    }
}
