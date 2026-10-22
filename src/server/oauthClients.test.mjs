import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllowedRedirectUri, isVerifiedRedirectUri } from "./oauthClients.js";

test("allowed redirect URIs: https anywhere, http only on loopback", () => {
  assert.equal(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback"), true);
  assert.equal(isAllowedRedirectUri("https://evil.example/cb"), true);
  assert.equal(isAllowedRedirectUri("http://localhost:3118/callback"), true);
  assert.equal(isAllowedRedirectUri("http://127.0.0.1:9000/cb"), true);
  assert.equal(isAllowedRedirectUri("http://evil.example/cb"), false);
  assert.equal(isAllowedRedirectUri("javascript:alert(1)"), false);
  assert.equal(isAllowedRedirectUri("data:text/html,hi"), false);
  assert.equal(isAllowedRedirectUri("not a url"), false);
});

test("verified redirect URIs: only https on Claude hosts", () => {
  assert.equal(isVerifiedRedirectUri("https://claude.ai/api/mcp/auth_callback"), true);
  assert.equal(isVerifiedRedirectUri("https://claude.com/api/mcp/auth_callback"), true);
  assert.equal(isVerifiedRedirectUri("http://claude.ai/cb"), false);
  assert.equal(isVerifiedRedirectUri("https://claude.ai.evil.example/cb"), false);
  assert.equal(isVerifiedRedirectUri("https://evil.example/claude.ai"), false);
  assert.equal(isVerifiedRedirectUri("http://localhost:3118/callback"), false);
});
