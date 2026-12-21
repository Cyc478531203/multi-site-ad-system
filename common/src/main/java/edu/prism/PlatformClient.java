package edu.prism;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.Locale;

public final class PlatformClient {
    private final String member;
    private final String key;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    public PlatformClient(String site) {
        member = site;
        key = Api.env(site.toUpperCase(Locale.ROOT) + "_KEY");
    }

    public JsonNode post(String endpoint, Object data) throws InterruptedException {
        String base = System.getenv().getOrDefault("PLATFORM_INTERNAL_URL", Api.env("PLATFORM_URL"));
        try {
            var request = HttpRequest.newBuilder(URI.create(base + "/api/partner/" + endpoint))
                    .timeout(Duration.ofSeconds(5))
                    .header("Content-Type", "application/json")
                    .header("X-Member", member)
                    .header("Authorization", "Bearer " + key)
                    .POST(HttpRequest.BodyPublishers.ofByteArray(Api.JSON.writeValueAsBytes(data))).build();
            var response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            var body = Api.JSON.readTree(response.body());
            if (response.statusCode() != 200) {
                throw new Api.Problem(response.statusCode(), body.path("error").asText("平台请求失败"));
            }
            return body;
        } catch (IOException e) {
            throw new Api.Problem(503, "广告平台暂时不可用");
        }
    }
}
