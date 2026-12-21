import { createServer, type Server } from "node:http";
import { once } from "node:events";
import request from "supertest";
import { expect, it } from "vitest";

function portOf(server: Server): number {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No TCP port");
  return address.port;
}

it("sends requests to the intended test server even when loopback ports overlap", async () => {
  const ipv4 = createServer((_req, res) => res.end("IPv4"));
  const wildcard = createServer((_req, res) => res.end("wildcard"));
  try {
    ipv4.listen(0, "127.0.0.1");
    await once(ipv4, "listening");
    // Only Darwin permits these listeners to bind to the same port.
    wildcard.listen(process.platform === "darwin" ? portOf(ipv4) : 0);
    await once(wildcard, "listening");
    await request(wildcard).get("/").expect(200, "wildcard");
    await request(ipv4).get("/").expect(200, "IPv4");
    expect(wildcard.listening).toBe(true);
  } finally {
    wildcard.close();
    ipv4.close();
  }
});
