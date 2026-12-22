import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("student login email credential URL regression", () => {
  const source = readFileSync("supabase/functions/send-student-login-link/index.ts", "utf8");
  it("keeps manual sign-in available without disclosing passwords or returning login links", () => {
    expect(source).toContain("${PLATFORM_CONTACTS.website}/login");
    expect(source).not.toMatch(/\/login\?u=|&p=|get_decrypted_student_password|auto_url:|creds_url:/);
    expect(source).toContain("sendPlatformEmail(withLearnerSupport(");
  });
});
