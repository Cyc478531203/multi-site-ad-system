package edu.prism;

import jakarta.servlet.annotation.WebServlet;

@WebServlet(value = "/api/*", loadOnStartup = 1)
public final class PlatformServlet extends Api {
    public PlatformServlet() {
        super("platform");
    }
}
