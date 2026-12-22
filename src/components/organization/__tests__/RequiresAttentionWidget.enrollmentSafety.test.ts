import fs from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const WIDGET_SOURCE = resolve(
  process.cwd(),
  "src/components/organization/RequiresAttentionWidget.tsx",
);

describe("RequiresAttentionWidget enrollment safety contract", () => {
  it("never decides an enrollment request or reports a false success", () => {
    const source = fs.readFileSync(WIDGET_SOURCE, "utf8");

    expect(source).not.toMatch(
      /from\(["']enrollment_requests["']\)[\s\S]*?\.update\s*\(/,
    );
    expect(source).not.toContain("toast.success");
    expect(source).not.toContain("Заявка одобрена");
    expect(source).not.toContain("Заявка отклонена");
  });

  it("routes a scoped request to its course and explains the verified flow", () => {
    const source = fs.readFileSync(WIDGET_SOURCE, "utf8");

    expect(source).not.toContain("course_id, full_name, email");
    expect(source).toContain('courses!inner(id, organization_id, title)');
    expect(source).toContain('.eq("courses.organization_id", orgId)');
    expect(source).toContain('openCourseRequests(req.course_id)');
    expect(source).toContain('next.set("courseSection", "requests")');
    expect(source).toContain("Виджет не меняет статус и не зачисляет ученика");
  });
});
