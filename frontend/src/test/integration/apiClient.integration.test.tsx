import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiUrl, apiFetch } from "../../lib/apiClient";

describe("apiClient - Production URL Handling", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // Clear localStorage
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("apiUrl helper", () => {
    it("should return correct URL in test environment", () => {
      // In test environment, VITE_API_URL is likely set to http://localhost:5001/api
      const url = apiUrl("/audit-logs");
      expect(url).toMatch(/\/api\/audit-logs$/);
    });

    it("should handle paths without leading slash", () => {
      const url = apiUrl("audit-logs");
      expect(url).toMatch(/\/api\/audit-logs$/);
    });

    it("should work for short-links endpoint", () => {
      const url = apiUrl("/public/short-links");
      expect(url).toMatch(/\/api\/public\/short-links$/);
    });

    it("should work for short-links status endpoint with key", () => {
      const key = "abc123";
      const url = apiUrl(`/public/short-links/${encodeURIComponent(key)}`);
      expect(url).toMatch(/\/api\/public\/short-links\/abc123$/);
    });
  });

  describe("apiFetch helper", () => {
    beforeEach(() => {
      vi.stubGlobal("fetch", vi.fn());
    });

    it("should use apiUrl for audit-logs endpoint", async () => {
      const mockResponse = {
        ok: true,
        json: async () => ({ success: true, data: { auditLogs: [] } }),
      };
      (globalThis.fetch as any).mockResolvedValue(mockResponse);

      await apiFetch("/audit-logs?page=1");

      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/audit-logs\?page=1$/),
        expect.objectContaining({
          headers: expect.any(Object),
        })
      );
    });

    it("should include auth token when present", async () => {
      const mockResponse = {
        ok: true,
        json: async () => ({ success: true }),
      };
      (globalThis.fetch as any).mockResolvedValue(mockResponse);

      localStorage.setItem("authToken", "test-token-123");

      await apiFetch("/audit-logs");

      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/audit-logs$/),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: "Bearer test-token-123",
          }),
        })
      );
    });

    it("should work without auth token", async () => {
      const mockResponse = {
        ok: true,
        json: async () => ({ success: true }),
      };
      (globalThis.fetch as any).mockResolvedValue(mockResponse);

      await apiFetch("/public/short-links");

      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/public\/short-links$/),
        expect.objectContaining({
          headers: expect.any(Object),
        })
      );

      const call = (globalThis.fetch as any).mock.calls[0];
      const headers = call[1].headers;
      expect(headers.Authorization).toBeUndefined();
    });
  });

  describe("Integration with actual components", () => {
    it("should properly construct URL for audit logs API call", () => {
      const params = new URLSearchParams({
        page: "1",
        limit: "20",
        action: "event_create",
      });
      const url = apiUrl(`/audit-logs?${params.toString()}`);

      expect(url).toMatch(
        /\/api\/audit-logs\?page=1&limit=20&action=event_create$/
      );
    });

    it("should properly construct URL for short link creation", () => {
      const url = apiUrl("/public/short-links");
      expect(url).toMatch(/\/api\/public\/short-links$/);
    });

    it("should properly construct URL for short link status check", () => {
      const key = "test-key-123";
      const url = apiUrl(`/public/short-links/${encodeURIComponent(key)}`);
      expect(url).toMatch(/\/api\/public\/short-links\/test-key-123$/);
    });
  });

  it.each([
    ["", "/api"],
    ["backend.example.com", "https://backend.example.com/api"],
    ["https://backend.example.com/", "https://backend.example.com/api"],
    ["https://backend.example.com/api/", "https://backend.example.com/api"],
  ])("uses the configured API origin %j exactly once", async (origin, base) => {
    // The base URL is read when the module is first imported.
    vi.stubEnv("VITE_API_URL", origin);
    vi.resetModules();
    const client = await import("../../lib/apiClient");
    const fetch = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal("fetch", fetch);

    expect(client.apiUrl("/public/short-links")).toBe(
      base + "/public/short-links"
    );
    await client.apiFetch("audit-logs?page=1");
    expect(fetch).toHaveBeenCalledWith(
      base + "/audit-logs?page=1",
      expect.any(Object)
    );
  });
});
