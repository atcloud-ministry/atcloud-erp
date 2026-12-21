// Global Vitest setup to unify DB handling and environment guard.
// This complements tests/config/setup.ts and integrationDBSetup.ts.
// If future consolidation desired, those can be merged here; for now we keep non-breaking.
import mongoose from "mongoose";
import http from "http";
import { Server } from "node:net";
import supertest from "supertest";

// Disable HTTP proxies for supertest/local requests
// Prevents "Parse Error: Expected HTTP/" when proxy env vars are set
// See: https://github.com/visionmedia/supertest/issues/556
for (const key of [
  "HTTP_PROXY",
  "http_proxy",
  "HTTPS_PROXY",
  "https_proxy",
  "ALL_PROXY",
  "all_proxy",
]) {
  delete (process.env as any)[key];
}
// Explicitly disable proxying local addresses
process.env.NO_PROXY = "localhost,127.0.0.1,::1,[::1]";

// On macOS, an IPv4 loopback listener can share a port with a wildcard
// IPv6 server. Supertest always dials 127.0.0.1, which can then reach the
// wrong process. Use the matching loopback only for IPv6 wildcard servers.
if (process.platform === "darwin") {
  const serverAddress = supertest.Test.prototype.serverAddress;
  supertest.Test.prototype.serverAddress = function (app, path) {
    const url = serverAddress.call(this, app, path);
    const address = app instanceof Server ? app.address() : null;
    if (address && typeof address !== "string" && address.address === "::") {
      return url.replace("://127.0.0.1:", "://[::1]:");
    }
    return url;
  };
}

// Configure Node's global HTTP agent to prevent connection pool issues
// that cause "Parse Error: Expected HTTP/" in rapid test execution
http.globalAgent.keepAlive = false; // Disable keep-alive to prevent stale connections
http.globalAgent.maxSockets = Infinity; // Allow unlimited parallel connections

// Optional eager connection if VITEST_EAGER_DB=true (mostly for local developer speed on repeated runs)
if (process.env.VITEST_EAGER_DB === "true") {
  (async () => {
    try {
      if (mongoose.connection.readyState === 0) {
        const uri =
          process.env.MONGODB_TEST_URI ||
          process.env.MONGODB_URI ||
          "mongodb://127.0.0.1:27017/atcloud-signup-test";
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 } as any);
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn("[vitest.setup] optional eager DB connect failed:", e);
    }
  })();
}
